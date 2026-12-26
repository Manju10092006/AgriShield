"""Generated opaque byte fixtures only; no image decoder, model or dataset."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import verify_grouped_fit_inputs as verifier
from check_training_preflight import preflight
from plan_plantvillage_split import assign, canonical, digest


class GroupedFitInputTests(unittest.TestCase):
    def setUp(self):
        tmp = self.enterContext(tempfile.TemporaryDirectory())
        self.root = Path(tmp)
        self.fit = self.root / "fit-only"
        self.fit.mkdir()
        self.heldout = self.root / "heldout-separate"
        self.heldout.mkdir()
        rows = {"train": [], "test": []}
        mapping = {}
        # Deliberately nonalphabetical source order.
        for label in ("Pear", "Apple"):
            for i in range(6):
                key = f"{label.lower()}-{i}"
                mapping[key] = [f"{label}-group-{i}"]
                target = rows["train" if i < 4 else "test"]
                target.append(f"raw/color/{label}/{key}.jpg")
        rows["train"].append("raw/color/Apple/unresolved.jpg")
        self.train = "\n".join(rows["train"]) + "\n"
        self.test = "\n".join(rows["test"]) + "\n"
        self.mapping = json.dumps(mapping)
        self.sources = {name: digest(value.encode()) for name, value in (
            ("train", self.train), ("test", self.test), ("leaf_map", self.mapping))}
        self.plan = assign(self.train, self.test, self.mapping, 81, 20, 2)
        self.plan["source_sha256"] = self.sources
        self.plan_raw = canonical(self.plan)
        self.payloads = {p: ("opaque synthetic bytes " + p).encode() for fold in self.plan["paths"].values() for p in fold}
        self.inventory = {
            "version": "plantvillage-image-inventory-v1",
            "plan_sha256": digest(self.plan_raw),
            "archive_sha256": digest(b"synthetic archive identity only"),
            "image_sha256": {p: digest(value) for p, value in self.payloads.items()},
        }
        self.inventory_raw = canonical(self.inventory)
        self.review = {
            "version": "plantvillage-training-review-v1",
            "plan_sha256": digest(self.plan_raw),
            "inventory_sha256": digest(self.inventory_raw),
            "archive_sha256": self.inventory["archive_sha256"],
            "source_url": "https://fixture.example.invalid/dataset",
            "source_version": "synthetic-v1",
            "license_id": "fictional-test-only",
            "attribution": "Synthetic fixture only; no actual dataset rights.",
            "rights_decision": "training-and-heldout-evaluation-cleared",
            "rights_review_reference": "SYNTHETIC-RIGHTS",
            "lineage_review_reference": "SYNTHETIC-LINEAGE",
            "near_duplicate_review_reference": "SYNTHETIC-DUPLICATES",
            "derived_distribution_decision": "not-cleared-by-this-check",
        }
        self.review_raw = canonical(self.review)
        self.meta = preflight(self.train, self.test, self.mapping, self.sources,
                              self.plan_raw, digest(self.plan_raw),
                              self.inventory_raw, digest(self.inventory_raw),
                              self.review_raw, digest(self.review_raw))
        self.fit_paths = self.plan["paths"]["train"] + self.plan["paths"]["validation"]
        for path in self.fit_paths:
            self.write(self.fit / path, self.payloads[path])
        # Real separate synthetic files exist, but verification must not touch them.
        for path in self.plan["paths"]["test"]:
            self.write(self.heldout / path, self.payloads[path])

    def write(self, destination, value):
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(value)

    def verify(self):
        return verifier.verify_fit_root(self.fit, self.plan, self.inventory, self.meta)

    def test_exact_deterministic_receipt_no_heldout_reads(self):
        actual_open = os.open
        accessed = []

        def guarded_open(path, *args, **kwargs):
            resolved = Path(path).resolve()
            self.assertTrue(resolved.is_relative_to(self.fit.resolve()), "open outside fit-only root")
            accessed.append(resolved.relative_to(self.fit.resolve()).as_posix())
            return actual_open(path, *args, **kwargs)

        with patch.object(verifier.os, "open", side_effect=guarded_open):
            first = self.verify()
        self.assertEqual(sorted(accessed), sorted(self.fit_paths))
        self.assertEqual(first, self.verify())
        self.assertEqual(first["planned_class_indices"], {"Apple": 0, "Pear": 1})
        self.assertEqual(first["verified_fit_inputs"]["train"]["rows"], 4)
        self.assertEqual(first["verified_fit_inputs"]["validation"]["rows"], 4)
        self.assertEqual(sum(fold["bytes"] for fold in first["verified_fit_inputs"].values()),
                         sum(len(self.payloads[p]) for p in self.fit_paths))
        self.assertEqual(first["heldout_image_bytes"], "not_accessed_or_verified")
        self.assertEqual(first["image_decoding"], "not_checked")
        self.assertEqual(first["training"], "not_run")
        self.assertEqual(first["release"], "not_authorized")
        self.assertNotIn("raw/color", json.dumps(first))
        self.assertNotIn(str(self.fit), json.dumps(first))

    def test_extra_heldout_or_unresolved_file_blocks_before_content_reads(self):
        for relative in (self.plan["paths"]["test"][0], "raw/color/Apple/unresolved.jpg", "raw/color/Apple/extra.jpg"):
            file = self.fit / relative
            self.write(file, b"synthetic unexpected bytes")
            with self.subTest(relative=relative), patch.object(verifier.os, "open", side_effect=AssertionError("no contents may be opened")):
                with self.assertRaises(ValueError):
                    self.verify()
            file.unlink()

    def test_missing_or_tampered_fit_bytes_block(self):
        path = self.fit / self.fit_paths[0]
        original = path.read_bytes()
        path.unlink()
        with patch.object(verifier.os, "open", side_effect=AssertionError("no contents may be opened")):
            with self.assertRaises(ValueError):
                self.verify()
        # Same length, wrong content must fail actual byte SHA check.
        self.write(path, bytes([original[0] ^ 1]) + original[1:])
        with self.assertRaises(ValueError):
            self.verify()
        self.write(path, original)
        self.assertEqual(self.verify()["release"], "not_authorized")

    def test_hardlink_is_rejected_before_contents(self):
        relative = self.fit_paths[0]
        path = self.fit / relative
        outside = self.root / "outside-fixture"
        outside.write_bytes(path.read_bytes())
        path.unlink()
        try:
            os.link(outside, path)
        except OSError:
            self.skipTest("filesystem hard links unavailable")
        with patch.object(verifier.os, "open", side_effect=AssertionError("hardlink must not be opened")):
            with self.assertRaises(ValueError):
                self.verify()

    def test_symlink_is_rejected_before_contents(self):
        relative = self.fit_paths[0]
        path = self.fit / relative
        outside = self.root / "outside-fixture"
        outside.write_bytes(path.read_bytes())
        path.unlink()
        try:
            path.symlink_to(outside)
        except (OSError, NotImplementedError):
            self.skipTest("filesystem symlinks unavailable")
        with patch.object(verifier.os, "open", side_effect=AssertionError("symlink must not be opened")):
            with self.assertRaises(ValueError):
                self.verify()

    @unittest.skipUnless(os.name == "nt", "Windows junction fixture only")
    def test_windows_junction_is_rejected_before_contents(self):
        junction_root = self.root / "junction-fit"
        junction_root.mkdir()
        link = junction_root / "raw"
        # Both the link and its target are generated directories within this
        # test's disposable root. No real or user-selected directory is accessed.
        result = subprocess.run(["cmd.exe", "/d", "/c", "mklink", "/J",
                                 str(link), str(self.fit / "raw")],
                                capture_output=True, text=True, timeout=10)
        if result.returncode:
            self.skipTest("filesystem junctions unavailable")
        with patch.object(verifier.os, "open", side_effect=AssertionError("junction must not be opened")):
            with self.assertRaises(ValueError):
                verifier.verify_fit_root(junction_root, self.plan, self.inventory, self.meta)

    def test_reparse_point_metadata_blocks_before_open(self):
        from types import SimpleNamespace
        import stat
        # Windows junctions/cloud reparse points are explicitly rejected,
        # even when their mode otherwise indicates a directory.
        info = SimpleNamespace(st_mode=stat.S_IFDIR, st_file_attributes=0x400)
        with self.assertRaises(ValueError):
            verifier.ordinary(info, directory=True)

    def test_reserved_paths_and_bounds_fail_closed(self):
        for path in ("raw/color/Apple/CON.jpg", "raw/color/Apple/..", "raw/color/Apple/a:b.jpg",
                     "raw/color/Apple/a?.jpg", "raw/color/Apple/ x.jpg", "/raw/color/Apple/x.jpg"):
            with self.subTest(path=path), self.assertRaises(ValueError):
                verifier.safe_relative(path)
        for bound in ("MAX_FIT_FILE_BYTES", "MAX_FIT_TOTAL_BYTES"):
            with patch.object(verifier, bound, 1), patch.object(verifier.os, "open", side_effect=AssertionError("bound checked before reading")):
                with self.assertRaises(ValueError):
                    self.verify()

    def test_file_backed_cli_exact_seals_and_generic_errors(self):
        command = [sys.executable, str(ROOT / "scripts/verify_grouped_fit_inputs.py")]
        for name, raw in (
            ("train", self.train.encode()), ("test", self.test.encode()),
            ("leaf-map", self.mapping.encode()), ("plan", self.plan_raw),
            ("inventory", self.inventory_raw), ("review", self.review_raw),
        ):
            file = self.root / ("synthetic-private-" + name)
            file.write_bytes(raw)
            command.extend(["--" + name, str(file)])
        for name, raw in (("plan", self.plan_raw), ("inventory", self.inventory_raw), ("review", self.review_raw)):
            command.extend(["--expected-" + name + "-sha256", digest(raw)])
        command.extend(["--fit-root", str(self.fit)])
        result = subprocess.run(command, capture_output=True, text=True, timeout=15)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), self.verify())
        self.assertNotIn("synthetic-private", result.stdout + result.stderr)
        # A re-sealed altered fit file cannot pass the original inventory.
        self.write(self.fit / self.fit_paths[0], b"tampered synthetic bytes")
        result = subprocess.run(command, capture_output=True, text=True, timeout=15)
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stdout, "")
        self.assertNotIn("synthetic-private", result.stderr)
        self.assertNotIn(str(self.fit), result.stderr)


if __name__ == "__main__":
    unittest.main()
