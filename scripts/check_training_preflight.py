"""Validate a sealed grouped training inventory without opening images or weights."""
import argparse
import json
import re
import sys
from urllib.parse import urlsplit

# Existing planner is the source of truth for all group/fold assignments.
from plan_plantvillage_split import (assign, canonical, digest, FOLDS,
                                    read_manifest)
from audit_plantvillage_split import read, leaf_map, path_list, unique_pairs

VERSION = "plantvillage-training-preflight-v1"
HEX = re.compile(r"[0-9a-f]{64}")
REVIEW = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}")


def valid_digest(value):
    return isinstance(value, str) and HEX.fullmatch(value) is not None


def require(test, message):
    if not test:
        raise ValueError(message)


def sealed(raw, expected):
    require(valid_digest(expected) and digest(raw) == expected, "Seal mismatch")
    return json.loads(raw, object_pairs_hook=unique_pairs)


def identifier(value, limit=500):
    return (isinstance(value, str) and 0 < len(value) <= limit
            and value == value.strip() and value.isprintable())


def https_source(value):
    if not identifier(value, 1000):
        return False
    parts = urlsplit(value)
    return (parts.scheme == "https" and bool(parts.hostname)
            and parts.username is None and parts.password is None
            and not parts.query and not parts.fragment)


def reviewed_ref(value):
    return isinstance(value, str) and REVIEW.fullmatch(value) is not None


def preflight(train_text, test_text, map_text, source_sha256,
              plan_raw, expected_plan, inventory_raw, expected_inventory,
              review_raw, expected_review):
    plan = sealed(plan_raw, expected_plan)
    require(isinstance(plan, dict), "Invalid plan")
    policy = plan.get("policy")
    require(isinstance(policy, dict) and set(policy) == {
        "seed", "validation_percent_of_train_groups",
        "minimum_groups_per_class_per_fold"}, "Invalid plan policy")
    seed = policy["seed"]
    percent = policy["validation_percent_of_train_groups"]
    minimum = policy["minimum_groups_per_class_per_fold"]
    require(all(type(i) is int for i in (seed, percent, minimum))
            and -(2**63) <= seed < 2**63, "Invalid plan policy")
    require(set(source_sha256) == {"train", "test", "leaf_map"}
            and source_sha256 == {"train": digest(train_text.encode("utf-8")),
                                  "test": digest(test_text.encode("utf-8")),
                                  "leaf_map": digest(map_text.encode("utf-8"))},
            "Invalid source digests")
    # Existing assign() recomputes groups, counts, exclusion policy and all
    # three folds. Do not accept a re-sealed manually modified plan.
    recomputed = assign(train_text, test_text, map_text, seed, percent, minimum)
    recomputed["source_sha256"] = source_sha256
    require(canonical(recomputed) == plan_raw, "Plan or sources changed")

    inventory = sealed(inventory_raw, expected_inventory)
    require(isinstance(inventory, dict) and set(inventory) == {
        "version", "plan_sha256", "archive_sha256", "image_sha256"},
        "Invalid inventory fields")
    require(inventory["version"] == "plantvillage-image-inventory-v1"
            and inventory["plan_sha256"] == expected_plan
            and valid_digest(inventory["archive_sha256"]),
            "Inventory identity mismatch")
    images = inventory["image_sha256"]
    require(isinstance(images, dict), "Invalid image inventory")

    mapping = leaf_map(map_text)
    _, source_train = path_list(train_text)
    _, source_test = path_list(test_text)
    entries = {path: (label, key) for path, label, key in source_train + source_test}
    selected = {path: fold for fold in FOLDS for path in plan["paths"][fold]}
    require(len(selected) == sum(len(plan["paths"][fold]) for fold in FOLDS)
            and set(selected) == set(images)
            and len({path.casefold() for path in selected}) == len(selected),
            "Image inventory does not exactly match selected paths")
    seen_hashes = {}
    for path, fold in selected.items():
        label, key = entries[path]
        candidates = mapping.get(key, []) if key else []
        if len(candidates) > 1:
            candidates = [group for group in candidates if label in group]
        require(len(candidates) == 1, "Selected path has unresolved lineage")
        fingerprint = images[path]
        require(valid_digest(fingerprint), "Invalid image digest")
        identity = (fold, label, candidates[0])
        if fingerprint in seen_hashes:
            require(seen_hashes[fingerprint] == identity,
                    "Identical content crosses a supplied group, label or fold")
        seen_hashes[fingerprint] = identity

    review = sealed(review_raw, expected_review)
    require(isinstance(review, dict) and set(review) == {
        "version", "plan_sha256", "inventory_sha256", "archive_sha256",
        "source_url", "source_version", "license_id", "attribution",
        "rights_decision", "rights_review_reference", "lineage_review_reference",
        "near_duplicate_review_reference", "derived_distribution_decision",
    }, "Invalid review fields")
    require(review["version"] == "plantvillage-training-review-v1"
            and review["plan_sha256"] == expected_plan
            and review["inventory_sha256"] == expected_inventory
            and review["archive_sha256"] == inventory["archive_sha256"],
            "Review identity mismatch")
    require(https_source(review["source_url"])
            and identifier(review["source_version"], 200)
            and identifier(review["license_id"], 200)
            and identifier(review["attribution"], 2000),
            "Incomplete source rights metadata")
    require(review["rights_decision"] == "training-and-heldout-evaluation-cleared"
            and reviewed_ref(review["rights_review_reference"])
            and reviewed_ref(review["lineage_review_reference"])
            and reviewed_ref(review["near_duplicate_review_reference"])
            and review["derived_distribution_decision"] == "not-cleared-by-this-check",
            "Review clearance missing or incompatible")

    return {
        "version": VERSION,
        "metadata_preflight": "passed",
        "plan_sha256": expected_plan,
        "inventory_sha256": expected_inventory,
        "review_sha256": expected_review,
        "class_count": len(plan["class_coverage"]["train"]),
        "selected_rows": {fold: len(plan["paths"][fold]) for fold in FOLDS},
        "excluded_unresolved_rows": {
            source: sum(classes.values()) for source, classes in
            plan["excluded_unresolved_by_source_and_class"].items()},
        "unique_claimed_image_digests": len(seen_hashes),
        "image_bytes": "not_checked",
        "rights_and_lineage_attestations": "not_independently_verified",
        "training": "not_run",
        "release": "not_authorized",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("train", "test", "leaf-map", "plan", "expected-plan-sha256",
                 "inventory", "expected-inventory-sha256", "review",
                 "expected-review-sha256"):
        parser.add_argument("--" + name, required=True)
    args = parser.parse_args()
    try:
        train, train_hash = read(args.train)
        test, test_hash = read(args.test)
        mapping, map_hash = read(args.leaf_map)
        result = preflight(
            train, test, mapping,
            {"train": train_hash, "test": test_hash, "leaf_map": map_hash},
            read_manifest(args.plan), args.expected_plan_sha256,
            read_manifest(args.inventory), args.expected_inventory_sha256,
            read_manifest(args.review), args.expected_review_sha256,
        )
    except (OSError, TypeError, ValueError, KeyError, RecursionError, OverflowError):
        print("Training metadata preflight blocked; no receipt produced.", file=sys.stderr)
        return 2
    print(json.dumps(result, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
