"""Bounded local simulation records; process-local serialization, atomic file replacement.

These files are simulation records, not a payment ledger or a database.
"""
from contextlib import contextmanager
import json
import logging
import math
import os
from pathlib import Path
import stat
from tempfile import NamedTemporaryFile
from threading import RLock
from typing import Any, Dict, List

MAX_SIMULATION_LOG_BYTES = 8 * 1024 * 1024
_guard = RLock()
logger = logging.getLogger("agrishield.simulation_log")


class SimulationLogUnavailable(RuntimeError):
  """The local simulation log is unavailable or cannot be safely updated."""


@contextmanager
def simulation_log_guard():
  """Serialize participants in this process, not other replicas/processes."""
  with _guard:
    yield


def _unique_fields(pairs):
  result = {}
  for key, value in pairs:
    if key in result:
      raise ValueError("Duplicate JSON field")
    result[key] = value
  return result


def _finite_float(value):
  number = float(value)
  if not math.isfinite(number):
    raise ValueError("Non-finite JSON number")
  return number


def _reject_constant(value):
  raise ValueError("Invalid JSON constant")


def _decode_records(raw: bytes) -> List[Dict[str, Any]]:
  records = json.loads(
    raw.decode("utf-8"), object_pairs_hook=_unique_fields,
    parse_float=_finite_float, parse_constant=_reject_constant,
  )
  if not isinstance(records, list) or not all(isinstance(item, dict) for item in records):
    raise SimulationLogUnavailable("Simulation records unavailable.")
  return records


def _read_unlocked(path: Path) -> List[Dict[str, Any]]:
  flags = (os.O_RDONLY | getattr(os, "O_BINARY", 0)
           | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0))
  try:
    if path.is_symlink():
      raise SimulationLogUnavailable("Simulation records unavailable.")
    try:
      descriptor = os.open(path, flags)
    except FileNotFoundError:
      # A genuinely absent log may start empty. Never treat a damaged log as empty.
      return []
    try:
      if not stat.S_ISREG(os.fstat(descriptor).st_mode):
        raise SimulationLogUnavailable("Simulation records unavailable.")
      with os.fdopen(descriptor, "rb") as stream:
        descriptor = None
        raw = stream.read(MAX_SIMULATION_LOG_BYTES + 1)
    finally:
      if descriptor is not None:
        os.close(descriptor)
    if len(raw) > MAX_SIMULATION_LOG_BYTES:
      raise SimulationLogUnavailable("Simulation records unavailable.")
    return _decode_records(raw)
  except (OSError, ValueError, TypeError, RecursionError, OverflowError):
    raise SimulationLogUnavailable("Simulation records unavailable.") from None


def read_json_records(path: Path) -> List[Dict[str, Any]]:
  with simulation_log_guard():
    return _read_unlocked(Path(path))


def _sync_directory(parent: Path) -> None:
  # POSIX directory sync makes a completed rename durable where supported.
  # A Windows filesystem still gets the temporary-file flush/fsync and replace.
  if os.name != "posix" or not hasattr(os, "O_DIRECTORY"):
    return
  descriptor = os.open(parent, os.O_RDONLY | os.O_DIRECTORY)
  try:
    os.fsync(descriptor)
  finally:
    os.close(descriptor)


def append_json_record(path: Path, record: Dict[str, Any]) -> None:
  path = Path(path)
  temporary = None
  replaced = False
  with simulation_log_guard():
    try:
      records = _read_unlocked(path)
      if not isinstance(record, dict):
        raise SimulationLogUnavailable("Simulation records unavailable.")
      records.append(record)
      payload = (json.dumps(records, indent=2, ensure_ascii=False, allow_nan=False)
                 + "\n").encode("utf-8")
      if len(payload) > MAX_SIMULATION_LOG_BYTES:
        raise SimulationLogUnavailable("Simulation records unavailable.")
      # Check the serialized result too (e.g. mixed integer/string dict keys
      # may otherwise serialize to duplicate JSON fields).
      _decode_records(payload)
      path.parent.mkdir(parents=True, exist_ok=True)
      # NamedTemporaryFile uses a restricted file in the same directory so the
      # replace is atomic on supported local filesystems.
      with NamedTemporaryFile("wb", dir=path.parent, prefix=".simulation-", suffix=".tmp",
                              delete=False) as stream:
        temporary = Path(stream.name)
        if hasattr(os, "fchmod"):
          os.fchmod(stream.fileno(), 0o600)
        stream.write(payload)
        stream.flush()
        os.fsync(stream.fileno())
      os.replace(temporary, path)
      replaced = True
      temporary = None
      _sync_directory(path.parent)
    except (OSError, ValueError, TypeError, RecursionError, OverflowError):
      # After a successful replace, directory-sync failure is an uncertain
      # durability outcome. Report it; never encourage an automatic rerun.
      if replaced:
        logger.warning("simulation_log outcome=durability_unconfirmed")
      raise SimulationLogUnavailable("Simulation records unavailable.") from None
    finally:
      if temporary is not None:
        try:
          temporary.unlink(missing_ok=True)
        except OSError:
          logger.warning("simulation_log outcome=temp_cleanup_failed")
