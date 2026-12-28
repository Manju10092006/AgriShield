"""Verify physical fit-only inputs against the sealed grouped training preflight.

No image decoding, TensorFlow, model loading, training or held-out file reads.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import sys

from audit_plantvillage_split import read
from check_training_preflight import preflight, sealed
from plan_plantvillage_split import canonical, digest, read_manifest

MAX_FIT_FILE_BYTES = 10 * 1024 * 1024
MAX_FIT_TOTAL_BYTES = 20 * 1024 * 1024 * 1024
FIT_FOLDS = ("train", "validation")
_RESERVED = re.compile(r"(?i)^(con|prn|aux|nul|com[1-9]|lpt[1-9])$")


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def safe_relative(value):
    require(isinstance(value, str) and "\\" not in value and ":" not in value,
            "Unsafe fit path")
    path = PurePosixPath(value)
    parts = value.split("/")
    require(not path.is_absolute() and len(parts) == 4 and parts[:2] == ["raw", "color"],
            "Unsafe fit path")
    require(all(part and part not in (".", "..") and part == part.strip()
                and not part.endswith((".", " ")) and part.isprintable()
                and not any(c in '<>:"|?*' for c in part)
                and not _RESERVED.fullmatch(part.split(".")[0]) for part in parts),
            "Unsafe fit path")
    require(parts[-1].lower().endswith((".jpg", ".jpeg", ".png")), "Unsafe fit path")
    return path


def ordinary(info, directory=False):
    # lstat/fstat, not a following stat; Windows junctions/reparse points also block.
    require(not stat.S_ISLNK(info.st_mode)
            and not getattr(info, "st_file_attributes", 0) & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400),
            "Fit root contains a link or reparse point")
    require(stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode),
            "Fit input type mismatch")
    if not directory:
        require(info.st_nlink == 1, "Fit inputs must be independent copied files")
        require(0 < info.st_size <= MAX_FIT_FILE_BYTES, "Fit image size outside bound")
    return info


def identity(info):
    return (info.st_dev, info.st_ino, info.st_mode, info.st_size, info.st_mtime_ns, info.st_nlink)


def enumerate_fit(root, expected):
    directories = {str(parent) for name in expected for parent in PurePosixPath(name).parents
                   if str(parent) != "."}
    found = {}

    def visit(directory, prefix=""):
        # Enumerate metadata only. Unexpected entries, including any held-out
        # path, are rejected before any file contents are opened.
        with os.scandir(directory) as entries:
            for entry in entries:
                name = prefix + entry.name
                path = Path(entry.path)
                if name in directories:
                    ordinary(path.lstat(), directory=True)
                    visit(path, name + "/")
                elif name in expected:
                    found[name] = ordinary(path.lstat())
                else:
                    raise ValueError("Fit root contains an unexpected entry")

    visit(root)
    require(set(found) == set(expected), "Fit root missing planned file")
    require(sum(info.st_size for info in found.values()) <= MAX_FIT_TOTAL_BYTES,
            "Fit total exceeds configured bound")
    return found


def hash_fit_file(root, relative, prior):
    path = root.joinpath(*safe_relative(relative).parts)
    require(path.resolve(strict=True).is_relative_to(root), "Fit path escapes approved root")
    require(identity(ordinary(path.lstat())) == identity(prior), "Fit input changed")
    flags = (os.O_RDONLY | getattr(os, "O_BINARY", 0)
             | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0))
    descriptor = os.open(path, flags)
    try:
        info = ordinary(os.fstat(descriptor))
        require(identity(info) == identity(prior), "Fit input changed")
        with os.fdopen(descriptor, "rb") as stream:
            descriptor = None
            hashed = hashlib.sha256()
            length = 0
            while True:
                block = stream.read(min(1024 * 1024, prior.st_size - length + 1))
                if not block:
                    break
                length += len(block)
                require(length <= prior.st_size and length <= MAX_FIT_FILE_BYTES, "Fit input changed")
                hashed.update(block)
            require(length == prior.st_size and identity(ordinary(os.fstat(stream.fileno()))) == identity(prior),
                    "Fit input changed")
        require(identity(ordinary(path.lstat())) == identity(prior), "Fit input changed")
        return hashed.hexdigest(), length
    finally:
        if descriptor is not None:
            os.close(descriptor)


def verify_fit_root(root, plan, inventory, meta_receipt):
    root = Path(root)
    ordinary(root.lstat(), directory=True)
    root = root.resolve(strict=True)
    root_info = ordinary(root.lstat(), directory=True)
    expected = {}
    labels = sorted(plan["class_coverage"]["train"])
    require(bool(labels) and all(set(plan["class_coverage"][fold]) == set(labels)
                                for fold in (*FIT_FOLDS, "test")), "Fit label coverage mismatch")
    class_indices = {label: index for index, label in enumerate(labels)}
    for fold in FIT_FOLDS:
        for relative in plan["paths"][fold]:
            label = safe_relative(relative).parts[2]
            require(label in class_indices and relative not in expected, "Fit path or label collision")
            expected[relative] = (fold, class_indices[label])
    require(bool(expected) and not set(expected).intersection(plan["paths"]["test"]),
            "Fit selection overlaps held-out")
    observed = enumerate_fit(root, expected)
    rows = []
    totals = {fold: {"rows": 0, "bytes": 0} for fold in FIT_FOLDS}
    for relative, (fold, index) in sorted(expected.items()):
        fingerprint, length = hash_fit_file(root, relative, observed[relative])
        require(fingerprint == inventory["image_sha256"][relative], "Fit input digest mismatch")
        rows.append({"path": relative, "fold": fold, "class_index": index,
                     "sha256": fingerprint, "bytes": length})
        totals[fold]["rows"] += 1
        totals[fold]["bytes"] += length
    # Recheck the inventory and identities after the stream read. The root
    # must still be an owner-controlled immutable snapshot; this is not a
    # general defence against concurrent hostile filesystem writes.
    require(identity(ordinary(root.lstat(), directory=True)) == identity(root_info), "Fit root changed")
    final = enumerate_fit(root, expected)
    require(all(identity(final[name]) == identity(info) for name, info in observed.items()), "Fit input changed")
    return {
        "version": "plantvillage-fit-input-receipt-v1",
        "metadata_preflight_sha256": digest(canonical(meta_receipt)),
        "plan_sha256": meta_receipt["plan_sha256"],
        "inventory_sha256": meta_receipt["inventory_sha256"],
        "review_sha256": meta_receipt["review_sha256"],
        "fit_manifest_sha256": digest(canonical(rows)),
        "planned_class_indices": class_indices,
        "verified_fit_inputs": totals,
        "heldout_image_bytes": "not_accessed_or_verified",
        "image_decoding": "not_checked",
        "near_duplicate_content": "not_independently_checked",
        "training": "not_run",
        "release": "not_authorized",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("train", "test", "leaf-map", "plan", "expected-plan-sha256",
                 "inventory", "expected-inventory-sha256", "review", "expected-review-sha256",
                 "fit-root"):
        parser.add_argument("--" + name, required=True)
    args = parser.parse_args()
    try:
        train, train_hash = read(args.train)
        test, test_hash = read(args.test)
        mapping, map_hash = read(args.leaf_map)
        plan_raw = read_manifest(args.plan)
        inventory_raw = read_manifest(args.inventory)
        review_raw = read_manifest(args.review)
        receipt = preflight(
            train, test, mapping,
            {"train": train_hash, "test": test_hash, "leaf_map": map_hash},
            plan_raw, args.expected_plan_sha256,
            inventory_raw, args.expected_inventory_sha256,
            review_raw, args.expected_review_sha256,
        )
        # Do not inspect the fit directory until the exact metadata/rights gate passes.
        plan = sealed(plan_raw, args.expected_plan_sha256)
        inventory = sealed(inventory_raw, args.expected_inventory_sha256)
        result = verify_fit_root(args.fit_root, plan, inventory, receipt)
    except (OSError, TypeError, ValueError, KeyError, RecursionError, OverflowError):
        print("Fit input verification blocked; no receipt produced.", file=sys.stderr)
        return 2
    print(json.dumps(result, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
