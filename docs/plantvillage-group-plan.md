# Freeze a grouped PlantVillage benchmark plan

The [source audit](plantvillage-source-audit.md) records the pinned author snapshot and exact metadata hashes. Check the three source SHA-256 values against that audit before planning. This separate standard-library CLI reads only metadata; it does not open or download images, access weights, or train a model. It retains the source test membership of resolved rows, excludes all unresolved rows (including ambiguous candidates) from every fold, and refuses resolved groups spanning source folds or classes. It then assigns the source-train groups per class using a deterministic SHA-256 rank, a prespecified seed and validation percentage, with a minimum number of groups per class in every fold.

Before viewing model outcomes, choose the seed, coverage and validation policy and record them. Example (numbers are policy examples, not empirical sample-size justification):

```sh
python scripts/plan_plantvillage_split.py --train /path/color_train.txt --test /path/color_test.txt --leaf-map /path/leaf-map.json --seed 81 --validation-percent 20 --minimum-groups 2 > plan.json
sha256sum plan.json
```

Only a successful exit produces a plan. Keep the canonical manifest and its independently retained SHA-256 under immutable versioned review control before training. The manifest includes sorted relative paths, exact source hashes, per-class/per-fold rows and group counts, exclusions and policy. It includes neither image contents nor model outcomes. Review the inventory, especially sparse classes and disproportionate exclusions. The minimum protects coverage, not adequate statistical power; the requested percentage is in groups, not image rows.

Before evaluation, verify the sealed plan with the original policy, sources and independently recorded digest:

```sh
python scripts/plan_plantvillage_split.py --train /path/color_train.txt --test /path/color_test.txt --leaf-map /path/leaf-map.json --seed 81 --validation-percent 20 --minimum-groups 2 --verify plan.json --expected-sha256 <recorded-digest>
python -m unittest discover -s tests -p 'test_plantvillage*.py' -v
```

Verification recomputes the exact canonical manifest from the supplied metadata and policy and checks its separately retained digest. Changed ordering changes the source digest even when assignments are stable. A digest does not establish authenticity or prevent someone with write access from modifying both records; keep the digest in separate reviewed, immutable storage.

A verified plan is **not** a release gate for actual weights or evidence of field accuracy. The author mapping's physical-leaf identity is still unverified independently, near-duplicate image checking remains required, and the real image and licensing obligations from the source audit remain separate. Training must later consume the exact planned paths, and a separate evaluator must demonstrate this, keep the test fold inaccessible to tuning, and distinguish controlled-source performance from independent field performance. Do not distribute dataset metadata or derived artifacts without reviewing applicable terms.


## Pinned-source check (2026-12-24)

The three downloaded public metadata digests matched the source audit. The command above (seed 81, validation 20%, two groups per class per fold) exited 2 and emitted no manifest: eight of the 38 listed classes have **zero resolved groups** in both source folds. They are the four maize classes, grape healthy, squash powdery mildew, tomato target spot, and tomato mosaic virus. No resolved group crossed labels or source folds. This blocks an all-class grouped benchmark, even at a minimum of one group per fold. Do not lower the requirement, invent group IDs, or quietly exclude classes while claiming full coverage. Obtain independently verified lineage or define and disclose a separate narrower research scope before freezing a plan. No image bytes were obtained and no model was trained or evaluated.

## Training inventory preflight

A successful grouped plan is necessary but not sufficient. See the [separate training inventory and provenance preflight](training-data-preflight.md) for exact archive/path digest coverage, bound clearance and lineage records, and remaining trainer integration gates. This does not retrofit provenance into legacy checkpoints or authorize actual training or distribution.
