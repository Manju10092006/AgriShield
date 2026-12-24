"""Plan or verify a metadata-only grouped split; never opens listed images."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import re
import stat
import sys

from audit_plantvillage_split import read, leaf_map, path_list, MAX_RECORDS

VERSION = "plantvillage-group-plan-v1"
MAX_PLAN_BYTES = 24_000_000
FOLDS = ("train", "validation", "test")


def canonical(value):
    return (json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True) + "\n").encode()


def digest(value):
    return hashlib.sha256(value).hexdigest()


def assign(train_text, test_text, map_text, seed, validation_percent, minimum_groups):
    if not 1 <= validation_percent <= 50 or not 1 <= minimum_groups <= 1000:
        raise ValueError("Invalid planning policy")
    mapping = leaf_map(map_text)
    train_paths, train = path_list(train_text)
    test_paths, test = path_list(test_text)
    if train_paths & test_paths or len(train) + len(test) > MAX_RECORDS:
        raise ValueError("Overlapping paths or total count exceeds bound")
    groups = defaultdict(list)
    labels = defaultdict(set)
    excluded = defaultdict(Counter)
    all_classes = set()
    for source, rows in (("train", train), ("test", test)):
        for path, label, key in rows:
            all_classes.add(label)
            candidates = mapping.get(key, []) if key else []
            if len(candidates) > 1:
                candidates = [v for v in candidates if label in v]
            if len(candidates) != 1:
                excluded[source][label] += 1
                continue
            group = candidates[0]
            groups[group].append((source, path, label))
            labels[group].add(label)

    by_class = defaultdict(list)
    folds = {fold: [] for fold in FOLDS}
    coverage = {fold: defaultdict(lambda: {"groups": 0, "rows": 0}) for fold in FOLDS}

    def place(group, fold):
        rows = groups[group]
        label = rows[0][2]
        coverage[fold][label]["groups"] += 1
        coverage[fold][label]["rows"] += len(rows)
        folds[fold].extend(path for _, path, _ in rows)

    for group, rows in groups.items():
        sources = {row[0] for row in rows}
        if len(sources) != 1 or len(labels[group]) != 1:
            raise ValueError("Resolved group spans source splits or labels")
        if "test" in sources:
            place(group, "test")
        else:
            by_class[rows[0][2]].append(group)

    for label in sorted(all_classes):
        candidates = by_class[label]
        # Stable SHA256 rank; no dependence on Python hash seed or list order.
        ordered = sorted(candidates, key=lambda group: (digest(canonical([VERSION, seed, label, group])), group))
        count = len(ordered)
        if count < 2 * minimum_groups:
            raise ValueError("Insufficient grouped class coverage")
        # Nearest integer target with enough groups reserved on both sides.
        cut = max(minimum_groups, min(count - minimum_groups, (count * validation_percent + 50) // 100))
        for group in ordered[:cut]:
            place(group, "validation")
        for group in ordered[cut:]:
            place(group, "train")
        if any(coverage[fold][label]["groups"] < minimum_groups for fold in FOLDS):
            raise ValueError("Insufficient grouped class coverage")

    return {
        "version": VERSION,
        "policy": {"seed": seed, "validation_percent_of_train_groups": validation_percent,
                   "minimum_groups_per_class_per_fold": minimum_groups},
        "class_coverage": {fold: dict(coverage[fold]) for fold in FOLDS},
        "excluded_unresolved_by_source_and_class": {source: dict(excluded[source]) for source in ("train", "test")},
        "paths": {fold: sorted(folds[fold]) for fold in FOLDS},
        "limitations": [
            "Metadata-only group plan; no image bytes, near-duplicate audit, inference or accuracy measured.",
            "Source test membership is preserved for resolved rows; unresolved rows excluded from every fold.",
            "Group counts are supplied mappings, not independently verified physical leaves.",
            "Group percentage is a target, not a per-image percentage; minimum coverage can change it.",
            "Class coverage is an inventory, not statistical adequacy. Holdout access and licensing are separate."
        ]
    }


def read_manifest(path):
    p = Path(path)
    if not stat.S_ISREG(p.stat().st_mode):
        raise ValueError("Expected regular manifest file")
    with p.open("rb") as handle:
        raw = handle.read(MAX_PLAN_BYTES + 1)
    if len(raw) > MAX_PLAN_BYTES:
        raise ValueError("Manifest exceeds bound")
    return raw


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--train", required=True)
    parser.add_argument("--test", required=True)
    parser.add_argument("--leaf-map", required=True)
    parser.add_argument("--seed", type=int, required=True)
    parser.add_argument("--validation-percent", type=int, default=20)
    parser.add_argument("--minimum-groups", type=int, default=2)
    parser.add_argument("--verify")
    parser.add_argument("--expected-sha256")
    args = parser.parse_args()
    try:
        if bool(args.verify) != bool(args.expected_sha256):
            raise ValueError("Verification requires both a manifest and separately retained digest")
        if args.expected_sha256 and not re.fullmatch(r"[0-9a-f]{64}", args.expected_sha256):
            raise ValueError("Invalid expected digest")
        train, train_hash = read(args.train)
        test, test_hash = read(args.test)
        mapping, map_hash = read(args.leaf_map)
        plan = assign(train, test, mapping, args.seed, args.validation_percent, args.minimum_groups)
        plan["source_sha256"] = {"train": train_hash, "test": test_hash, "leaf_map": map_hash}
        raw = canonical(plan)
        if len(raw) > MAX_PLAN_BYTES:
            raise ValueError("Manifest exceeds bound")
        if args.verify:
            submitted = read_manifest(args.verify)
            if digest(submitted) != args.expected_sha256 or submitted != raw:
                raise ValueError("Plan or source changed")
    except (OSError, ValueError, TypeError, RecursionError):
        print("Invalid metadata, coverage or seal; no plan verified.", file=sys.stderr)
        return 2
    if args.verify:
        print(json.dumps({"verified": True, "sha256": digest(raw)}, sort_keys=True))
    else:
        sys.stdout.buffer.write(raw)
    return 0


if __name__ == "__main__":
    sys.exit(main())
