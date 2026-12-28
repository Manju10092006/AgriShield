from calendar import isleap
from typing import Dict, List, Tuple

import pandas as pd

from ..utils import append_json_record, setup_logging
from ..simulation_log import read_json_records, simulation_log_guard
from .config import (
  DROUGHT_ALERTS_LOG_PATH,
  DROUGHT_THRESHOLD,
  PAYOUTS_LOG_PATH,
  RAINFALL_DATA_PATH,
  RISK_TRIGGER_THRESHOLD,
)
from .payout_engine import record_payout
from .risk_scoring import DistrictRisk, compute_risk_score, normalize_score


logger = setup_logging("agrishield.rainfall")


def load_rainfall_data() -> pd.DataFrame:
  if not RAINFALL_DATA_PATH.exists():
    raise FileNotFoundError(f"Rainfall dataset not found at {RAINFALL_DATA_PATH}")

  df = pd.read_csv(RAINFALL_DATA_PATH)
  expected_cols = {"Year", "State", "District", "Rainfall_mm"}

  if expected_cols.issubset(set(df.columns)):
    df = df.dropna(subset=["Year", "State", "District", "Rainfall_mm"])
    df["Year"] = df["Year"].astype(int)
    df["Rainfall_mm"] = df["Rainfall_mm"].astype(float)
    yearly = (
      df.groupby(["Year", "State", "District"], as_index=False)["Rainfall_mm"]
      .sum()
      .sort_values("Year")
    )
    return yearly

  # Adaptation for your provided state-level daily rainfall CSV:
  # Columns: "id","date","state_code","state_name","actual",...
  required_alt = {"date", "state_name", "actual"}
  if not required_alt.issubset(set(df.columns)):
    raise ValueError(
      "Rainfall dataset schema not recognized. "
      "Expected either (Year,State,District,Rainfall_mm) or (date,state_name,actual)."
    )

  # Every valid date in a state-year must be represented once. Never treat
  # missing daily readings or a partial current year as low rainfall.
  df = df.loc[:, ["date", "state_name", "actual"]].copy()
  df["date"] = pd.to_datetime(df["date"], format="%Y-%m-%d", errors="coerce")
  df["State"] = df["state_name"].astype("string").str.strip()
  df["Rainfall_mm"] = pd.to_numeric(df["actual"], errors="coerce")
  df = df[df["date"].notna() & df["State"].notna() & df["State"].ne("")]
  df["Year"] = df["date"].dt.year
  valid_reading = df["Rainfall_mm"].ge(0) & df["Rainfall_mm"].lt(float("inf"))
  df.loc[~valid_reading, "Rainfall_mm"] = float("nan")

  # Repeated identical observations do not increase annual totals. A
  # conflicting or missing observation invalidates the date and hence year.
  df = df.drop_duplicates(subset=["State", "date", "Rainfall_mm"])
  df.loc[df.duplicated(subset=["State", "date"], keep=False), "Rainfall_mm"] = float("nan")
  daily = df.drop_duplicates(subset=["State", "date"])
  totals = daily.groupby(["Year", "State"], as_index=False).agg(
    Rainfall_mm=("Rainfall_mm", "sum"),
    observed_days=("Rainfall_mm", "count"),
  )
  expected_days = totals["Year"].map(lambda year: 366 if isleap(year) else 365)
  yearly = totals.loc[totals["observed_days"].eq(expected_days)].copy()
  # Existing downstream schema requires a district label. These are state
  # aggregates, not district measurements.
  yearly["District"] = yearly["State"]
  yearly = yearly[["Year", "State", "District", "Rainfall_mm"]].sort_values("Year")

  return yearly


