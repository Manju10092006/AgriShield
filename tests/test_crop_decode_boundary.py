"""Synthetic compressed metadata, animated image and still photo route regression."""
import io
import struct
import zlib
from importlib import import_module
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import numpy as np
from PIL import Image, PngImagePlugin
from fastapi.testclient import TestClient

from backend.inference_errors import InvalidCropImage
from test_admin_access import app
from test_inference_boundary import prediction


def still_image(fmt="PNG", benign_metadata=False):
  output = io.BytesIO()
  options = {}
  if benign_metadata:
    info = PngImagePlugin.PngInfo()
    info.add_text("fixture", "small synthetic text", zip=True)
    options["pnginfo"] = info
  Image.new("RGB", (12, 8), (255, 127, 0)).save(output, fmt, **options)
  return output.getvalue()


def oversized_png_metadata():
  # Tiny generated pixels, with a bounded synthetic compressed text chunk that
  # exceeds Pillow's own PNG metadata decompression limit; no actual photo.
  output = io.BytesIO()
  info = PngImagePlugin.PngInfo()
  info.add_text("fixture", "x" * (PngImagePlugin.MAX_TEXT_CHUNK + 1), zip=True)
  Image.new("RGB", (4, 4)).save(output, "PNG", pnginfo=info)
  return output.getvalue()


def oversized_pixel_header():
  # Keep the generated image tiny on disk; only its declared PNG IHDR
  # dimensions exceed the existing 20-megapixel decode boundary.
  payload = bytearray(still_image())
  self_header = payload[12:16]
  assert self_header == b"IHDR"
  payload[16:24] = struct.pack(">II", 20001, 1000)
  payload[29:33] = struct.pack(">I", zlib.crc32(payload[12:29]) & 0xffffffff)
  return bytes(payload)


def animated_png():
  output = io.BytesIO()
  Image.new("RGB", (4, 4), (255, 0, 0)).save(
    output, "PNG", save_all=True,
    append_images=[Image.new("RGB", (4, 4), (0, 255, 0))],
    duration=100, loop=0,
  )
  return output.getvalue()


class CropDecodeBoundaryTests(unittest.TestCase):
  def test_fixtures_reproduce_actual_pillow_metadata_and_animation(self):
    payload = oversized_png_metadata()
    self.assertLess(len(payload), 10 * 1024 * 1024)
    # This is a real Pillow ValueError, not a mocked exception.
    with self.assertRaises(ValueError):
      with Image.open(io.BytesIO(payload), formats=("JPEG", "PNG")) as image:
        image.load()
    with Image.open(io.BytesIO(animated_png()), formats=("JPEG", "PNG")) as image:
      self.assertEqual(image.format, "PNG")
      self.assertGreater(image.n_frames, 1)

  def test_invalid_decoder_inputs_reject_before_model_access(self):
    fixtures = (
      oversized_png_metadata(),
      animated_png(),
      oversized_pixel_header(),
      still_image("GIF"),
      still_image()[:25],
    )
    with patch.object(prediction, "get_model_and_classes") as model:
      for payload in fixtures:
        with self.subTest(size=len(payload)):
          with self.assertRaises(InvalidCropImage):
            prediction.predict_image(image_bytes=payload)
      model.assert_not_called()

  def test_both_routes_generic_400_no_inference_then_valid_still_retry(self):
    module = import_module("backend.app")
    model = SimpleNamespace(predict=Mock(return_value=[[0.25, 0.75]]))
    invalid = (
      ("metadata.png", oversized_png_metadata(), "image/png"),
      ("animated.png", animated_png(), "image/png"),
      ("oversized.png", oversized_pixel_header(), "image/png"),
      ("unsupported.gif", still_image("GIF"), "image/gif"),
      ("truncated.png", still_image()[:25], "image/png"),
    )
    valid = (
      ("still.png", still_image(benign_metadata=True), "image/png"),
      ("still.jpg", still_image("JPEG"), "image/jpeg"),
    )
    with TestClient(app) as client, patch.object(module, "predict", prediction):
      for route in ("/predict", "/predict/enhanced"):
        for name, payload, mime in invalid:
          with self.subTest(route=route, name=name), patch.object(
              prediction, "get_model_and_classes") as load_model:
            response = client.post(route, files={"file": (name, payload, mime)})
            self.assertEqual(response.status_code, 400)
            self.assertEqual(response.json(), {"detail": "Provide a readable JPG or PNG image."})
            load_model.assert_not_called()
            self.assertFalse(module._prediction_slot.locked())
        with patch.object(prediction, "get_model_and_classes", return_value=(model, ["fixture-a", "fixture-b"])):
          for name, payload, mime in valid:
            with self.subTest(route=route, name=name):
              response = client.post(route, files={"file": (name, payload, mime)})
              self.assertEqual(response.status_code, 200, response.text)
              result = response.json()
              self.assertEqual(result["predicted_class"], "fixture-b")
              self.assertEqual(result["confidence"], 0.75)
              self.assertEqual(result["top_3_predictions"], [
                {"class": "fixture-b", "confidence": 0.75},
                {"class": "fixture-a", "confidence": 0.25},
              ])
              if route.endswith("/enhanced"):
                self.assertEqual(result["confidence_percent"], 75.0)
                self.assertTrue(result["use_ml"])
                self.assertFalse(result["requires_vision_fallback"])
              self.assertFalse(module._prediction_slot.locked())
    self.assertEqual(model.predict.call_count, 4)
    for call in model.predict.call_args_list:
      pixels = call.args[0]
      self.assertEqual(pixels.shape, (1, 224, 224, 3))
      self.assertTrue(np.isfinite(pixels).all())


if __name__ == "__main__":
  unittest.main()
