# Offline evaluation report contract

Run the checked-in synthetic smoke fixture:

```sh
python scripts/evaluate_evidence.py tests/fixtures/evaluation-synthetic.json
python -m unittest discover -s tests -p test_evaluation_evidence.py
```

This is a dry run of reporting arithmetic on colored-shape-style class names,
not evidence of diagnostic performance. It loads no model, images, or network
resources and never invokes inference. The class array defines vector order;
rows define independently supplied expected labels and already-fixed probability
vectors. The confusion matrix is expected rows × predicted columns. Ties have no
winning prediction and reduce coverage; they still count in the true class's
recall and in the all-example accuracy denominator. Undefined class metrics
are null, not zero, and macro recall is null if any declared class lacks support.

Before making any field performance claim, require a permission-cleared,
independently labeled and disjoint holdout, label order matching the release
manifest, class counts and validity checks, and a recorded model/manifest hash,
dataset provenance, evaluation limitations and split policy. Report uncertainty,
unsupported classes and abstention separately. This fixture does not validate
those release prerequisites, calibrate confidence, or choose a decision policy.

The CLI rejects repeated JSON object keys before reporting metrics. This avoids
silently scoring only the last of two class lists, expected labels, or probability
vectors. It does not establish sample uniqueness or train/test separation.
