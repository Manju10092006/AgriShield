import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from backend.artifact_manifest import (manifest_path, training_indices_path,
                                       write_manifest, write_training_release)


ROOT = Path(__file__).resolve().parents[1]


class ModelReleasePreflightTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.weights = Path(directory.name) / "private-artifact-name.h5"
        self.weights.write_bytes(b"not an HDF5 model")
        self.indices = Path(directory.name) / "private-export-name.json"
        self.indices.write_text('{"first": 1, "second": 0}', encoding="utf-8")
        write_manifest(self.weights, {"second": 0, "first": 1})

    def invoke(self, code):
        result = subprocess.run(
            [sys.executable, "-m", "scripts.check_model_release",
             "--weights", str(self.weights), "--training-indices", str(self.indices)],
            cwd=ROOT, capture_output=True, text=True, check=False, timeout=10,
        )
        self.assertEqual(result.returncode, code, result.stderr)
        self.assertEqual(result.stderr, "")
        self.assertNotIn("private-", result.stdout)
        self.assertNotIn("first", result.stdout)
        self.assertNotIn("second", result.stdout)
        report = json.loads(result.stdout)
        self.assertEqual(report["inference"], "not_checked")
        self.assertEqual(report["artifact_check"], "passed" if code == 0 else "blocked")
        return report

    def test_reads_original_indices_not_json_key_order_and_does_not_load_model(self):
        self.assertEqual(self.invoke(0), {
            "artifact_check": "passed", "class_count": 2, "inference": "not_checked",
        })

    def test_training_export_preserves_generator_mapping_and_passes_preflight(self):
        mapping = {"first": 1, "second": 0}
        write_training_release(self.weights, mapping)
        self.indices = training_indices_path(self.weights)
        self.assertEqual(json.loads(self.indices.read_text(encoding="utf-8")), mapping)
        self.assertEqual(self.invoke(0)["class_count"], 2)

        # Fixed original mapping catches a serving-only label-order change.
        write_manifest(self.weights, {"first": 0, "second": 1})
        self.assertEqual(self.invoke(2)["reason"], "training_label_order_mismatch")

    def test_invalid_training_export_leaves_previous_metadata_untouched(self):
        write_training_release(self.weights, {"second": 0, "first": 1})
        targets = [manifest_path(self.weights), training_indices_path(self.weights)]
        original = [path.read_bytes() for path in targets]
        for mapping in ({"first": True}, {"first": 1}, {"a" * 65537: 0}):
            with self.subTest():
                with self.assertRaises(ValueError):
                    write_training_release(self.weights, mapping)
                self.assertEqual([path.read_bytes() for path in targets], original)

    def test_same_bytes_and_label_set_wrong_manifest_order_blocks(self):
        write_manifest(self.weights, {"first": 0, "second": 1})
        self.assertEqual(self.invoke(2)["reason"], "training_label_order_mismatch")

    def test_missing_manifest_and_changed_weights_block(self):
        self.weights.write_bytes(b"unexpected checkpoint bytes")
        self.assertEqual(self.invoke(2)["reason"], "artifact_pair_unavailable_or_invalid")
        manifest_path(self.weights).unlink()
        self.assertEqual(self.invoke(2)["reason"], "artifact_pair_unavailable_or_invalid")

    def test_missing_oversized_or_invalid_training_export_blocks(self):
        self.indices.unlink()
        for content in (None, " " * 65537, '{"same":0,"same":1}',
                        '{"first":true}', '{"first":1}', '["first"]'):
            with self.subTest(content=str(content)[:30]):
                if content is not None:
                    self.indices.write_text(content, encoding="utf-8")
                self.assertEqual(self.invoke(2)["reason"],
                                 "training_mapping_unavailable_or_invalid")

    def test_empty_or_non_file_weights_block(self):
        self.weights.write_bytes(b"")
        write_manifest(self.weights, {"second": 0, "first": 1})
        self.assertEqual(self.invoke(2)["reason"], "artifact_pair_unavailable_or_invalid")
        self.weights.unlink()
        self.weights.mkdir()
        self.assertEqual(self.invoke(2)["reason"], "artifact_pair_unavailable_or_invalid")
