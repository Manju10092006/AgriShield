"""FastAPI integration tests with synthetic records and no model or monitor runs."""

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from types import ModuleType
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient

# Route integration is run without loading TensorFlow or a model artifact.
fake_predict = ModuleType("backend.predict")
fake_predict._MODEL = None
fake_predict.predict_image = Mock(
  return_value={"confidence": 0.9, "label": "synthetic result"}
)
original_predict = sys.modules.get("backend.predict")
sys.modules["backend.predict"] = fake_predict
try:
  from backend.app import app, insurance_config, rainfall_monitor
finally:
  if original_predict is None:
    sys.modules.pop("backend.predict", None)
  else:
    sys.modules["backend.predict"] = original_predict

TOKEN = "F" * 43
ADMIN_REQUESTS = (
  ("GET", "/admin/droughts"),
  ("GET", "/admin/payouts"),
  ("GET", "/admin/risk/Fixture"),
  ("POST", "/admin/run-rainfall-monitor"),
)


class AdminAccessTests(unittest.TestCase):
  def setUp(self):
    self.client = self.enterContext(TestClient(app))
    self.monitor = self.enterContext(
      patch.object(rainfall_monitor, "run_monitor", return_value={"alerts_generated": 0})
    )

  def test_missing_or_malformed_server_configuration_fails_closed(self):
    for configured in ("", "too-short"):
      with patch.dict(os.environ, {"AGRISHIELD_ADMIN_TOKEN": configured}):
        for method, url in ADMIN_REQUESTS:
          with self.subTest(method=method, url=url, configured=bool(configured)):
            response = self.client.request(
              method, url, headers={"Authorization": f"Bearer {TOKEN}"}
            )
            self.assertEqual(response.status_code, 503)
    self.monitor.assert_not_called()

  def test_every_admin_route_denies_requests_without_valid_credentials(self):
    attempts = ({}, {"Authorization": "Bearer " + "X" * 43})
    with patch.dict(os.environ, {"AGRISHIELD_ADMIN_TOKEN": TOKEN}):
      for headers in attempts:
        for method, url in ADMIN_REQUESTS:
          with self.subTest(method=method, url=url, supplied=bool(headers)):
            response = self.client.request(method, url, headers=headers)
            self.assertEqual(response.status_code, 401)
            self.assertEqual(response.headers["www-authenticate"], "Bearer")
    self.monitor.assert_not_called()

  def test_authorized_operations_use_only_fixture_data(self):
    with tempfile.TemporaryDirectory() as tmp:
      droughts = Path(tmp) / "droughts.json"
      payouts = Path(tmp) / "payouts.json"
      droughts.write_text(json.dumps([{"district": "Fixture", "year": 2020}]))
      payouts.write_text(json.dumps([{"amount": 0}]))
      with (
        patch.dict(os.environ, {"AGRISHIELD_ADMIN_TOKEN": TOKEN}),
        patch.object(insurance_config, "DROUGHT_ALERTS_LOG_PATH", droughts),
        patch.object(insurance_config, "PAYOUTS_LOG_PATH", payouts),
      ):
        headers = {"Authorization": f"Bearer {TOKEN}"}
        for method, url in ADMIN_REQUESTS:
          with self.subTest(method=method, url=url):
            response = self.client.request(method, url, headers=headers)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertEqual(self.client.get("/admin/droughts", headers=headers).json()["count"], 1)
        self.assertEqual(self.client.get("/admin/payouts", headers=headers).json()["count"], 1)
        self.assertEqual(
          self.client.get("/admin/risk/Fixture", headers=headers).json()["latest"]["year"], 2020
        )
    self.monitor.assert_called_once_with()

  def test_grower_routes_do_not_require_operator_token(self):
    with patch.dict(os.environ, {"AGRISHIELD_ADMIN_TOKEN": ""}):
      self.assertEqual(self.client.get("/health").status_code, 200)
      for endpoint in ("/predict", "/predict/enhanced"):
        with self.subTest(endpoint=endpoint):
          response = self.client.post(
            endpoint, files={"file": ("fixture.png", b"test fixture", "image/png")}
          )
          self.assertEqual(response.status_code, 200)
          self.assertEqual(response.json()["label"], "synthetic result")
    self.monitor.assert_not_called()
