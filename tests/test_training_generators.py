"""Exercise the real create_generators function without TensorFlow or photos."""
import __future__
import ast
from pathlib import Path
from types import SimpleNamespace
import unittest

ROOT = Path(__file__).resolve().parents[1]


def load_create_generators(source, exists=True):
    # Compile the actual production function, not a copied implementation.
    # Avoid importing the heavyweight training module in this offline fixture.
    tree = ast.parse(source, filename="backend/train.py")
    functions = [
        node for node in tree.body
        if isinstance(node, ast.FunctionDef) and node.name == "create_generators"
    ]
    if len(functions) != 1:
        raise AssertionError("Expected exactly one create_generators entrypoint")

    created = []
    directory = SimpleNamespace(exists=lambda: exists)

    class StubGenerator:
        def __init__(self, **kwargs):
            self.options = kwargs
            self.calls = []
            created.append(self)

        def flow_from_directory(self, path, **kwargs):
            iterator = SimpleNamespace(
                class_indices={"class-a": 0, "class-z": 1},
                subset=kwargs["subset"],
            )
            self.calls.append((path, kwargs, iterator))
            return iterator

    tf = SimpleNamespace(keras=SimpleNamespace(preprocessing=SimpleNamespace(
        image=SimpleNamespace(ImageDataGenerator=StubGenerator)
    )))
    scope = {
        "tf": tf, "PLANTVILLAGE_DIR": directory,
        "IMAGE_SIZE": (128, 128), "VALIDATION_SPLIT": 0.2,
    }
    module = ast.Module(body=functions, type_ignores=[])
    exec(compile(module, "backend/train.py", "exec",
                 flags=__future__.annotations.compiler_flag), scope)
    return scope["create_generators"], created, directory


class TrainingGeneratorContract(unittest.TestCase):
    def setUp(self):
        self.source = (ROOT / "backend/train.py").read_text(encoding="utf-8")

    def test_validation_separate_rescale_only_no_shuffle(self):
        create, created, directory = load_create_generators(self.source)
        train, validation = create(4)
        self.assertEqual(len(created), 2)
        self.assertIsNot(created[0], created[1])
        common = {"rescale": 1.0 / 255.0, "validation_split": 0.2}
        self.assertEqual(created[0].options, {
            **common, "horizontal_flip": True, "zoom_range": 0.2,
            "rotation_range": 20,
        })
        self.assertEqual(created[1].options, common)
        flow_common = {
            "target_size": (128, 128), "batch_size": 4,
            "class_mode": "categorical",
        }
        self.assertEqual(created[0].calls,
                         [(directory, {**flow_common, "subset": "training"}, train)])
        self.assertEqual(created[1].calls, [
            (directory, {**flow_common, "subset": "validation", "shuffle": False},
             validation)
        ])
        self.assertEqual(train.class_indices, validation.class_indices)

    def test_missing_directory_still_fails_before_constructing_generators(self):
        create, created, _ = load_create_generators(self.source, exists=False)
        with self.assertRaises(FileNotFoundError):
            create(4)
        self.assertEqual(created, [])


if __name__ == "__main__":
    unittest.main()
