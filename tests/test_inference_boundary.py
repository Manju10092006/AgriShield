import importlib.util
import io
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import numpy as np
from PIL import Image

from backend.inference_errors import InvalidCropImage, PredictionUnavailable

# Execute the real preprocessing/validation module, without loading TensorFlow.
spec = importlib.util.spec_from_file_location(
  "backend._predict_test_impl", Path(__file__).parents[1] / "backend/predict.py"
)
prediction = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {"tensorflow": SimpleNamespace(keras=SimpleNamespace(Model=object))}):
  spec.loader.exec_module(prediction)


def fixture_png():
  out = io.BytesIO()
  Image.new("RGB", (12, 8), (255, 127, 0)).save(out, "PNG")
  return out.getvalue()


class InferenceBoundaryTests(unittest.TestCase):
  def test_bad_image_never_opens_model(self):
    with patch.object(prediction, "get_model_and_classes") as load:
      with self.assertRaises(InvalidCropImage):
        prediction.predict_image(image_bytes=b"not an image")
    load.assert_not_called()

  def test_missing_artifacts_and_incompatible_shapes_are_unavailable(self):
    with (
      patch.object(prediction, "_MODEL", None),
      patch.object(prediction, "_CLASS_NAMES", None),
      patch.object(prediction, "_load_class_names", side_effect=FileNotFoundError("test path")),
    ):
      with self.assertRaises(PredictionUnavailable):
        prediction.get_model_and_classes()
    with (
      patch.object(prediction, "_MODEL", None),
      patch.object(prediction, "_CLASS_NAMES", None),
      patch.object(prediction, "_load_class_names", return_value=["fixture-a", "fixture-b"]),
      patch.object(prediction, "_load_model", return_value=SimpleNamespace(
        input_shape=(None, 224, 224, 3), output_shape=(None, 3)
      )),
    ):
      with self.assertRaises(PredictionUnavailable):
        prediction.get_model_and_classes()
      self.assertIsNone(prediction._MODEL)

  def test_rejects_non_probabilities_and_label_size_mismatch(self):
    for scores in ([[0.2]], [[np.nan, 0.9]], [[0.7, 0.7]], [[-0.2, 1.2]]):
      with self.subTest(scores=scores):
        model = SimpleNamespace(predict=Mock(return_value=scores))
        with patch.object(prediction, "get_model_and_classes", return_value=(model, ["a", "b"])):
          with self.assertRaises(PredictionUnavailable):
            prediction.predict_image(image_bytes=fixture_png())

  def test_synthetic_image_preprocessing_and_label_result(self):
    model = SimpleNamespace(predict=Mock(return_value=[[0.25, 0.75]]))
    with patch.object(prediction, "get_model_and_classes", return_value=(model, ["a", "b"])):
      result = prediction.predict_image(image_bytes=fixture_png())
    normalized = model.predict.call_args.args[0]
    self.assertEqual(normalized.shape, (1, 224, 224, 3))
    np.testing.assert_allclose(normalized[0, 0, 0], [1.0, 127 / 255, 0])
    self.assertEqual(result["predicted_class"], "b")
    self.assertEqual(result["confidence"], 0.75)

  def test_both_api_paths_return_non_leaking_client_errors(self):
    from fastapi.testclient import TestClient
    from importlib import import_module
    import test_admin_access  # Loads API with no TensorFlow or real data.
    module = import_module("backend.app")
    with TestClient(test_admin_access.app) as client, patch.object(module, "predict", prediction):
      for route in ("/predict", "/predict/enhanced"):
        invalid = client.post(route, files={"file": ("bad.png", b"bad", "image/png")})
        self.assertEqual(invalid.status_code, 400)
        surface = "enhanced" if route.endswith("/enhanced") else "standard"
        sensitive = "/private/example-model.h5"
        for error, code, detail, outcome in (
          (PredictionUnavailable(sensitive), 503, "Crop prediction unavailable.", "unavailable"),
          (RuntimeError(sensitive), 500, "Prediction failed.", "internal_error"),
        ):
          with self.subTest(route=route, outcome=outcome):
            with (
              patch.object(prediction, "predict_image", side_effect=error),
              self.assertLogs(module.logger, level="WARNING") as captured,
            ):
              response = client.post(route, files={"file": ("fixture.png", fixture_png(), "image/png")})
            self.assertEqual(response.status_code, code)
            self.assertEqual(response.json(), {"detail": detail})
            self.assertEqual(len(captured.records), 1)
            record = captured.records[0]
            self.assertEqual(record.getMessage(), f"crop_prediction outcome={outcome} route={surface}")
            self.assertIsNone(record.exc_info)
            self.assertNotIn(sensitive, response.text)

  def test_threshold_decisions_use_unrounded_valid_probabilities(self):
    from fastapi.testclient import TestClient
    from importlib import import_module
    import test_admin_access
    module = import_module("backend.app")
    names = ["fixture-a", "fixture-b", "fixture-c"]
    with TestClient(test_admin_access.app) as client, patch.object(module, "predict", prediction):
      for scores, expected_ml in (([0.39996, 0.35, 0.25004], False),
                                  ([0.4, 0.35, 0.25], True),
                                  ([0.40004, 0.35, 0.24996], True)):
        model = SimpleNamespace(predict=Mock(return_value=[scores]))
        with patch.object(prediction, "get_model_and_classes", return_value=(model, names)):
          for route in ("/predict", "/predict/enhanced"):
            with self.subTest(route=route, score=scores[0]):
              response = client.post(route, files={"file": ("fixture.png", fixture_png(), "image/png")})
              self.assertEqual(response.status_code, 200)
              result = response.json()
              self.assertEqual(result["confidence"], scores[0])
              self.assertEqual([p["confidence"] for p in result["top_3_predictions"]], scores)
              if route.endswith("/enhanced"):
                self.assertEqual(result["use_ml"], expected_ml)
                self.assertEqual(result["requires_vision_fallback"], not expected_ml)

  def test_upload_limit_rejects_both_routes_before_inference(self):
    from fastapi.testclient import TestClient
    from importlib import import_module
    import test_admin_access
    module = import_module("backend.app")
    payload = fixture_png()
    with (
      TestClient(test_admin_access.app) as client,
      patch.object(module, "MAX_CROP_UPLOAD_BYTES", len(payload)),
      patch.object(module.predict, "predict_image", return_value={"confidence": 0.8}) as infer,
    ):
      for route in ("/predict", "/predict/enhanced"):
        with self.subTest(route=route):
          self.assertEqual(client.post(route, files={"file": ("fixture.png", payload, "image/png")}).status_code, 200)
          self.assertEqual(client.post(route, files={"file": ("fixture.png", payload + b"x", "image/png")}).status_code, 413)
      self.assertEqual(infer.call_count, 2)
