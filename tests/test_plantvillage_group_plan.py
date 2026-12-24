import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class GroupPlanTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.train, self.test, self.mapping = [], [], {}
        for label in ("Apple", "Pear"):
            for i in range(6):
                name = f"{label.lower()}-{i}"
                self.mapping[name] = [f"{label}-leaf-{i}"]
                target = self.train if i < 4 else self.test
                target.extend([f"raw/color/{label}/{name}.jpg", f"raw/color/{label}/{name}copy.JPG"])
        self.train.append("raw/color/Apple/unmapped.jpg")
        self.test.append("raw/color/Pear/ambiguous.jpg")
        self.mapping["ambiguous"] = ["Pear-other1", "Pear-other2"]

    def run_plan(self, *extra):
        for name, rows in (("train", self.train), ("test", self.test)):
            (self.root / name).write_text("\n".join(rows) + "\n", encoding="utf-8")
        (self.root / "mapping").write_text(json.dumps(self.mapping), encoding="utf-8")
        return subprocess.run([sys.executable, str(ROOT / "scripts/plan_plantvillage_split.py"),
                               "--train", str(self.root / "train"), "--test", str(self.root / "test"),
                               "--leaf-map", str(self.root / "mapping"), "--seed", "81", *extra],
                              capture_output=True, timeout=10)

    def valid(self, *extra):
        result = self.run_plan(*extra)
        self.assertEqual(result.returncode, 0, result.stderr)
        return result.stdout

    def test_deterministic_grouped_folds_and_exclusion(self):
        raw = self.valid()
        self.assertEqual(raw, self.valid())
        result = json.loads(raw)
        paths = {fold: set(values) for fold, values in result["paths"].items()}
        self.assertEqual(paths["test"], set(self.test[:-1]))
        for fold in paths:
            self.assertEqual(len(paths[fold]), 8)
            self.assertTrue(all(v == {"groups": 2, "rows": 4}
                                for v in result["class_coverage"][fold].values()))
            for path in paths[fold]:
                if path.endswith(".jpg"):
                    self.assertIn(path[:-4] + "copy.JPG", paths[fold])
        self.assertFalse(paths["train"] & paths["validation"])
        self.assertEqual(result["excluded_unresolved_by_source_and_class"],
                         {"train": {"Apple": 1}, "test": {"Pear": 1}})
        self.train.reverse()
        reordered = json.loads(self.valid())
        self.assertEqual(reordered["paths"], result["paths"])
        self.assertNotEqual(reordered["source_sha256"], result["source_sha256"])

    def test_verify_and_refuse_tampered_manifest_or_metadata(self):
        raw = self.valid()
        plan = self.root / "plan"
        plan.write_bytes(raw)
        args = ("--verify", str(plan), "--expected-sha256", hashlib.sha256(raw).hexdigest())
        self.assertTrue(json.loads(self.valid(*args))["verified"])
        plan.write_bytes(raw + b" ")
        self.assertEqual(self.run_plan(*args).returncode, 2)
        # A new digest alone cannot pass if the submitted plan differs from the source.
        self.assertEqual(self.run_plan("--verify", str(plan), "--expected-sha256",
                                      hashlib.sha256(plan.read_bytes()).hexdigest()).returncode, 2)
        plan.write_bytes(raw)
        self.train.reverse()
        self.assertEqual(self.run_plan(*args).returncode, 2)

    def test_reject_source_group_overlap(self):
        self.mapping["apple-5"] = self.mapping["apple-1"]
        result = self.run_plan()
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stdout, b"")

    def test_reject_mixed_class_group(self):
        self.mapping["apple-1"] = self.mapping["pear-1"]
        self.assertEqual(self.run_plan().returncode, 2)

    def test_reject_missing_class_coverage(self):
        del self.mapping["pear-4"]
        self.assertEqual(self.run_plan().returncode, 2)

    def test_reject_invalid_policy_or_unpaired_verification(self):
        for extra in (("--minimum-groups", "0"), ("--validation-percent", "51"),
                      ("--expected-sha256", "0" * 64), ("--verify", str(self.root / "plan"))):
            self.assertEqual(self.run_plan(*extra).returncode, 2)


if __name__ == "__main__":
    unittest.main()
