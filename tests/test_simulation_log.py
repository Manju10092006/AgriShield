"""Synthetic temporary-file tests for local simulation record integrity."""
from concurrent.futures import ThreadPoolExecutor
from importlib import import_module
import json
import os
from pathlib import Path
import stat
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from backend import simulation_log as logs
from backend.utils import append_json_record
from test_admin_access import app, TOKEN


class SimulationLogTests(unittest.TestCase):
  def setUp(self):
    self.tmp = self.enterContext(TemporaryDirectory())
    self.root = Path(self.tmp)
    self.path = self.root / "fixture.json"

  def assert_no_temp(self):
    self.assertEqual(list(self.root.glob(".simulation-*.tmp")), [])

  def test_missing_file_empty_then_first_atomic_append(self):
    self.assertEqual(logs.read_json_records(self.path), [])
    self.assertFalse(self.path.exists())
    append_json_record(self.path, {"fixture": "first"})
    self.assertEqual(logs.read_json_records(self.path), [{"fixture": "first"}])
    if os.name == "posix":
      self.assertEqual(stat.S_IMODE(self.path.stat().st_mode), 0o600)
    self.assert_no_temp()

  def test_malformed_or_invalid_content_never_replaced(self):
    for damaged in (
      b"", b"{broken", b"{}", b"[1]", b"[[]]", b'[{"fixture": 1, "fixture": 2}]',
      b'[{"fixture": NaN}]', b'[{"fixture": 1e999}]', b'["\xff"]',
    ):
      with self.subTest(damaged=damaged):
        self.path.write_bytes(damaged)
        with self.assertRaises(logs.SimulationLogUnavailable):
          logs.read_json_records(self.path)
        with self.assertRaises(logs.SimulationLogUnavailable):
          append_json_record(self.path, {"fixture": "do not replace"})
        self.assertEqual(self.path.read_bytes(), damaged)
        self.assert_no_temp()

  def test_bounded_read_and_output_reject_without_overwriting(self):
    original = b'[{"fixture":"original"}]'
    self.path.write_bytes(original)
    with patch.object(logs, "MAX_SIMULATION_LOG_BYTES", len(original)-1):
      with self.assertRaises(logs.SimulationLogUnavailable):
        logs.read_json_records(self.path)
      with self.assertRaises(logs.SimulationLogUnavailable):
        append_json_record(self.path, {"fixture": 1})
    self.assertEqual(self.path.read_bytes(), original)
    with patch.object(logs, "MAX_SIMULATION_LOG_BYTES", len(original)+20):
      with self.assertRaises(logs.SimulationLogUnavailable):
        append_json_record(self.path, {"fixture": "x"*40})
    self.assertEqual(self.path.read_bytes(), original)
    # JSON serialization must not introduce duplicate fields or non-finite values.
    for invalid in ({1: "one", "1": "duplicate"}, {"fixture": float("nan")}, []):
      with self.subTest(invalid=invalid), self.assertRaises(logs.SimulationLogUnavailable):
        append_json_record(self.path, invalid)
      self.assertEqual(self.path.read_bytes(), original)
    self.assert_no_temp()

  def test_nonregular_path_and_symlink_fail_closed(self):
    self.path.mkdir()
    with self.assertRaises(logs.SimulationLogUnavailable):
      logs.read_json_records(self.path)
    with self.assertRaises(logs.SimulationLogUnavailable):
      append_json_record(self.path, {"fixture": 1})
    self.path.rmdir()
    if hasattr(os, "mkfifo"):
      os.mkfifo(self.path)
      with self.assertRaises(logs.SimulationLogUnavailable):
        logs.read_json_records(self.path)
      self.path.unlink()
    target = self.root / "other.json"
    target.write_bytes(b'[]')
    try:
      self.path.symlink_to(target)
    except (OSError, NotImplementedError):
      return
    with self.assertRaises(logs.SimulationLogUnavailable):
      logs.read_json_records(self.path)
    with self.assertRaises(logs.SimulationLogUnavailable):
      append_json_record(self.path, {"fixture": 1})
    self.assertEqual(target.read_bytes(), b'[]')
    self.assertTrue(self.path.is_symlink())
    self.assert_no_temp()

  def test_precommit_interruption_preserves_exact_original_and_cleans_temp(self):
    original = b'[{"fixture": 1}]'
    self.path.write_bytes(original)
    for operation in ("fsync", "replace"):
      with self.subTest(operation=operation), patch.object(logs.os, operation, side_effect=OSError("synthetic interruption")):
        with self.assertRaises(logs.SimulationLogUnavailable):
          append_json_record(self.path, {"fixture": 2})
      self.assertEqual(self.path.read_bytes(), original)
      self.assert_no_temp()

  def test_postreplace_sync_failure_is_uncertain_not_rollback_or_retry(self):
    self.path.write_bytes(b'[{"fixture": 1}]')
    with patch.object(logs, "_sync_directory", side_effect=OSError("synthetic sync unavailable")), self.assertLogs(logs.logger, level="WARNING") as captured:
      with self.assertRaises(logs.SimulationLogUnavailable):
        append_json_record(self.path, {"fixture": 2})
    self.assertEqual(captured.records[0].getMessage(), "simulation_log outcome=durability_unconfirmed")
    # Replace has already happened; a retry could duplicate this record.
    self.assertEqual(logs.read_json_records(self.path), [{"fixture": 1}, {"fixture": 2}])
    self.assert_no_temp()

  def test_parallel_inprocess_appends_preserve_all_records(self):
    def write(number):
      append_json_record(self.path, {"fixture": number})
    with ThreadPoolExecutor(max_workers=8) as workers:
      list(workers.map(write, range(48)))
    records = logs.read_json_records(self.path)
    self.assertEqual(len(records), 48)
    self.assertEqual(sorted(record["fixture"] for record in records), list(range(48)))
    self.assert_no_temp()

  def test_direct_evaluation_preflight_blocks_both_logs_before_simulation(self):
    monitor = import_module("backend.insurance.rainfall_monitor")
    droughts = self.root / "droughts.json"
    payouts = self.root / "payouts.json"
    droughts.write_bytes(b'[]')
    payouts.write_bytes(b'broken')
    with (
      patch.object(monitor, "DROUGHT_ALERTS_LOG_PATH", droughts),
      patch.object(monitor, "PAYOUTS_LOG_PATH", payouts),
      patch.object(monitor, "_evaluate_and_trigger", side_effect=AssertionError("no evaluation")) as body,
    ):
      with self.assertRaises(logs.SimulationLogUnavailable):
        monitor.evaluate_and_trigger([])
      body.assert_not_called()
    self.assertEqual(droughts.read_bytes(), b'[]')
    self.assertEqual(payouts.read_bytes(), b'broken')

  def test_operator_unavailable_and_monitor_preflight_no_data_or_payout(self):
    module = import_module("backend.app")
    monitor = module.rainfall_monitor
    droughts = self.root / "droughts.json"
    payouts = self.root / "payouts.json"
    valid_droughts = b'[{"district":"Fixture","year":2020}]'
    valid_payouts = b'[{"amount":0}]'
    damaged = b'{"broken"'
    headers = {"Authorization": "Bearer " + TOKEN}
    unavailable = {"detail": "Simulation records unavailable. Operator review required."}
    with (
      TestClient(app) as client,
      patch.dict(os.environ, {"AGRISHIELD_ADMIN_TOKEN": TOKEN}),
      patch.object(module.insurance_config, "DROUGHT_ALERTS_LOG_PATH", droughts),
      patch.object(module.insurance_config, "PAYOUTS_LOG_PATH", payouts),
      patch.object(monitor, "DROUGHT_ALERTS_LOG_PATH", droughts),
      patch.object(monitor, "PAYOUTS_LOG_PATH", payouts),
      patch.object(monitor, "load_rainfall_data", side_effect=AssertionError("unavailable logs must block before data read")) as load,
      patch.object(monitor, "evaluate_and_trigger", side_effect=AssertionError("no simulation evaluation")) as evaluate,
      patch.object(monitor, "record_payout", side_effect=AssertionError("no simulation payout")) as payout,
    ):
      for bad_path, get_paths in (
          (droughts, ("/admin/droughts", "/admin/risk/Fixture")),
          (payouts, ("/admin/payouts",))):
        droughts.write_bytes(valid_droughts)
        payouts.write_bytes(valid_payouts)
        bad_path.write_bytes(damaged)
        for url in get_paths:
          response = client.get(url, headers=headers)
          self.assertEqual(response.status_code, 503)
          self.assertEqual(response.json(), unavailable)
          self.assertEqual(response.headers["Cache-Control"], "no-store")
        response = client.post("/admin/run-rainfall-monitor", headers=headers)
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json(), unavailable)
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        self.assertEqual(bad_path.read_bytes(), damaged)
        other = payouts if bad_path == droughts else droughts
        self.assertEqual(other.read_bytes(), valid_payouts if other == payouts else valid_droughts)
      # Invalid district/year shape is not a 500 or a misleading empty risk result.
      droughts.write_bytes(b'[{"district":17,"year":"wrong"}]')
      response = client.get("/admin/risk/Fixture", headers=headers)
      self.assertEqual(response.status_code, 503)
      self.assertEqual(response.json(), unavailable)
      load.assert_not_called()
      evaluate.assert_not_called()
      payout.assert_not_called()
      with patch.dict(os.environ, {"AGRISHIELD_ADMIN_TOKEN": ""}):
        self.assertEqual(client.get("/admin/droughts").status_code, 503)
    self.assert_no_temp()


if __name__ == "__main__":
  unittest.main()
