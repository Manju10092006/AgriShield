import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import pandas as pd

from backend.insurance import rainfall_monitor as monitor


def readings(year):
    return pd.DataFrame({
        "date": pd.date_range(f"{year}-01-01", f"{year}-12-31").strftime("%Y-%m-%d"),
        "state_name": "Sample State",
        "actual": 1.0,
    })


class RainfallHistoryTests(unittest.TestCase):
    def load(self, rows):
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "rain.csv"
            rows.to_csv(path, index=False)
            with patch.object(monitor, "RAINFALL_DATA_PATH", path):
                return monitor.load_rainfall_data()

    def test_counts_leap_year_and_excludes_partial_year(self):
        result = self.load(pd.concat([readings(2020), readings(2021).iloc[:200]]))
        self.assertEqual(result["Year"].tolist(), [2020])
        self.assertEqual(result["Rainfall_mm"].tolist(), [366.0])
        self.assertEqual(result["State"].tolist(), ["Sample State"])

    def test_identical_duplicate_is_not_counted_twice(self):
        year = readings(2021)
        result = self.load(pd.concat([year, year.iloc[:1]]))
        self.assertEqual(result["Rainfall_mm"].tolist(), [365.0])

    def test_conflicting_or_invalid_values_disqualify_year(self):
        year = readings(2021)
        self.assertTrue(self.load(pd.concat([year, year.iloc[:1].assign(actual=2.0)])).empty)
        for value in [-1.0, float("inf"), float("nan")]:
            damaged = year.copy()
            damaged.loc[0, "actual"] = value
            self.assertTrue(self.load(damaged).empty)

    def test_zero_rolling_mean_does_not_create_nonfinite_risk(self):
        years = pd.DataFrame({
            "Year": list(range(2010, 2020)), "State": "Example",
            "District": "Example", "Rainfall_mm": 0.0,
        })
        self.assertEqual(monitor.compute_district_risks(years), [])

    def test_current_dry_year_is_not_part_of_its_baseline(self):
        years = pd.DataFrame({
            "Year": list(range(2010, 2022)), "State": "Example", "District": "Example",
            "Rainfall_mm": [100.0] * 10 + [20.0, 10.0],
        })
        first, second = monitor.compute_district_risks(years)
        self.assertEqual(first.year, 2020)
        self.assertEqual(first.rolling_avg_mm, 100.0)
        self.assertEqual(first.rainfall_deficit_pct, 80.0)
        self.assertEqual(first.historical_drought_frequency, 0.0)
        self.assertEqual(second.rolling_avg_mm, 92.0)
        self.assertEqual(second.historical_drought_frequency, 100.0)

    def test_gap_prevents_comparison_across_nonconsecutive_years(self):
        years = pd.DataFrame({
            "Year": list(range(2010, 2020)) + [2021],
            "State": "Example", "District": "Example", "Rainfall_mm": 100.0,
        })
        self.assertEqual(monitor.compute_district_risks(years), [])
