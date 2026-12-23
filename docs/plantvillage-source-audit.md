# PlantVillage source and split audit

Checked 2026-12-22 against the author's public Hugging Face [dataset snapshot `9e97599868962bd0079b8db4b7f1efa9185fa1e7`](https://huggingface.co/datasets/mohanty/PlantVillage/tree/9e97599868962bd0079b8db4b7f1efa9185fa1e7). This is a prospective source for future training, **not evidence of the provenance of any existing AgriShield checkpoint or local dataset**.

The [original dataset announcement](https://arxiv.org/pdf/1511.08060) describes CC BY-SA 3.0 and explicitly extends its licensing intent to algorithms trained on the images. The author's dataset card also lists CC BY-SA 3.0. Retain attribution, exact source/version and redistribution terms; review compatibility and the treatment of derived weights before any actual training or distribution. Do not assume a differently licensed third-party repackaging removes the original obligations. No images, model weights or third-party repackaged data were downloaded.

## Color split metadata only

The three public metadata files were retrieved from the pinned author's snapshot, not the image archive. Their SHA-256 digests:

| File | SHA-256 |
|---|---|
| `splits/color_train.txt` | `c43e0205b321d1c929116f5df1842348ac1e5c4861306e081416785d3c439dbd` |
| `splits/color_test.txt` | `7a7257dcb5f9456feae6ae81248d29c28f45dc4cd41a00c13a5c5c198c5f2f8b` |
| `leaf_grouping/leaf-map.json` | `3b4b253683c6911744959a3870a92509b1faa1ee34e9f8585e21d0fe6337a25b` |

| Count | Train | Test |
|---|---:|---:|
| Listed image paths | 43,596 | 10,709 |
| Classes | 38 | 38 |
| Rows with resolved supplied leaf mapping | 33,078 | 8,033 |
| Rows without a supplied mapping | 10,518 | 2,676 |
| Ambiguous rows after unique class-match check | 0 | 0 |
| Distinct resolved group IDs | 6,121 | 1,472 |

No exact path or **resolved** group ID overlapped between train and test. However, 13,194 of the 54,305 listed rows have no resolved mapping (24.30%). There were 904 overlapping normalized filename lookup keys; these are not proof of the same leaf and should not be treated as group IDs. The author loader uses fallback filename-based IDs when a mapping is unavailable; those IDs do not establish distinct physical leaves. The auditor deliberately counts those rows as unresolved. The [original benchmark study](https://pmc.ncbi.nlm.nih.gov/articles/PMC5032846/) reported that multiple photographs may represent the same leaf and that its known mappings covered only a subset.

Reproduce with locally retained metadata, after checking the hashes:

```sh
python scripts/audit_plantvillage_split.py --train /path/color_train.txt --test /path/color_test.txt --leaf-map /path/leaf-map.json
python -m unittest discover -s tests -p test_plantvillage_split_audit.py -v
```

CLI exit 0 means the metadata was parsed and a report computed. In this snapshot `all_rows_mapped_no_known_group_overlap` is **false**. Keep a separately sealed group-disjoint validation/test protocol; training/validation transformations cannot create independent evidence. Exclude unresolved groups from a strict grouped benchmark unless their lineage can be resolved separately, and retain the class/source inventory and near-duplicate audit. Even properly grouped PlantVillage data cannot establish field diagnostic accuracy; the controlled image collection differs from real farm photos. No image bytes, inference, accuracy, or production readiness were measured here.
