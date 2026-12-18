import json
from pathlib import Path
import subprocess
import sys
import unittest

from scripts.evaluate_evidence import summarize

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "tests/fixtures/evaluation-synthetic.json"


class EvaluationEvidenceTests(unittest.TestCase):
    def test_matrix_orientation_denominators_and_ties(self):
        result = summarize(json.loads(FIXTURE.read_text()))
        self.assertEqual(result["confusion_counts"], [[1, 0, 0], [1, 0, 0], [0, 0, 1]])
        self.assertEqual(result["per_class"][1], {
            "label": "square", "support": 2, "ties": 1, "precision": None, "recall": 0})
        self.assertEqual(result["accuracy_all_examples"], 0.5)
        self.assertEqual(result["coverage"], 0.75)
        self.assertAlmostEqual(result["macro_recall"], 2 / 3)

    def test_missing_class_has_no_macro_recall(self):
        result = summarize({"labels": ["circle", "square"], "rows": [
            {"actual": "circle", "probabilities": [0.8, 0.2]}]})
        self.assertIsNone(result["macro_recall"])

    def test_vector_validation(self):
        for p in ([0.1, 0.1], [float("nan"), 0], [False, 1], [1.5, -0.5], [1]):
            with self.subTest(p=p), self.assertRaises(ValueError):
                summarize({"labels": ["circle", "square"], "rows": [
                    {"actual": "circle", "probabilities": p}]})

    def test_unknown_label_and_duplicate_classes(self):
        for labels in (["circle", "square"], ["circle", "circle"]):
            with self.subTest(labels=labels), self.assertRaises(ValueError):
                summarize({"labels": labels, "rows": [
                    {"actual": "triangle", "probabilities": [1, 0]}]})

    def test_cli(self):
        output = subprocess.check_output(
            [sys.executable, "scripts/evaluate_evidence.py", str(FIXTURE)], cwd=ROOT)
        self.assertEqual(json.loads(output)["evidence"], "synthetic fixture only")
