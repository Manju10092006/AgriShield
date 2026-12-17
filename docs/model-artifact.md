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
