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
  trailing slash. The static build includes the Field Intelligence landing at
  `/`, the crop examination workspace at `/dashboard/`, and the full legacy
  workspace at `/dashboard.html`. These two workspaces use the same validated
  public prediction origin. The build copies only allowlisted public static
  files; the separately hosted AI services are not included. A missing or
  invalid browser API origin disables prediction outside explicit local
  development. Add only specific preview origins to Render for preview testing.
  Optional AI is separate from prediction: `AGRISHIELD_PUBLIC_AI_ORIGIN`
  is unset by default and, if specified at build time, must be a canonical
  non-loopback HTTPS origin. Only explicit local developer configuration on a
  loopback page may use an HTTP loopback AI origin. There is no default AI
  endpoint or silent provider fallback. Browser-side provider keys are not
  read by voice output. Speech defaults off; enabling it requires explicit,
  origin-bound consent, which is revoked on mute. Microphone capture requires
  review and deliberate Send. Optional Puter vision and weather-summary
  requests remain separately user-initiated, not automatic alternatives.
  Do not promote optional AI until exact service ownership, provider
  authorization, credentials stored server-side, CORS, quota/cost, privacy,
  abuse limits and real authorized request/response testing are established.
  No hosted AI service or voice delivery is verified by these fixtures.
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

Both prediction routes additionally select only the JPEG/PNG decoders, limit
decoded dimensions to 20 megapixels and require one still image (animated PNG
is rejected rather than silently classifying the first frame). Malformed image
metadata, including data that exceeds Pillow's PNG decompression guard, returns
a generic HTTP 400 before any model access for that request. This is a decode boundary, not
a guarantee against all resource-exhaustion or parser vulnerabilities.

This is a per-request application limit, not a traffic or concurrency limit.
Configure the serving edge to enforce request-size, timeout and aggregate
resource limits separately, and provision temporary disk for concurrent uploads.
Synthetic route tests use a reduced cap and do not require trained artifacts:

```sh
python -m unittest discover -s tests
```

For staging and promotion, see the [split release checklist](docs/split-release-runbook.md). For crashes, diagnostic failures, privacy incidents, backup/restore procedures and rollback decisions, see the [incident response and recovery guide](docs/incident-recovery.md).

### Built frontend route integration (synthetic preview)

```sh
AGRISHIELD_PUBLIC_API_ORIGIN=https://api.example.invalid node scripts/build-vercel.mjs
node tests/public-api-origin-contract.cjs
python -m http.server 8765 --bind 127.0.0.1 --directory dist
# From another shell with isolated Playwright/Chromium dependencies installed:
WIDTH=1440 NODE_PATH=/path/to/node_modules node tests/built-workspace-journey.cjs
WIDTH=390 NODE_PATH=/path/to/node_modules node tests/built-workspace-journey.cjs
```

The fixture uses the reserved API origin, generates local synthetic photo inputs, blocks outbound traffic, and intercepts prediction and explicitly requested weather results. It exercises the actual built URLs, the direct companion-to-full dashboard link, both app configurations, route focus, rainfall comparison, and invalid-origin rejection. Set `PREVIEW_DIR` to an existing writable screenshot directory to review the landing, empty/result examination, overview, crop, weather and rainfall journey at both widths. These images represent synthetic fixtures only. No real-model or deployment verification is implied.

### Optional AI and voice boundary (synthetic preview only)

```sh
AGRISHIELD_PUBLIC_API_ORIGIN=https://api.example.invalid AGRISHIELD_PUBLIC_AI_ORIGIN=https://ai.example.invalid node scripts/build-vercel.mjs
node tests/optional-ai-contract.cjs
python -m http.server 8765 --bind 127.0.0.1 --directory dist
# From a second shell with isolated Playwright/Chromium dependencies:
WIDTH=390 NODE_PATH=/path/to/node_modules node tests/optional-ai-browser.cjs
WIDTH=1440 NODE_PATH=/path/to/node_modules node tests/optional-ai-browser.cjs
```

These reserved origins are synthetic fixture destinations only. The optional
AI browser test intercepts all remote requests, checks the actual built
configuration, explicit chat/advisory and microphone Send, consent persistence
only for the exact AI origin, muted stale speech, and missing/invalid origin
behavior. The advisory cache is page-local and bounded; older persisted
advisory entries are no longer read or written. Do not place a provider key
in browser storage or public configuration. Existing browser-stored keys are
not used by voice output; remove obsolete credentials through the browser’s
site-data controls as appropriate. These tests do not establish real AI,
authentication, speech quality, model efficacy, or deployment readiness.
