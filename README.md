# AgriShield
## Internal rainfall and payout operations

The FastAPI `/admin/*` routes are for trusted operators, not grower dashboard users.
They are unavailable by default (HTTP 503). If an operator workflow is needed, use a
trusted server/network boundary and TLS, then set `AGRISHIELD_ADMIN_TOKEN` in the
FastAPI service's secret environment to a unique value from `secrets.token_urlsafe(32)`.
Pass it only in the operator client's `Authorization: Bearer …` header. Missing or
invalid credentials return HTTP 401 without running the operation. Keep the token
out of browser bundles, source control, logs, and shell history. Rotate it through
the service's secret manager. This interim service credential is not a user-account
role system; use individual identities and audit logging before a broader rollout.

The public dashboard no longer starts the operator workflow and still uses the
existing crop prediction endpoints. The local verification below uses synthetic
records and stubs model inference and the monitor; it never initiates a payout.

```sh
python -m pip install fastapi httpx python-multipart pandas
python -m unittest discover -s tests -v
node --test tests/dashboard-rank-contract.cjs
```

The Node fixture exercises the crop examination handlers with synthetic results.
When supplied, ranked details must agree with the leading prediction; malformed
or contradictory rankings make the result unavailable without clearing the
selected photo. No real model or live service is involved.

The focused test suite does not require TensorFlow or a trained model. The full
application still needs the dependencies in `requirements.txt` and its model
assets to run real prediction.

## Split frontend and API deployment

- **Render:** configure a Python web service from the repository root. Build:
  `pip install -r requirements.txt`. Start:
  `uvicorn backend.app:app --host 0.0.0.0 --port $PORT`.
  Set `AGRISHIELD_CORS_ORIGINS` to the exact HTTPS Vercel origins that may call
  this API, comma-separated, without trailing slashes. Do not put the operator
  credential in Vercel or enable the rainfall monitor for this release.
- **Vercel:** import the repository root with no frontend framework preset and
  set `AGRISHIELD_PUBLIC_API_ORIGIN` to the Render HTTPS origin, without a
  trailing slash. The static build publishes the Botanical Laboratory landing at
  `/` and the reviewed crop examination workspace at `/dashboard/`. The older
  dashboard and separately hosted AI services are not included. Add only
  specific preview origins to Render as needed for preview testing.
- **Release gate:** provision the vetted `models/crop_disease_model.h5` and its
  matching [ordered-label manifest](docs/model-artifact.md) separately. Neither
  is bundled in this repository. Verify the model and label order using the
  training release, and confirm inference with an approved fixture before
  release. `/health` is a process check, not proof that inference works.
  Keep `/health` as Render's process check. `GET /ready/model` reports whether
  the responding worker has cached a validated model and label pair. It returns
  503 with `not_loaded` before the first validated load or after restart; it
  returns 200 with `ready` once the pair is cached. It never loads the model,
  can report ready while inference is busy, and does not verify inference success
  or accuracy. Do not use it as the process check on a lazy-loading deployment.
  Operator routes remain disabled by default.

### Crop upload boundary

Both FastAPI crop prediction routes retain the 10 MiB image limit. They also
enforce an 11 MiB cap on the complete HTTP body before multipart parsing,
including fields and framing, even if there is no declared length. The request
is temporarily spooled outside the application tree; the bounded spool is closed
on success, rejection, or disconnect. Other routes are unaffected.

This is a per-request application limit, not a traffic or concurrency limit.
Configure the serving edge to enforce request-size, timeout and aggregate
resource limits separately, and provision temporary disk for concurrent uploads.
Synthetic route tests use a reduced cap and do not require trained artifacts:

```sh
python -m unittest discover -s tests
```

For staging checks and incident recovery, see the [split release runbook](docs/split-release-runbook.md).
