"""Metadata-only PlantVillage color split audit; never opens listed images."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import stat
import sys

LIMIT = 8_000_000
MAX_RECORDS = 100_000


def read(path):
    p = Path(path)
    if not stat.S_ISREG(p.stat().st_mode):
        raise ValueError("Expected a regular metadata file")
    with p.open("rb") as f:
        raw = f.read(LIMIT + 1)
    if len(raw) > LIMIT:
        raise ValueError("Metadata exceeds size limit")
    return raw.decode("utf-8"), hashlib.sha256(raw).hexdigest()


def unique_pairs(pairs):
    out = {}
    for k, v in pairs:
        if k in out:
            raise ValueError("Duplicate JSON key")
        out[k] = v
    return out


def identifier(value):
    return (isinstance(value, str) and bool(value.strip()) and value == value.strip()
            and not any(ord(c) < 32 or ord(c) == 127 for c in value))


def leaf_map(text):
    mapping = json.loads(text, object_pairs_hook=unique_pairs)
    if not isinstance(mapping, dict) or not mapping or len(mapping) > MAX_RECORDS:
        raise ValueError("Invalid leaf map")
    for key, values in mapping.items():
        if (not identifier(key) or key != key.lower()
            or not isinstance(values, list) or not values
            or not all(identifier(v) for v in values)
            or len(set(values)) != len(values)):
            raise ValueError("Invalid leaf map entry")
    return mapping


def normalize(filename):
    # Follow author's loader's filename lookup; not a physical-leaf ID.
    image_id = filename.replace("_final_masked", "").split("___")[-1].split("copy")[0]
    for ext in (".jpg", ".JPG", ".png", ".PNG"):
        image_id = image_id.replace(ext, "")
    return image_id.strip().lower()


def path_list(text):
    paths = text.splitlines()
    if not paths or len(paths) > MAX_RECORDS:
        raise ValueError("Invalid split count")
    seen, result = set(), []
    for p in paths:
        parts = p.split("/")
        if (not identifier(p) or len(parts) != 4 or parts[:2] != ["raw", "color"]
            or any(part in ("", ".", "..") or not identifier(part) for part in parts)
            or "\\" in p or not parts[-1].lower().endswith((".jpg", ".png", ".jpeg"))):
            raise ValueError("Invalid color path")
        if p in seen:
            raise ValueError("Duplicate path")
        seen.add(p)
        # An empty normalized key cannot establish a group.
        result.append((p, parts[2], normalize(parts[-1])))
    return seen, result


def split_report(rows, mapping):
    classes, status, groups, keys = Counter(), Counter(), set(), set()
    for _, label, key in rows:
        classes[label] += 1
        if key:
            keys.add(key)
        candidates = mapping.get(key, [])
        if not candidates:
            status["missing"] += 1
        elif len(candidates) == 1:
            groups.add(candidates[0])
            status["known"] += 1
        else:
            # Author loader uses class-name substring and takes first match;
            # conservative audit only accepts exactly one matching candidate.
            matches = [v for v in candidates if label in v]
            if len(matches) == 1:
                groups.add(matches[0])
                status["known"] += 1
            else:
                status["ambiguous"] += 1
    return ({"paths": len(rows), "known_rows": status["known"],
             "unresolved_rows": status["missing"] + status["ambiguous"],
             "missing_mapping_rows": status["missing"],
             "ambiguous_mapping_rows": status["ambiguous"],
             "known_distinct_groups": len(groups),
             "class_counts": dict(sorted(classes.items()))}, groups, keys)


def audit(train_text, test_text, map_text):
    mapping = leaf_map(map_text)
    train_paths, train = path_list(train_text)
    test_paths, test = path_list(test_text)
    if train_paths & test_paths:
        raise ValueError("Duplicate path across splits")
    a, ga, ka = split_report(train, mapping)
    b, gb, kb = split_report(test, mapping)
    return {"train": a, "test": b,
            "known_group_overlap": len(ga & gb),
            "normalized_filename_overlap": len(ka & kb),
            "all_rows_mapped_no_known_group_overlap":
                not (a["unresolved_rows"] or b["unresolved_rows"] or ga & gb),
            "limitations": [
                "Aggregate metadata only; no image bytes, inference or accuracy checked.",
                "Only uniquely resolved supplied mapping candidates count as groups.",
                "Missing and ambiguous physical-leaf mappings do not prove independence.",
                "Normalized filenames overlap is diagnostic, not physical-leaf proof.",
                "Even fully mapped splits need independent source and near-duplicate review.",
                "Provenance and license obligations are separate from this report."]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--train", required=True)
    parser.add_argument("--test", required=True)
    parser.add_argument("--leaf-map", required=True)
    args = parser.parse_args()
    try:
        train, train_hash = read(args.train)
        test, test_hash = read(args.test)
        mapping, map_hash = read(args.leaf_map)
        report = audit(train, test, mapping)
        report["sha256"] = {"train": train_hash, "test": test_hash, "leaf_map": map_hash}
    except (OSError, ValueError, TypeError, RecursionError):
        print("Invalid split metadata; no audit report produced.", file=sys.stderr)
        return 2
    print(json.dumps(report, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
