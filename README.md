# AgriShield

AgriShield is an agricultural intelligence portfolio project that combines a crop-photo examination interface, a plant-disease prediction API, and separate foundations for weather, risk, advisory and insurance features. Its goal is to present useful evidence and uncertainty rather than treat an image classifier or an AI-generated response as a definitive diagnosis.

**Release status (28 December 2026):** the premium Field Intelligence landing and examination workspace, API hardening and model-evidence improvements are in review branches. They are not deployed or approved as a production disease-diagnosis service. No farmer records, field accuracy, insurance payouts, live weather data or live AI-provider workflows have been independently verified in this release rehearsal.

## Architecture

```mermaid
flowchart TD
    U[Browser: landing and examination] --> P[Crop image API]
    P --> E[Image validation and preprocessing]
    E --> M[Configured prediction model]
    M --> R[Prediction evidence and uncertainty]
    U --> N[Separate application API]
    N --> D[Prisma PostgreSQL data model]
    U --> A[Optional advisory API]
    A --> X[Configured external AI provider]
```

This diagram describes source-level component roles, not a verified deployed topology.

| Directory | Responsibility and current boundary |
|---|---|
| [frontend/](frontend) | Static landing, dashboard, image selection and result presentation. The premium redesign lives in review branches. |
| [backend/](backend) | Python FastAPI, crop-image prediction, training and rainfall/insurance operator routes. The checked-in source does not establish current model weights, label provenance or production readiness. |
| [server/](server) | Express application API for weather/risk/insurance/authentication and operator functionality, with a Prisma PostgreSQL schema. A deployed, securely configured database and end-to-end workflows have not been verified. |
| [ai-server/](ai-server) | Separate optional advisory/chat service with configured external provider clients. Never embed keys in the browser and do not present generated suggestions as verified crop-treatment advice. |
| [requirements.txt](requirements.txt) | Python service dependencies. This is not a frozen, independently security-audited production dependency lock. |

### API surfaces

The crop API is defined in [backend/app.py](backend/app.py). Main contains `GET /health`, `POST /predict` and `POST /predict/enhanced`, as well as drought, payout and risk management routes under `/admin`. Presence of a route is not evidence of a working hosted service or authorized access. Operator routes must remain fail-closed until access control, least privilege, auditing and deployment configurations have been verified.

## Local development and evidence

Work from a separate clean checkout. Use fictional or generated fixtures; do not use real farmer accounts, farm photographs or financial data for unverified testing.

```sh
git clone https://github.com/Manju10092006/AgriShield.git
cd AgriShield
python -m venv .venv
```

The Python, Node and advisory services have distinct dependencies and runtime configurations. Inspect their entry points and dependency files before installation. Do not start an application with copied production credentials or connect an isolated test to a production database/provider. Serving the legacy static frontend alone is not an end-to-end crop examination test, and its external requests must be blocked or intercepted when testing.

The crop inference path requires compatible, rights-cleared model bytes and the original class-index mapping. Do not train, download, substitute or publish an artifact unless its source rights, exact class ordering, data provenance and scientific evaluation protocol are established. The bundled rainfall CSV has not been validated for units, observation provenance or published baseline and should not be used for numeric risk or payout claims.

## Engineering review milestones

| Review | Verified scope and limitations |
|---|---|
| [PR #2: Field Intelligence](https://github.com/Manju10092006/AgriShield/pull/2) | Premium landing/examination direction and a static fixture build. Existing useful workflow preserved; no live disease inference or deployment claim. |
| [PR #3: bounded image decoding](https://github.com/Manju10092006/AgriShield/pull/3) | Isolated upload/decoder hardening tests; no real farmer images used. |
| [PR #4: incident recovery](https://github.com/Manju10092006/AgriShield/pull/4) | Recovery and safe release documentation; actual hosted database backups and RPO/RTO are not proven. |
| [PR #5: simulation integrity](https://github.com/Manju10092006/AgriShield/pull/5) | Fail-closed handling for corrupt local simulation records. No actual payout or farmer record used. |
| [PR #6: workspace accessibility](https://github.com/Manju10092006/AgriShield/pull/6) · [PR #7: prediction ranking evidence](https://github.com/Manju10092006/AgriShield/pull/7) | PR #7 merged into PR #6's review branch, not main. Hosted synthetic browser regression checks at 390px and 1440px passed; prediction evidence is checked before presentation rather than silently fabricated. |
| [PR #8: grouped training file provenance](https://github.com/Manju10092006/AgriShield/pull/8) | Sealed split file verification tests on Windows and Linux, including complementary platform-specific link checks; no actual training data or accuracy estimate. |

### Integrated rehearsal: synthetic fixtures only

A local integration candidate applied exact review changes from PRs #6, #3, #4 and #8 without conflicts (not a remote commit or release). The resulting fixture build and 72 Python checks completed: 71 passed, one platform-specific check skipped. Five Node contracts passed. At desktop 1440px and mobile 390px, an actual isolated browser sent generated images to a loopback FastAPI service: a generated animated PNG was rejected with HTTP 400, a valid generated PNG returned HTTP 200 with an explicitly stubbed 91/9 ranking, no processing slot remained held, and no page error or overflow was observed. The separate enhanced route was checked over HTTP as well. Model readiness remained HTTP 503. This proves the tested error/retry and presentation paths under a stub, not a real model prediction or disease accuracy.

A subsequent local integration also added PR #5 without conflicts. The exact follow-up review retains weather retrieval timestamps and locally expires stale snapshots without automatic provider requests; unmapped crops no longer inherit invented reference conditions or pests. The previous two-size browser rehearsal verified these behaviors with synthetic intercepted results, not real field measurements. All nine simulation and four admin checks passed. In the built dashboard, desktop and mobile checks confirmed the fictional insurance figures are explicitly labelled and the unavailable payout queue is disabled, with no payment initiated and no admin/rainfall-provider requests. This is a browser/fixture result, not verified insurance coverage, operational payouts or rainfall data.

## Production release gates

- Obtain and verify rights-cleared model and dataset provenance, label-index mapping, exact artifact hashes, genuinely independent evaluation groups, per-class results, calibration and failure/abstention behavior.
- Verify crop-photo upload limits, file type and decode bounds, cleanup, authorized access, sensitive-data retention and user-visible uncertainty through the actual application.
- Configure distinct authenticated service identities, restricted CORS, secrets, database access/backup, error monitoring and bounded API load. Measure concurrent load and recovery rather than assuming capacity from a local fixture.
- Establish weather/rainfall source, units, geography, baseline, licensing and evidence before displaying numerical risk or insurance guidance. Insurance decisions require verified rules and authorized human oversight.
- Verify a frontend preview against the actual backend in isolated staging; promote only tested and reversible changes. Vercel and Render are intended hosting options, not proof of a deployment.

AgriShield is a research and engineering project, not a substitute for a qualified agronomist, pesticide recommendation, financial advice or insurance determination.

## Detailed configuration and operations (review branch)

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
