# Verify a physically separated grouped fit snapshot

The [group planner](plantvillage-group-plan.md) and [training metadata preflight](training-data-preflight.md) already freeze a group-disjoint selection and bind inventory claims to review metadata. They do not open image files. The legacy `backend/train.py` still uses its own directory split and must not be interpreted as using that plan.

`scripts/verify_grouped_fit_inputs.py` is the next **pre-training** gate. It reruns the exact sealed metadata preflight and then checks actual **train and validation bytes only**, in an independently materialized fit-only directory. It does not decode images, train, load a model, evaluate test files, authorize a release, or establish that the current legacy model used these inputs.

## Before running

Only an authorized data custodian may materialize the exact selected train/validation paths from an approved, provenance-cleared, immutable dataset. Use an isolated fit-only snapshot containing just the expected `raw/color/<class>/<filename>` hierarchy. Copy the selected files as independent regular files; do not use symbolic links, junctions, reparse points, or hardlinks into another dataset. Keep held-out files in a different restricted location inaccessible to the trainer. Do not point the verifier at the original combined source archive or dataset directory. It will reject any extra entries, including held-out and unresolved paths, even if they have harmless names.

This does not grant data acquisition, training or distribution rights. The existing full 38-class author metadata plan is blocked because eight classes lack resolved group coverage. An unidentified local dataset/legacy weights cannot pass by inventing source groups, rights records, or matching class names.

## Command

Use only locally retained approved metadata and a separate immutable fit root. Digest variables below must be the independently recorded expected seals, not recalculated after a change.

```sh
python scripts/verify_grouped_fit_inputs.py \
  --train color_train.txt --test color_test.txt --leaf-map leaf-map.json \
  --plan plan.json --expected-plan-sha256 "$PLAN_SHA256" \
  --inventory inventory.json --expected-inventory-sha256 "$INVENTORY_SHA256" \
  --review review.json --expected-review-sha256 "$REVIEW_SHA256" \
  --fit-root fit-only
python -m unittest discover -s tests -p test_grouped_fit_inputs.py -v
```

The original source-list test metadata is needed to recompute and verify the frozen grouping; no held-out **image bytes** are opened. The tool validates the exact fit directory inventory before opening a single fit file. It rejects unsafe paths, unexpected directories/files, missing paths, symbolic links, Windows junction/reparse points and hardlinks. It streams SHA-256 of each selected fit file against the independently sealed inventory, with a 10 MiB per-file and 20 GiB total verification bound. It rechecks path and file identities/inventory before and after reading.

This is an owner-controlled immutable snapshot contract, not a general hostile-filesystem or concurrent-mutation defence. Preserve the fit root as immutable between verification and future use; do not allow untrusted writers or use a mutable shared directory. File identity and SHA-256 checks cannot authenticate a fabricated rights review, establish perceptual near-duplicate separation, verify actual held-out bytes, or prove valid image content. Decoding and source lineage/field separation need their own validation.

## Receipt and future trainer integration

Exit 2 emits a generic blocked message and no receipt. Exit 0 emits aggregate verified train/validation rows and bytes, the original metadata preflight/plan/inventory/review seals, a SHA-256 of canonical fit rows (relative path, fold, numeric class index, verified byte digest and size), and an explicit `planned_class_indices` mapping. It does not emit the fit root or image paths. Retain the receipt and its independently recorded seal in the authorized private experiment record.

The numeric class mapping is a deterministic **new planned** order (Python ordinal sorting of the frozen plan's class labels). It applies only to a future grouped retraining using this receipt. It is not the original generator's index export, not the label order of the legacy local artifact, and not permission to write a serving manifest. The future manifest-consuming trainer must use these verified exact train/validation paths and explicit class order, verify its actual generator's numeric `class_indices`, augment train only, evaluate validation without random transforms or shuffle, and export the actual original mapping from the completed run. Bind the resulting trusted model artifact, configuration and mapping to the fit receipt and source seals. Never use the held-out bytes during fitting or model selection. A separate authorized evaluation must verify those held-out bytes and evaluate once against the frozen model, then assess independent field data. All model, rights, deployment and accuracy gates remain unresolved until actually verified.

## What the synthetic tests establish

Generated opaque byte fixtures use image-like filenames only; they are not real crop images. Tests verify exact file selection, deterministic receipts and numeric order, actual byte hash mismatch, missing/extra/held-out/unresolved path rejection before content access, per-file/aggregate bounds, hardlink and symlink rejection, Windows reparse/junction handling, and file-backed CLI seals and generic output. Platform-specific junction/symlink checks are skipped when unavailable and should be rerun on the intended training filesystem. They do not train or validate prediction accuracy.
