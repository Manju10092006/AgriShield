#!/usr/bin/env python3
"""Summarize a bounded, already-labeled synthetic classification fixture."""
import argparse
import json
import math
from pathlib import Path


def unique_object(pairs):
    """Reject ambiguous JSON instead of silently accepting the last value."""
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError("duplicate JSON object field")
        obj[key] = value
    return obj


def summarize(data):
    if not isinstance(data, dict) or set(data) != {"labels", "rows"}:
        raise ValueError("expected labels and rows")
    labels, rows = data["labels"], data["rows"]
    if (not isinstance(labels, list) or not 2 <= len(labels) <= 50
            or any(not isinstance(x, str) or not x.strip() or len(x) > 80 for x in labels)
            or len(set(labels)) != len(labels)):
        raise ValueError("invalid class list")
    if not isinstance(rows, list) or not 1 <= len(rows) <= 10_000:
        raise ValueError("invalid fixture size")
    index = {label: i for i, label in enumerate(labels)}
    matrix = [[0] * len(labels) for _ in labels]
    unresolved = [0] * len(labels)
    for row in rows:
        if not isinstance(row, dict) or set(row) != {"actual", "probabilities"}:
            raise ValueError("invalid fixture row")
        actual, p = row["actual"], row["probabilities"]
        if not isinstance(actual, str) or actual not in index:
            raise ValueError("unknown expected class")
        if (not isinstance(p, list) or len(p) != len(labels)
                or any(type(x) not in (int, float) or not 0 <= x <= 1 for x in p)
                or not math.isclose(sum(p), 1, abs_tol=1e-6, rel_tol=0)):
            raise ValueError("invalid probability vector")
        best = max(p)
        if p.count(best) != 1:
            unresolved[index[actual]] += 1
            continue
        matrix[index[actual]][p.index(best)] += 1
    classes = []
    for i, label in enumerate(labels):
        tp = matrix[i][i]
        predicted = sum(row[i] for row in matrix)
        support = sum(matrix[i]) + unresolved[i]
        classes.append({"label": label, "support": support, "ties": unresolved[i],
                        "precision": tp / predicted if predicted else None,
                        "recall": tp / support if support else None})
    covered = len(rows) - sum(unresolved)
    correct = sum(matrix[i][i] for i in range(len(labels)))
    recalls = [x["recall"] for x in classes]
    return {"evidence": "synthetic fixture only", "examples": len(rows),
            "labels": labels, "confusion_counts": matrix, "per_class": classes,
            "coverage": covered / len(rows),
            "accuracy_all_examples": correct / len(rows),
            "macro_recall": sum(recalls) / len(labels) if None not in recalls else None}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixture", type=Path)
    args = parser.parse_args()
    try:
        with args.fixture.open("rb") as file:
            raw = file.read(2_000_001)
        if len(raw) > 2_000_000:
            raise ValueError("fixture exceeds 2 MB")
        result = summarize(json.loads(raw, object_pairs_hook=unique_object))
    except (OSError, ValueError, RecursionError) as error:
        parser.exit(2, f"Invalid fixture: {error}\n")
    print(json.dumps(result, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
