#!/usr/bin/env bash
# Synthetic ranking and legacy photo-selection fixtures only. Never launch the real prediction service.
set -euo pipefail
deps="$(mktemp -d "${RUNNER_TEMP:-/tmp}/agrishield-ranking.XXXXXX")"
server_pid=''
cleanup() {
  if [[ -n "$server_pid" ]]; then
    kill "$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
  fi
}
trap cleanup EXIT
(cd "$deps" && npm install --no-save --no-package-lock --ignore-scripts --no-audit --no-fund \
  --registry=https://registry.npmjs.org playwright-core@1.57.0 @sparticuz/chromium@143.0.4)
export NODE_PATH="$deps/node_modules"
export ORIGIN='http://127.0.0.1:8765'
# Do not run the optional historical baseline, nor substitute a different browser.
export EXPECT_BASELINE=0
unset AGRISHIELD_TEST_CHROMIUM
test -f dist/dashboard/api-config.js
grep -Fx 'window.AGRISHIELD_PUBLIC_API_ORIGIN = "https://api.example.invalid";' dist/dashboard/api-config.js
if grep -q 'AGRISHIELD_PUBLIC_AI_ORIGIN' dist/dashboard/api-config.js; then
  echo 'Unexpected AI origin in fixture build' >&2
  exit 1
fi
python3 -B -m http.server 8765 --bind 127.0.0.1 --directory dist >"$deps/static.log" 2>&1 &
server_pid=$!
ready=false
for _ in {1..40}; do
  if ! kill -0 "$server_pid" 2>/dev/null; then
    echo 'Fixture server exited' >&2
    exit 1
  fi
  if curl --noproxy '*' --fail --silent --max-time 1 "$ORIGIN/dashboard/" >/dev/null; then
    ready=true
    break
  fi
  sleep 0.25
done
if [[ "$ready" != true ]]; then
  echo 'Fixture server did not become ready' >&2
  exit 1
fi
# Attempt both widths even if one fails. A timeout or nonzero process exit
# is a CI failure, even if an earlier assertion printed PASS.
failed=0
for width in 390 1440; do
  for fixture in prediction-ranking-browser legacy-photo-selection-browser; do
    echo "Running $fixture at viewport $width"
    if WIDTH="$width" timeout 180s node "tests/$fixture.cjs"; then
      echo "$fixture completed at width $width"
    else
      status=$?
      echo "$fixture failed at width $width (exit $status)" >&2
      failed=1
    fi
  done
done
exit "$failed"
