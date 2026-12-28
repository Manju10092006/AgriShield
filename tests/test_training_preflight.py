"""Synthetic metadata fixtures only; no actual image or model bytes."""
from contextlib import redirect_stdout, redirect_stderr
from copy import deepcopy
from io import StringIO
import json
from pathlib import Path
import sys
import subprocess
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import check_training_preflight as check
from plan_plantvillage_split import assign, canonical, digest


class TrainingPreflightTests(unittest.TestCase):
    def setUp(self):
        rows = {"train": [], "test": []}
        mapping = {}
        for label in ("Apple", "Pear"):
            for i in range(6):
                key = f"{label.lower()}-{i}"
                mapping[key] = [f"{label}-group-{i}"]
                rows["train" if i < 4 else "test"].append(f"raw/color/{label}/{key}.jpg")
        rows["train"].append("raw/color/Apple/unresolved.jpg")
        self.train = "\n".join(rows["train"]) + "\n"
        self.test = "\n".join(rows["test"]) + "\n"
        self.mapping = json.dumps(mapping)
        self.sources = {name: digest(value.encode()) for name, value in (
            ("train", self.train), ("test", self.test), ("leaf_map", self.mapping))}
        self.plan = assign(self.train, self.test, self.mapping, 81, 20, 2)
        self.plan["source_sha256"] = self.sources
        self.plan_raw = canonical(self.plan)
        self.inventory = {
            "version": "plantvillage-image-inventory-v1",
            "plan_sha256": digest(self.plan_raw),
            "archive_sha256": digest(b"fictional archive identity, no archive present"),
            "image_sha256": {path: digest(("fictional digest " + path).encode())
                             for paths in self.plan["paths"].values() for path in paths},
        }
        self.review = {
            "version": "plantvillage-training-review-v1",
            "plan_sha256": digest(self.plan_raw),
            "inventory_sha256": digest(canonical(self.inventory)),
            "archive_sha256": self.inventory["archive_sha256"],
            "source_url": "https://fixture.example.invalid/dataset",
            "source_version": "synthetic-v1",
            "license_id": "fictional-test-only",
            "attribution": "Synthetic fixture; no real dataset or legal clearance.",
            "rights_decision": "training-and-heldout-evaluation-cleared",
            "rights_review_reference": "SYNTHETIC-RIGHTS",
            "lineage_review_reference": "SYNTHETIC-LINEAGE",
            "near_duplicate_review_reference": "SYNTHETIC-DUPLICATES",
            "derived_distribution_decision": "not-cleared-by-this-check",
        }

    def inputs(self, inventory=None, review=None, plan_raw=None):
        raw_plan = self.plan_raw if plan_raw is None else plan_raw
        raw_inventory = canonical(self.inventory if inventory is None else inventory)
        record = deepcopy(self.review if review is None else review)
        if review is None:
            record["inventory_sha256"] = digest(raw_inventory)
        raw_review = canonical(record)
        return (self.train, self.test, self.mapping, self.sources,
                raw_plan, digest(raw_plan), raw_inventory, digest(raw_inventory),
                raw_review, digest(raw_review))

    def test_exact_metadata_receipt_no_inference_or_release(self):
        result = check.preflight(*self.inputs())
        self.assertEqual(result["selected_rows"], {"train": 4, "validation": 4, "test": 4})
        self.assertEqual(result["class_count"], 2)
        self.assertEqual(result["excluded_unresolved_rows"], {"train": 1, "test": 0})
        self.assertEqual(result["unique_claimed_image_digests"], 12)
        self.assertEqual(result["image_bytes"], "not_checked")
        self.assertEqual(result["rights_and_lineage_attestations"], "not_independently_verified")
        self.assertEqual(result["training"], "not_run")
        self.assertEqual(result["release"], "not_authorized")
        self.assertNotIn("raw/color", json.dumps(result))
        self.assertNotIn("SYNTHETIC", json.dumps(result))

    def test_expected_seal_and_duplicate_json_key_are_required(self):
        inputs = list(self.inputs())
        for i in (5, 7, 9):
            altered = inputs.copy()
            altered[i] = "0" * 64
            with self.subTest(field=i), self.assertRaises(ValueError):
                check.preflight(*altered)
        altered = inputs.copy()
        altered[6] = b'{"version":1,"version":2}'
        altered[7] = digest(altered[6])
        with self.assertRaises(ValueError):
            check.preflight(*altered)

    def test_changed_source_or_resealed_plan_is_rejected(self):
        inputs = list(self.inputs())
        inputs[0] += "raw/color/Apple/late.jpg\n"
        with self.assertRaises(ValueError):
            check.preflight(*inputs)
        plan = deepcopy(self.plan)
        plan["class_coverage"]["train"]["Apple"]["rows"] += 1
        with self.assertRaises(ValueError):
            check.preflight(*self.inputs(plan_raw=canonical(plan)))

    def test_inventory_rejects_missing_extra_unresolved_or_invalid_hash(self):
        path = next(iter(self.inventory["image_sha256"]))
        for operation in ("missing", "extra", "unresolved", "invalid"):
            inventory = deepcopy(self.inventory)
            images = inventory["image_sha256"]
            if operation == "missing":
                del images[path]
            elif operation == "extra":
                images["raw/color/Apple/unknown.jpg"] = "a" * 64
            elif operation == "unresolved":
                images["raw/color/Apple/unresolved.jpg"] = "b" * 64
            else:
                images[path] = "not-a-digest"
            with self.subTest(operation=operation), self.assertRaises(ValueError):
                check.preflight(*self.inputs(inventory=inventory))

    def test_identical_digest_crossing_folds_or_groups_rejected(self):
        train, dev = self.plan["paths"]["train"], self.plan["paths"]["validation"]
        for target in (dev[0], train[1]):
            inventory = deepcopy(self.inventory)
            inventory["image_sha256"][target] = inventory["image_sha256"][train[0]]
            with self.subTest(target=target), self.assertRaises(ValueError):
                check.preflight(*self.inputs(inventory=inventory))

    def rebuild_for_added_row(self, row):
        self.train += row + "\n"
        self.sources["train"] = digest(self.train.encode())
        self.plan = assign(self.train, self.test, self.mapping, 81, 20, 2)
        self.plan["source_sha256"] = self.sources
        self.plan_raw = canonical(self.plan)
        self.inventory["plan_sha256"] = digest(self.plan_raw)
        self.inventory["image_sha256"][row] = self.inventory["image_sha256"][
            "raw/color/Apple/apple-0.jpg"]
        self.review["plan_sha256"] = digest(self.plan_raw)

    def test_same_group_duplicate_digest_is_allowed_but_case_collision_is_not(self):
        self.rebuild_for_added_row("raw/color/Apple/apple-0copy.JPG")
        self.assertEqual(check.preflight(*self.inputs())["unique_claimed_image_digests"], 12)
        self.rebuild_for_added_row("raw/color/Apple/apple-0.JPG")
        with self.assertRaises(ValueError):
            check.preflight(*self.inputs())

    def test_review_must_bind_inventory_plan_archive_and_contain_clearance(self):
        for field, value in (
            ("plan_sha256", "0" * 64), ("inventory_sha256", "0" * 64),
            ("archive_sha256", "0" * 64), ("rights_decision", "unresolved"),
            ("source_url", "http://fixture.example.invalid"),
            ("source_url", "https://user:secret@fixture.example.invalid"),
            ("source_url", "https://fixture.example.invalid?secret=value"),
            ("license_id", ""), ("attribution", ""),
            ("near_duplicate_review_reference", ""),
            ("lineage_review_reference", ""),
            ("rights_review_reference", ""),
            ("derived_distribution_decision", "cleared"),
        ):
            review = deepcopy(self.review)
            review[field] = value
            with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                check.preflight(*self.inputs(review=review))

    def test_file_backed_cli_on_synthetic_metadata(self):
        inputs = self.inputs()
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source_files = {
                "train": self.train.encode(), "test": self.test.encode(),
                "leaf-map": self.mapping.encode(), "plan": inputs[4],
                "inventory": inputs[6], "review": inputs[8],
            }
            arguments = []
            for name, raw in source_files.items():
                file = root / ("synthetic-private-" + name + ".json")
                file.write_bytes(raw)
                arguments.extend(["--" + name, str(file)])
            for name, value in (("plan", inputs[5]), ("inventory", inputs[7]), ("review", inputs[9])):
                arguments.extend(["--expected-" + name + "-sha256", value])
            command = [sys.executable, str(Path(check.__file__).resolve()), *arguments]
            result = subprocess.run(command, capture_output=True, text=True, timeout=10)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout)["release"], "not_authorized")
            self.assertNotIn("synthetic-private", result.stdout + result.stderr)
            # Only edit metadata in the disposable directory, not real assets.
            (root / "synthetic-private-review.json").write_bytes(inputs[8] + b" ")
            result = subprocess.run(command, capture_output=True, text=True, timeout=10)
            self.assertEqual(result.returncode, 2)
            self.assertEqual(result.stdout, "")
            self.assertNotIn("synthetic-private", result.stderr)

    def test_cli_success_and_failure_do_not_echo_paths_or_metadata(self):
        inputs = self.inputs()
        arguments = ["check_training_preflight.py"]
        for label, value in (
            ("train", "fixture-train"), ("test", "fixture-test"),
            ("leaf-map", "fixture-map"), ("plan", "fixture-plan"),
            ("expected-plan-sha256", inputs[5]), ("inventory", "fixture-inventory"),
            ("expected-inventory-sha256", inputs[7]), ("review", "fixture-review"),
            ("expected-review-sha256", inputs[9]),
        ):
            arguments.extend(["--" + label, value])
        source = {"fixture-train": (self.train, self.sources["train"]),
                  "fixture-test": (self.test, self.sources["test"]),
                  "fixture-map": (self.mapping, self.sources["leaf_map"])}
        manifests = {"fixture-plan": inputs[4], "fixture-inventory": inputs[6],
                     "fixture-review": inputs[8]}
        for tamper in (False, True):
            with self.subTest(tamper=tamper):
                if tamper:
                    manifests["fixture-review"] += b" "
                out, err = StringIO(), StringIO()
                with patch.object(sys, "argv", arguments), \
                     patch.object(check, "read", side_effect=source.__getitem__), \
                     patch.object(check, "read_manifest", side_effect=manifests.__getitem__), \
                     redirect_stdout(out), redirect_stderr(err):
                    status = check.main()
                self.assertNotIn("fixture-", out.getvalue() + err.getvalue())
                self.assertNotIn("SYNTHETIC", out.getvalue() + err.getvalue())
                self.assertEqual(status, 2 if tamper else 0)
                if tamper:
                    self.assertEqual(out.getvalue(), "")
                else:
                    self.assertEqual(err.getvalue(), "")
                    self.assertEqual(json.loads(out.getvalue())["release"], "not_authorized")


if __name__ == "__main__":
    unittest.main()
