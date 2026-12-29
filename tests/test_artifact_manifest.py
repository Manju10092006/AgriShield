from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from backend.artifact_manifest import manifest_path, ordered_names, write_manifest
from backend.inference_errors import PredictionUnavailable
from test_inference_boundary import fixture_png, prediction


class ArtifactManifestTests(unittest.TestCase):
  def test_training_indices_not_insertion_or_alphabetic_order(self):
    self.assertEqual(ordered_names({"alpha": 1, "zebra": 0}), ["zebra", "alpha"])
    for mapping in ({"a": 1}, {"a": True}, {"a": 0, "b": 0}):
      with self.assertRaises(ValueError):
        ordered_names(mapping)

  def test_prediction_requires_matching_manifest_before_loading(self):
    with TemporaryDirectory() as directory:
      weights = Path(directory) / "model.h5"
      weights.write_bytes(b"synthetic checkpoint bytes")
      model = SimpleNamespace(input_shape=(None, 224, 224, 3),
                              output_shape=(None, 2),
                              predict=Mock(return_value=[[0.8, 0.2]]))
      with (
        patch.object(prediction, "MODEL_PATH", weights),
        patch.object(prediction, "_MODEL", None),
        patch.object(prediction, "_CLASS_NAMES", None),
        patch.object(prediction, "_load_model", return_value=model) as load,
      ):
        with self.assertRaises(PredictionUnavailable):
          prediction.predict_image(image_bytes=fixture_png())
        write_manifest(weights, {"alpha": 1, "zebra": 0})
        manifest = manifest_path(weights)
        valid = manifest.read_text(encoding="utf-8")
        manifest.write_text(valid.replace('"alpha"', '"zebra"'), encoding="utf-8")
        with self.assertRaises(PredictionUnavailable):
          prediction.predict_image(image_bytes=fixture_png())
        manifest.write_text(valid, encoding="utf-8")
        weights.write_bytes(b"another synthetic checkpoint")
        with self.assertRaises(PredictionUnavailable):
          prediction.predict_image(image_bytes=fixture_png())
        load.assert_not_called()
        weights.write_bytes(b"synthetic checkpoint bytes")
        result = prediction.predict_image(image_bytes=fixture_png())
        self.assertEqual(result["predicted_class"], "zebra")
        load.assert_called_once_with()
