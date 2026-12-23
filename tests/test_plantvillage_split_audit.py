import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class SourceSplitAuditTests(unittest.TestCase):
    def command(self, train, test, mapping):
        with tempfile.TemporaryDirectory() as directory:
            p = Path(directory)
            (p / "train.txt").write_text(train, encoding="utf-8")
            (p / "test.txt").write_text(test, encoding="utf-8")
            (p / "map.json").write_text(mapping if isinstance(mapping, str) else json.dumps(mapping))
            return subprocess.run(
                [sys.executable, str(ROOT / "scripts/audit_plantvillage_split.py"),
                 "--train", str(p / "train.txt"), "--test", str(p / "test.txt"),
                 "--leaf-map", str(p / "map.json")], capture_output=True, text=True, timeout=10)

    def test_known_overlap_and_unresolved(self):
        p = self.command("raw/color/A/A___ONE.jpg\nraw/color/A/missing.jpg\n",
                         "raw/color/A/onecopy.JPG\nraw/color/B/many.jpg\n",
                         {"one": ["A-leaf"], "many": ["B-1", "B-2"]})
        self.assertEqual(p.returncode, 0, p.stderr)
        result = json.loads(p.stdout)
        self.assertEqual(result["known_group_overlap"], 1)
        self.assertEqual(result["normalized_filename_overlap"], 1)
        self.assertEqual(result["train"]["missing_mapping_rows"], 1)
        self.assertEqual(result["test"]["ambiguous_mapping_rows"], 1)
        self.assertFalse(result["all_rows_mapped_no_known_group_overlap"])
        self.assertNotIn("raw/color/", p.stdout)

    def test_unique_class_specific_match(self):
        p = self.command("raw/color/Apple/one.jpg\n", "raw/color/Pear/two.png\n",
                         {"one": ["Apple-leaf", "Pear-leaf"], "two": ["Pear-leaf"]})
        self.assertEqual(p.returncode, 0, p.stderr)
        r = json.loads(p.stdout)
        self.assertEqual(r["known_group_overlap"], 0)
        self.assertTrue(r["all_rows_mapped_no_known_group_overlap"])

    def test_distinct_names_same_known_leaf(self):
        p = self.command("raw/color/A/one.jpg\n", "raw/color/A/two.jpg\n",
                         {"one": ["g"], "two": ["g"]})
        self.assertEqual(p.returncode, 0, p.stderr)
        r = json.loads(p.stdout)
        self.assertEqual(r["known_group_overlap"], 1)
        self.assertEqual(r["normalized_filename_overlap"], 0)

    def test_duplicate_path_within_and_across(self):
        one = "raw/color/A/one.jpg\n"
        for train, test in ((one + one, "raw/color/A/two.jpg\n"), (one, one)):
            with self.subTest():
                p = self.command(train, test, {"one": ["g"]})
                self.assertEqual(p.returncode, 2)
                self.assertEqual(p.stdout, "")

    def test_malformed_path_or_map(self):
        one, two = "raw/color/A/one.jpg\n", "raw/color/A/two.jpg\n"
        for train, mapping in (("raw/color/../one.jpg\n", {"one": ["g"]}),
                               (one, {"one": "g"}), (one, '{"one":["g"],"one":["h"]}'),
                               (one, {"one": ["g", "g"]})):
            with self.subTest():
                p = self.command(train, two, mapping)
                self.assertEqual(p.returncode, 2)
                self.assertEqual(p.stdout, "")


if __name__ == "__main__":
    unittest.main()