def compute_district_risks(df: pd.DataFrame) -> List[DistrictRisk]:
  risks: List[DistrictRisk] = []
  grouped = df.sort_values("Year").groupby(["State", "District"])

  raw_scores: List[Tuple[float, DistrictRisk]] = []

  for (state, district), group in grouped:
    group = group.sort_values("Year")
    baseline = group["Rainfall_mm"].shift(1).rolling(window=10, min_periods=10).mean()
    # One annual total per year is guaranteed by the loader. Require the
    # immediately preceding ten calendar years and a nonzero denominator.
    consecutive = group["Year"].diff().eq(1).rolling(window=10, min_periods=10).sum().eq(10)
    group["rolling_avg"] = baseline.where(consecutive & baseline.gt(0))
    group["is_drought"] = (
      group["rolling_avg"].notna()
      & (group["Rainfall_mm"] < DROUGHT_THRESHOLD * group["rolling_avg"])
    )

    for idx, row in group.iterrows():
      if pd.isna(row["rolling_avg"]) or row["rolling_avg"] <= 0:
        continue

      past = group[(group["Year"] < row["Year"]) & group["rolling_avg"].notna()]
      if past.empty:
        historical_freq = 0.0
      else:
        historical_freq = past["is_drought"].mean() * 100.0

      rainfall_deficit_pct = max(
        0.0, (row["rolling_avg"] - row["Rainfall_mm"]) / row["rolling_avg"] * 100.0
      )
      score = compute_risk_score(rainfall_deficit_pct, historical_freq)
      drought_condition = bool(row["is_drought"])
      dr = DistrictRisk(
        state=str(state),
        district=str(district),
        year=int(row["Year"]),
        current_rainfall_mm=float(row["Rainfall_mm"]),
        rolling_avg_mm=float(row["rolling_avg"]),
        drought_condition=drought_condition,
        rainfall_deficit_pct=float(rainfall_deficit_pct),
        historical_drought_frequency=float(historical_freq),
        risk_score=score,
      )
      raw_scores.append((score, dr))

  if not raw_scores:
    return []

  scores_only = [s for s, _ in raw_scores]
  min_score, max_score = min(scores_only), max(scores_only)

  for score, dr in raw_scores:
    normalized = normalize_score(score, min_score, max_score)
    dr.risk_score = normalized
    risks.append(dr)

  return risks


def _check_simulation_logs() -> None:
  read_json_records(DROUGHT_ALERTS_LOG_PATH)
  read_json_records(PAYOUTS_LOG_PATH)


def evaluate_and_trigger(risks: List[DistrictRisk]) -> Dict[str, List[dict]]:
  # Verify both existing logs before any writes in this process. This is
  # not a cross-file transaction; a failure between writes may be partial.
  with simulation_log_guard():
    _check_simulation_logs()
    return _evaluate_and_trigger(risks)


def _evaluate_and_trigger(risks: List[DistrictRisk]) -> Dict[str, List[dict]]:
  drought_records: List[dict] = []
  payout_records: List[dict] = []

  latest_by_district: Dict[Tuple[str, str], DistrictRisk] = {}
  for dr in risks:
    key = (dr.state, dr.district)
    if key not in latest_by_district or dr.year > latest_by_district[key].year:
      latest_by_district[key] = dr

  for dr in latest_by_district.values():
    if not dr.drought_condition:
      continue

    record = {
      "district": dr.district,
      "state": dr.state,
      "risk_score": round(dr.risk_score, 2),
      "rainfall_deficit": f"{round(dr.rainfall_deficit_pct)}%",
      "year": dr.year,
    }

    if dr.risk_score > RISK_TRIGGER_THRESHOLD:
      append_json_record(DROUGHT_ALERTS_LOG_PATH, record)
      farmer_id = f"{dr.state}_{dr.district}_{dr.year}".replace(" ", "_")
      payout = record_payout(farmer_id=farmer_id, district=dr.district)
      payout_records.append(payout)
      drought_records.append(record)

  logger.info(
    "Processed %d districts. Drought alerts: %d, Payouts: %d",
    len(latest_by_district),
    len(drought_records),
    len(payout_records),
  )
  return {"drought_alerts": drought_records, "payouts": payout_records}


def run_monitor() -> Dict[str, List[dict]]:
  # Fail before reading rainfall data or evaluating any simulated records
  # when either existing log is unavailable; evaluate_and_trigger rechecks.
  with simulation_log_guard():
    _check_simulation_logs()
  df = load_rainfall_data()
  logger.info("Loaded rainfall data with %d records.", len(df))
  risks = compute_district_risks(df)
  logger.info("Computed risk for %d district-year pairs.", len(risks))
  result = evaluate_and_trigger(risks)
  return result


if __name__ == "__main__":
  summary = run_monitor()
  logger.info("Run summary: %s", summary)

