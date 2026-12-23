"""Read and write the trusted model release's ordered label manifest."""
import hashlib
import json
from pathlib import Path
import re
from tempfile import NamedTemporaryFile


def manifest_path(model_path: Path) -> Path:
  return model_path.with_suffix(".manifest.json")


def model_digest(model_path: Path) -> str:
  digest = hashlib.sha256()
  with model_path.open("rb") as stream:
    for block in iter(lambda: stream.read(1024 * 1024), b""):
      digest.update(block)
  return digest.hexdigest()


def _validate_names(names: list) -> list[str]:
  if not isinstance(names, list) or not names or not all(
    isinstance(name, str) and name.strip() and name == name.strip() for name in names
  ) or len(set(names)) != len(names):
    raise ValueError("Invalid or duplicate class names.")
  return names


def ordered_names(class_indices: dict[str, int]) -> list[str]:
  values = list(class_indices.values())
  if any(type(i) is not int for i in values) or sorted(values) != list(range(len(values))):
    raise ValueError("Class indices must be unique and contiguous from zero.")
  return _validate_names(sorted(class_indices, key=class_indices.__getitem__))


def training_indices_path(model_path: Path) -> Path:
  return model_path.with_suffix(".training-class-indices.json")


def _write_json(target: Path, payload: dict) -> None:
  temporary = None
  try:
    with NamedTemporaryFile("w", encoding="utf-8", dir=target.parent, delete=False) as stream:
      temporary = Path(stream.name)
      json.dump(payload, stream, ensure_ascii=False, indent=2)
      stream.write("\n")
    temporary.replace(target)
  finally:
    if temporary is not None:
      temporary.unlink(missing_ok=True)


def write_manifest(model_path: Path, class_indices: dict[str, int]) -> None:
  names = ordered_names(class_indices)
  payload = {"version": 1, "weights_sha256": model_digest(model_path), "class_names": names}
  _write_json(manifest_path(model_path), payload)


def write_training_release(model_path: Path, class_indices: dict[str, int]) -> None:
  """Export the original generator mapping before recording the serving manifest."""
  names = ordered_names(class_indices)
  payload = {"version": 1, "weights_sha256": model_digest(model_path), "class_names": names}
  # Validate both serialized files before writing; the preflight bounds both.
  for record in (class_indices, payload):
    if len((json.dumps(record, ensure_ascii=False, indent=2) + "\n").encode("utf-8")) > 64 * 1024:
      raise ValueError("Training release metadata exceeds configured size limit.")
  # Retain the actual training generator's mapping, not reconstructed labels.
  # Only individually atomic writes; publish the immutable pair after preflight.
  _write_json(training_indices_path(model_path), class_indices)
  _write_json(manifest_path(model_path), payload)


def _unique_keys(pairs):
  result = {}
  for key, value in pairs:
    if key in result:
      raise ValueError("Duplicate manifest field.")
    result[key] = value
  return result


def verified_names(model_path: Path) -> list[str]:
  with manifest_path(model_path).open(encoding="utf-8") as stream:
    raw = stream.read(64 * 1024 + 1)
  if len(raw) > 64 * 1024:
    raise ValueError("Manifest exceeds the configured size limit.")
  manifest = json.loads(raw, object_pairs_hook=_unique_keys)
  if not isinstance(manifest, dict) or set(manifest) != {"version", "weights_sha256", "class_names"}:
    raise ValueError("Invalid artifact manifest fields.")
  if type(manifest["version"]) is not int or manifest["version"] != 1:
    raise ValueError("Unsupported manifest version.")
  names = _validate_names(manifest["class_names"])
  digest = manifest["weights_sha256"]
  if not isinstance(digest, str) or re.fullmatch(r"[0-9a-f]{64}", digest) is None:
    raise ValueError("Invalid artifact digest.")
  if model_digest(model_path) != digest:
    raise ValueError("Model bytes do not match the artifact manifest.")
  return names
