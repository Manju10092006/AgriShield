import logging

from .config import LOGS_DIR, TRAINING_LOG_PATH
# Keep the original import path for existing simulation callers.
from .simulation_log import append_json_record


def setup_logging(name: str = "agrishield") -> logging.Logger:
  """
  Configure and return a named logger.
  """
  LOGS_DIR.mkdir(parents=True, exist_ok=True)

  logger = logging.getLogger(name)
  logger.setLevel(logging.INFO)

  if not logger.handlers:
    formatter = logging.Formatter(
      "%(asctime)s - %(name)s - %(levelname)s - %(message)s"
    )

    file_handler = logging.FileHandler(TRAINING_LOG_PATH, encoding="utf-8")
    file_handler.setLevel(logging.INFO)
    file_handler.setFormatter(formatter)

    stream_handler = logging.StreamHandler()
    stream_handler.setLevel(logging.INFO)
    stream_handler.setFormatter(formatter)

    logger.addHandler(file_handler)
    logger.addHandler(stream_handler)

  return logger


