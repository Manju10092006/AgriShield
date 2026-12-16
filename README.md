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
```

The focused test suite does not require TensorFlow or a trained model. The full
application still needs the dependencies in `requirements.txt` and its model
assets to run real prediction.
