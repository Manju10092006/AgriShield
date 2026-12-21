import asyncio
from importlib import import_module
from threading import Event
import unittest
from unittest.mock import patch

import httpx

from backend.inference_errors import PredictionUnavailable
from test_admin_access import app
from test_inference_boundary import fixture_png


class PredictionCapacityTests(unittest.TestCase):
  def test_model_readiness_distinguishes_cold_partial_and_warm_workers(self):
    async def exercise():
      module = import_module("backend.app")
      blocked = AssertionError("readiness must not load the model or infer")
      async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        async def check(expected_code, expected_status):
          response = await client.get("/ready/model")
          self.assertEqual(response.status_code, expected_code)
          self.assertEqual(response.json(), {"status": expected_status})
          self.assertEqual(response.headers["Cache-Control"], "no-store")

        with patch.object(module.predict, "_MODEL", None, create=True), patch.object(
          module.predict, "_CLASS_NAMES", None, create=True
        ), patch.object(
          module.predict, "get_model_and_classes", side_effect=blocked, create=True
        ), patch.object(module.predict, "predict_image", side_effect=blocked):
          self.assertEqual((await client.get("/health")).status_code, 200)
          await check(503, "not_loaded")
          module.predict._MODEL = object()
          await check(503, "not_loaded")
          module.predict._CLASS_NAMES = ["fixture"]
          with module._prediction_slot:
            await check(200, "ready")
          module.predict._MODEL = None
          await check(503, "not_loaded")
    asyncio.run(exercise())

  def test_liveness_and_both_crop_routes_share_one_worker(self):
    async def exercise():
      loop = asyncio.get_running_loop()
      entered = asyncio.Event()
      release = Event()
      calls = []
      result = {"predicted_class": "fixture-only", "confidence": 0.75}

      def synthetic_predict(*, image_bytes):
        calls.append(image_bytes)
        if len(calls) == 1:
          loop.call_soon_threadsafe(entered.set)
          release.wait(3)
          raise PredictionUnavailable("synthetic failure")
        return dict(result)

      image = fixture_png()
      files = {"file": ("fixture.png", image, "image/png")}
      module = import_module("backend.app")
      async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        with patch.object(module.predict, "predict_image", side_effect=synthetic_predict):
          first = asyncio.create_task(client.post("/predict", files=files))
          try:
            await asyncio.wait_for(entered.wait(), 2)
            self.assertFalse(first.done())
            health = await asyncio.wait_for(client.get("/health"), 2)
            self.assertEqual(health.status_code, 200)
            for route in ("/predict/enhanced", "/predict"):
              busy = await asyncio.wait_for(client.post(
                route, files=files, headers={"Origin": "http://localhost:8000"}
              ), 2)
              self.assertEqual(busy.status_code, 503)
              self.assertEqual(busy.headers["Retry-After"], "2")
              self.assertEqual(busy.headers["Access-Control-Expose-Headers"], "Retry-After")
              self.assertEqual(busy.headers["Access-Control-Allow-Origin"], "http://localhost:8000")
              self.assertEqual(busy.json(), {"detail": "Crop prediction busy. Please retry."})
            self.assertEqual(calls, [image])
          finally:
            release.set()
            unavailable = await first
          self.assertEqual(unavailable.json(), {"detail": "Crop prediction unavailable."})
          retry = await client.post("/predict/enhanced", files=files)
          self.assertEqual(retry.status_code, 200)
          self.assertEqual(retry.json()["confidence_percent"], 75.0)
          self.assertEqual(calls, [image, image])
    asyncio.run(exercise())

  def test_cancelled_request_does_not_release_running_worker(self):
    async def exercise():
      loop = asyncio.get_running_loop()
      entered = asyncio.Event()
      release = Event()
      calls = []

      def synthetic_predict(*, image_bytes):
        calls.append(image_bytes)
        if len(calls) == 1:
          loop.call_soon_threadsafe(entered.set)
          release.wait(3)
        return {"predicted_class": "fixture-only", "confidence": 0.75}

      files = {"file": ("fixture.png", fixture_png(), "image/png")}
      module = import_module("backend.app")
      async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        with patch.object(module.predict, "predict_image", side_effect=synthetic_predict):
          first = asyncio.create_task(client.post("/predict/enhanced", files=files))
          try:
            await asyncio.wait_for(entered.wait(), 2)
            first.cancel()
            with self.assertRaises(asyncio.CancelledError):
              await first
            still_busy = await client.post("/predict", files=files)
            self.assertEqual(still_busy.status_code, 503)
            self.assertEqual(still_busy.headers["Retry-After"], "2")
            self.assertEqual(len(calls), 1)
          finally:
            release.set()
          # Wait for the worker to leave the critical section before retrying.
          async with asyncio.timeout(2):
            while module._prediction_slot.locked():
              await asyncio.sleep(0.01)
          retry = await client.post("/predict", files=files)
          self.assertEqual(retry.status_code, 200)
          self.assertEqual(retry.json()["predicted_class"], "fixture-only")
          self.assertEqual(len(calls), 2)
    asyncio.run(exercise())
