import io
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np
import tensorflow as tf
from PIL import Image, UnidentifiedImageError

from .config import IMAGE_SIZE, MODEL_PATH, PLANTVILLAGE_DIR, ensure_directories
from .inference_errors import InvalidCropImage, PredictionUnavailable
from .utils import setup_logging


logger = setup_logging("agrishield.predict")
ensure_directories()

_MODEL: Optional[tf.keras.Model] = None
_CLASS_NAMES: Optional[List[str]] = None


def _load_class_names() -> List[str]:
  """
  Load class names from the dataset directory, following the same
  alphabetical convention used by Keras' DirectoryIterator.
  """
  if not PLANTVILLAGE_DIR.exists():
    raise FileNotFoundError(f"Dataset directory not found: {PLANTVILLAGE_DIR}")

  class_dirs = [p.name for p in PLANTVILLAGE_DIR.iterdir() if p.is_dir()]
  if not class_dirs:
    raise RuntimeError(f"No class directories found under {PLANTVILLAGE_DIR}")
  class_names = sorted(class_dirs)
  logger.info("Loaded %d classes for prediction.", len(class_names))
  return class_names


def _load_model() -> tf.keras.Model:
  if not MODEL_PATH.exists():
    raise FileNotFoundError(f"Trained model not found at {MODEL_PATH}. Train the model first.")
  logger.info("Loading model from %s", MODEL_PATH)
  model = tf.keras.models.load_model(MODEL_PATH)
  return model


def get_model_and_classes() -> tuple[tf.keras.Model, List[str]]:
  global _MODEL, _CLASS_NAMES
  if _MODEL is None or _CLASS_NAMES is None:
    try:
      class_names = _load_class_names()
      model = _load_model()
      if tuple(model.input_shape) != (None, IMAGE_SIZE[1], IMAGE_SIZE[0], 3):
        raise PredictionUnavailable("Artifact input shape does not match preprocessing.")
      if tuple(model.output_shape) != (None, len(class_names)):
        raise PredictionUnavailable("Artifact output shape does not match class mapping.")
    except PredictionUnavailable:
      raise
    except Exception as exc:
      raise PredictionUnavailable("Model or class mapping could not be loaded.") from exc
    _CLASS_NAMES = class_names
    _MODEL = model
  return _MODEL, _CLASS_NAMES


def _preprocess_image(img: Image.Image) -> np.ndarray:
  img = img.convert("RGB")
  img = img.resize(IMAGE_SIZE)
  arr = np.asarray(img).astype("float32") / 255.0
  arr = np.expand_dims(arr, axis=0)
  return arr


def predict_image(image_path: Optional[Path] = None, image_bytes: Optional[bytes] = None) -> Dict[str, Any]:
  """
  Run prediction on a single image provided as a file path or bytes.
  """
  if (image_path is None) == (image_bytes is None):
    raise InvalidCropImage("Provide exactly one crop image.")
  try:
    source = io.BytesIO(image_bytes) if image_bytes is not None else image_path
    with Image.open(source) as img:
      if img.format not in {"JPEG", "PNG"} or img.width * img.height > 20_000_000:
        raise InvalidCropImage("Expected a JPG or PNG image of at most 20 megapixels.")
      arr = _preprocess_image(img)
  except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
    raise InvalidCropImage("Could not decode the crop image.") from exc

  model, class_names = get_model_and_classes()
  try:
    predictions = np.asarray(model.predict(arr), dtype=float)
  except Exception as exc:
    raise PredictionUnavailable("Model inference could not be completed.") from exc

  if predictions.shape != (1, len(class_names)):
    raise PredictionUnavailable("Model output does not match the class mapping.")
  probs = predictions[0]
  if (
    not np.isfinite(probs).all() or (probs < 0).any() or (probs > 1).any()
    or not np.isclose(probs.sum(), 1.0, atol=1e-4)
  ):
    raise PredictionUnavailable("Model did not supply valid class probabilities.")

  top_indices = probs.argsort()[-3:][::-1]

  top_3 = [
    {"class": class_names[i], "confidence": float(round(probs[i], 4))}
    for i in top_indices
  ]

  best_idx = int(top_indices[0])
  result: Dict[str, Any] = {
    "predicted_class": class_names[best_idx],
    "confidence": float(round(probs[best_idx], 4)),
    "top_3_predictions": top_3,
  }
  return result
