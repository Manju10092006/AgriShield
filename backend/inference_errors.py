class InvalidCropImage(ValueError):
  """Input could not be decoded as a supported, bounded crop image."""


class PredictionUnavailable(RuntimeError):
  """Inference artifacts or output cannot support a valid prediction."""
