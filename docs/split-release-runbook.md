# Split release and recovery checklist

Use a separate preview and staging API before changing production. Record the
tested Git commit, frontend deployment, API deployment, configuration version,
and trusted model/manifest identifiers together. Keep the last known working
pair. Do not enable operator routes, provision paid services or publish
unverified rainfall data as part of this check.

## Verify the release candidate offline

From the repository root, with the dependencies in the README installed:

```sh
python -m unittest discover -s tests -q
AGRISHIELD_PUBLIC_API_ORIGIN=https://api.example.invalid node scripts/build-vercel.mjs
test -f dist/index.html && test -f dist/dashboard/index.html && test -f dist/dashboard.html
grep -Fx 'window.AGRISHIELD_PUBLIC_API_ORIGIN = "https://api.example.invalid";' dist/dashboard/api-config.js
```

The reserved origin is a build fixture, not a live endpoint. These checks
exercise synthetic route behavior and the static build, not hosted inference.

## Stage and decide whether to promote

1. Use the Render and Vercel commands in the README, pointing only the preview
   at the staging API. Allow only the exact preview origin in the API's CORS
   setting. Verify all three frontend routes and the generated
   `/dashboard/api-config.js` in the preview.
2. Check `GET /health` for liveness. Its HTTP 200 is not model readiness:
   `model_loaded` can be false before the first inference. Do not use this
   field as a substitute for a functional test. `GET /ready/model` is a separate
   per-worker cached-pair check (503 before a validated load, 200 after); it
   neither loads the model nor verifies inference and must not be used as
   the lazy-loading process liveness probe.
3. For inference, check the trusted model/manifest pair against
   [the artifact contract and offline preflight](model-artifact.md), including
   exact label order against the retained training index export. A preflight
   pass does not confirm inference. Send an approved non-private
   fixture from the preview browser. Verify the intended API origin is used,
   a usable response matches the expected schema and the UI renders only
   returned scores. Also check a benign invalid image; it must show a
   rejection rather than a score. Without the trusted pair and approved
   fixture, stop at preview and do not promote diagnosis.
4. Before promotion, confirm serving-level rate, timeout and concurrent upload
   limits. Confirm how monitoring distinguishes liveness failures, unusable
   inference and upload rejections. Record any untested gate explicitly.

## If the release fails

| Symptom | First check |
| --- | --- |
| Landing or workspace does not load | Check the static build output and published directory. Compare the preview deployment with its expected Git commit. |
| Workspace loads but cannot reach API | Check the built API origin and exact preview CORS origin. Fix settings and rebuild the frontend rather than adding wildcard CORS. |
| Health succeeds but prediction returns 503 | Look for the fixed `outcome=unavailable` event for that route. Check the trusted artifact pair and compatibility; never invent a label order or display a fake result. |
| Prediction returns 500 | Look for the fixed `outcome=internal_error` event and compare the active release and recent changes. Do not enable raw exception or crop-image logging. |
| Valid requests fail with 413 | Compare the 10 MiB image and 11 MiB full-body bounds with the serving edge's limits. Check file size and multipart overhead without capturing the photo in logs. |

Stop promotion, or revert the affected service to its last verified compatible
version using that service's release controls. If compatibility is uncertain,
restore the previous frontend/API pair and its matching immutable artifact
pair; do not restore a model by replacing files on running workers. Recheck
the preview paths, liveness and approved inference before resuming rollout. If
no trusted model is available, keep prediction visibly unavailable.

Save the UTC time range, release IDs, status codes and fixed log outcome in the
incident record, without photo data, paths or secrets. Do not delete or reset a
data store to resolve a failed rollout. This checklist does not verify a backup
restore, hosted rollback, real-model accuracy or production capacity. Follow the
[incident response and recovery guide](incident-recovery.md) for the complete
failure decision tree, actual storage inventory, restore drill and monitored
release controls.
