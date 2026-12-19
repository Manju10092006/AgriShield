# Crop photo model artifact

The inference worker requires both `models/crop_disease_model.h5` and
`models/crop_disease_model.manifest.json`. Use only trusted release artifacts
on an immutable/read-only inference filesystem. The digest matches the exact
weights bytes; it does not authenticate an untrusted manifest or make HDF5
deserialization safe for user-provided models.

The training export writes schema version 1, the weights' SHA-256,
and class names in actual training generator index order. Retain the two files
together; runtime dataset directories are unnecessary and never supply labels.
Legacy weights without the original generator index mapping must remain
unavailable; do not recreate labels from current folder order.
The loader checks the pair before attempting deserialization and verifies the
loaded input/output shapes before marking the model usable. Replace artifacts
through a new deployment and worker restart rather than modifying files in place.

No trained weights, original class mapping, or model-quality evidence ships with
this change. Synthetic tests prove label binding and unavailable behavior only.

## Offline release preflight

From the repository root, use the training run's independently retained
`class_indices` JSON export (a label-to-zero-based-index object), not a file
reconstructed from the serving manifest or current directory order:

```sh
python -m scripts.check_model_release \
  --weights models/crop_disease_model.h5 \
  --training-indices /trusted/release/training-class-indices.json
```

The command reuses the runtime artifact validator and compares the
manifest's exact label sequence against the original training indices.
It exits 2 for an unavailable, invalid or mismatched artifact and reports a
fixed reason without echoing paths or label values. An exit 0 only confirms
this offline check; the output explicitly shows `inference: not_checked`.
The command does not deserialize the model, validate model shape or accuracy,
or authenticate its provenance. A passing check does not enable diagnosis:
continue with the [staging gates](split-release-runbook.md) using an approved
non-private photo and the trusted immutable release pair. If the original
mapping was not retained, keep diagnosis unavailable.
