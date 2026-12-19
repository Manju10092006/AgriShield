"""Check a trusted AgriShield release pair against the original training indices."""
import argparse
import json
from pathlib import Path
import stat

from backend.artifact_manifest import manifest_path, ordered_names, verified_names


MAX_MAPPING_BYTES = 64 * 1024


def _require_regular_file(path: Path) -> None:
    if not stat.S_ISREG(path.stat().st_mode):
        raise ValueError("Expected a regular file.")


def _read_indices(path: Path) -> list[str]:
    def unique_pairs(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError("Duplicate training class.")
            result[key] = value
        return result

    _require_regular_file(path)
    with path.open("rb") as stream:
        raw = stream.read(MAX_MAPPING_BYTES + 1)
    if len(raw) > MAX_MAPPING_BYTES:
        raise ValueError("Training index export exceeds size limit.")
    data = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_pairs)
    if not isinstance(data, dict):
        raise ValueError("Expected the training class_indices mapping.")
    return ordered_names(data)


def check_release(weights: Path, training_indices: Path) -> dict:
    """Check only files and exact class order; never deserialize the checkpoint."""
    report = {"artifact_check": "blocked", "inference": "not_checked"}
    try:
        expected = _read_indices(training_indices)
    except (OSError, ValueError, RecursionError):
        return {**report, "reason": "training_mapping_unavailable_or_invalid"}

    try:
        _require_regular_file(weights)
        _require_regular_file(manifest_path(weights))
        if weights.stat().st_size == 0:
            raise ValueError("Empty model file.")
        actual = verified_names(weights)
    except (OSError, ValueError, RecursionError):
        return {**report, "reason": "artifact_pair_unavailable_or_invalid"}

    if actual != expected:
        return {**report, "reason": "training_label_order_mismatch"}

    return {**report, "artifact_check": "passed", "class_count": len(actual)}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--weights", type=Path, required=True)
    parser.add_argument("--training-indices", type=Path, required=True)
    args = parser.parse_args()
    report = check_release(args.weights, args.training_indices)
    print(json.dumps(report))
    return 0 if report["artifact_check"] == "passed" else 2


if __name__ == "__main__":
    raise SystemExit(main())
