# Training inventory and provenance preflight (metadata only)

The current directory-based `backend/train.py` entrypoint remains available for local experimental work. It **does not consume a frozen grouped plan**, and a successful legacy training run or saved H5/class-index pair does not establish source rights, group independence, test coverage, or field efficacy. Do not run it on the existing unprovenanced local archive. The model artifact preflight checks a weight/label pairing, not dataset provenance. Never publish legacy weights merely because that check passes.

The separate `scripts/check_training_preflight.py` is a strict prerequisite for future grouped training, not an image auditor, trainer, or release authorization. It reuses the existing grouped planner rather than replacing it, recomputes the canonical plan from original source metadata and policy, verifies separately retained plan/inventory/review SHA-256 seals, requires exact selected-path inventory coverage, rejects case-fold path collisions and unresolved selected groups, and rejects a claimed identical content SHA-256 across distinct supplied groups, labels or folds. Duplicate content within a single resolved group/fold/label is allowed. Excluded unresolved rows remain visible in aggregate counts, never become selected rows, and may invalidate coverage according to the existing planner. No actual files listed as images are opened.

## Inputs and review sequence

1. First read the [source audit](plantvillage-source-audit.md) and [group planner](plantvillage-group-plan.md). Bind the source version to the exact metadata and review the license/attribution obligations before using any data. The author's source states CC BY-SA 3.0 and describes its intended application to derived algorithms; obtain a specific reviewed decision before actual training or distributing derived weights. The public metadata check currently blocks the full 38-class plan due to eight classes without resolved group coverage. Do not substitute a guessed group ID, quietly omit classes, lower a threshold after viewing outcomes, or fabricate rights clearance.
2. Only after authorized acquisition and lineage review, an authorized data custodian should generate a metadata inventory of the exact archive and selected files from a successful frozen plan. Compute actual SHA-256 hashes during that separate controlled process; this script does not read/hash image contents. Retain the source archive hash, inventory, plan and their independently recorded seals in access-controlled immutable storage. Review near-duplicates by image content and independently verify physical-leaf group IDs. A byte hash is not perceptual similarity.
3. Have an authorized reviewer document the permission to train/evaluate and independently review lineage/near-duplicates. Keep the actual review records and their references privately. The review JSON binds the decision to the exact archive/plan/inventory identities. Record its SHA-256 separately under reviewed immutable access. This script cannot verify that the referenced reviews are genuine, that a license was correctly interpreted, or that image hashes were honestly computed. Without a real clearance decision and corresponding evidence, do not run the trainer.

## Metadata schemas

Inventory version `plantvillage-image-inventory-v1`, exact fields:

| Field | Meaning |
|---|---|
| `version` | Literal version above |
| `plan_sha256` | SHA-256 of exact canonical frozen plan bytes |
| `archive_sha256` | SHA-256 of actual authorized source archive bytes, separately verified |
| `image_sha256` | Object mapping **every and only** selected plan-relative path to its actual lowercase 64-hex SHA-256; no excluded paths |

Review version `plantvillage-training-review-v1`, exact fields:

| Field | Meaning |
|---|---|
| `version` | Literal version above |
| `plan_sha256`, `inventory_sha256`, `archive_sha256` | Exact SHA-256 identities of records/authorized archive |
| `source_url`, `source_version` | HTTPS source URL without user information, query or fragment; exact source version |
| `license_id`, `attribution` | Actual reviewed source license identifier and required attribution; no blank values |
| `rights_decision` | Literal `training-and-heldout-evaluation-cleared` only when that permission is documented; unresolved or denied decisions block |
| `rights_review_reference`, `lineage_review_reference`, `near_duplicate_review_reference` | Nonempty private review record IDs, not personal data or credentials |
| `derived_distribution_decision` | Literal `not-cleared-by-this-check`; this metadata gate deliberately never authorizes derived artifact distribution |

All input JSON accepts no duplicate keys. The exact bytes, not a pretty-printed equivalent, are sealed. Never use synthetic test clearance/digests for a real archive, or submit review records to GitHub.

## Run and interpret

Run from a checked-out repository using authorized, locally retained **metadata only**, no model/actual image path arguments. Replace the placeholder digest variables with independently recorded SHA-256 values, never by re-sealing changed inputs during verification.

```sh
python scripts/check_training_preflight.py \
  --train color_train.txt --test color_test.txt --leaf-map leaf-map.json \
  --plan plan.json --expected-plan-sha256 "$PLAN_SHA256" \
  --inventory inventory.json --expected-inventory-sha256 "$INVENTORY_SHA256" \
  --review review.json --expected-review-sha256 "$REVIEW_SHA256"
python -m unittest discover -s tests -p test_training_preflight.py -v
```

Exit 2 provides a generic blocked message and no receipt. Exit 0 emits a JSON receipt with only the three seals, aggregate row/class counts, excluded counts, and number of unique claimed image digests; it does not echo image paths, reviewer metadata or archive location. It explicitly says image bytes not checked, attestations not independently verified, training not run and release not authorized. This is not independent readiness or accuracy evidence.

## Remaining integration gate

The next standalone gate is the [fit-only input verifier](grouped-fit-inputs.md), which checks exact actual train/validation bytes and a separately materialized fit-only root, but never opens held-out image bytes or starts training. Its planned numeric class order applies only to future grouped training; it does not establish the original mapping of any legacy artifact.

A separate manifest-consuming trainer still needs to verify and consume that immutable fit snapshot, use the explicit planned label order and export the actual generator's numeric class indices. Train only on `train`, augment only there, validate unaugmented and without shuffle on `validation`; keep `test` unavailable to model selection or hyperparameter tuning. Bind the training artifact and actual original numeric class-index export to the reviewed plan/inventory/fit receipt and training config. Separate final held-out evaluation must verify its exact files without fitting, report per-class precision/recall and uncertainty, and record source limitations. The legacy training function cannot satisfy these gates by creating a manifest after the fact. No release until the approved real-model/archive, rights, classifier evaluation, independent field photos, safety and [artifact/release checks](model-artifact.md) are independently established.
