# Synthetic prediction ranking CI

This independent workflow tests the exact two prediction workspaces, companion photo/request race, optional vision consent and public API origin contracts; it does not invoke a prediction service, evaluate a disease model or deploy anything. It runs on relevant pull-request changes and main pushes, using a [standard GitHub-hosted runner free for public repositories](https://docs.github.com/en/actions/reference/runners/github-hosted-runners). Ubuntu 24.04, Node 22, read-only permissions, concurrency cancellation, 12-minute job deadline, no credentials persisted/cache/artifacts/deployment secrets. Actions pin exact official [checkout v7.0.1](https://github.com/actions/checkout/releases/tag/v7.0.1) and [setup-node v7.2.0](https://github.com/actions/setup-node/releases/tag/v7.2.0).

## Local reproduction on a disposable Linux checkout

```sh
node --test tests/dashboard-rank-contract.cjs tests/legacy-rank-contract.cjs tests/public-api-origin-contract.cjs tests/dashboard-photo-race.cjs tests/vision-fallback-contract.cjs
AGRISHIELD_PUBLIC_API_ORIGIN=https://api.example.invalid AGRISHIELD_PUBLIC_AI_ORIGIN='' node scripts/build-vercel.mjs
bash tests/ci-prediction-ranking.sh
```

The script installs only the direct synthetic browser fixture dependencies (Playwright Core 1.57.0, Sparticuz Chromium 143.0.4) into an isolated temporary directory; lifecycle scripts are disabled, no app dependencies/lockfiles are changed. Transitive dependency versions are not fully locked. It serves only the public allowlisted build at 127.0.0.1:8765. The build uses the reserved .invalid origin and no AI origin; the test intercepts health/predict with fictional JSON and a generated one-pixel image, cancels all nonfixture requests, and dismisses the optional external AI consent prompt. No farmer data, model weights, actual AI/LLM/provider requests, backend process, or production credentials. Registry downloads for fixture setup are distinct from app network requests.

Both 390px and 1440px run the exact `tests/prediction-ranking-browser.cjs` fixture, including valid results, inconsistent ranks and impossible probability mass, malformed JSON, stale state clearing, compatible valid ranks and low-score consent behavior. Historical baseline mode is disabled. Each process has 180 seconds and both widths are attempted; any nonzero exit or timeout fails the job, even if an earlier assertion printed PASS. The loopback server is stopped on exit.

## Verified scope

Review base `04f13b72eb395a2bdb16d92760577daca40756ca` (PR7): separate Windows temp source slice, all ten exact source/test Git blobs verified. Node 22.14.0, the exact expanded five-file Node command above passed 8/8 test entries, 0 failures and 0 skipped (980 ms), including the vision fixture's six internal exact-function cases. All 20 allowlisted frontend source blobs verified, actual fixture-origin build produced exactly 21 files and each copied asset matched its Git blob. The generated config contained only the reserved .invalid prediction origin. The previous cloud built-browser 390 run reached final assertions but timed out; it was not a clean process pass. The proposed hosted workflow and exact Linux browser setup have not run yet. Check both actual process exits and logs before claiming browser/hosted success. A failure is not permission to bypass the fixture.

These checks verify synthetic response contracts, not biological accuracy, field reliability, trained-model provenance, disease effectiveness, hosted routes, real AI consent, performance, or production readiness. No app runtime/UI changes accompany this workflow. A path-filtered job may not run on unrelated changes; do not report a skipped job as a pass.
