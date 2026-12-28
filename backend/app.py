import os
from pathlib import Path
from threading import Lock
from typing import Any, Dict, List

from fastapi import APIRouter, Depends, FastAPI, File, HTTPException, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse

from . import predict
from .admin_access import require_admin
from .inference_errors import InvalidCropImage, PredictionUnavailable
from .insurance import config as insurance_config
from .insurance import rainfall_monitor
from .upload_boundary import CropUploadBoundary
from .simulation_log import SimulationLogUnavailable, read_json_records
from .utils import setup_logging


logger = setup_logging("agrishield.api")

app = FastAPI(title="AgriShield AI - Crop Disease API")
admin = APIRouter(prefix="/admin", dependencies=[Depends(require_admin)])

allowed_origins = [
  origin.strip()
  for origin in os.environ.get(
    "AGRISHIELD_CORS_ORIGINS", "http://localhost:8000,http://127.0.0.1:8000"
  ).split(",")
  if origin.strip() and origin.strip() != "*"
]

app.add_middleware(CropUploadBoundary)
# CORS must wrap the upload response so browser clients can read a 413.
app.add_middleware(
  CORSMiddleware,
  allow_origins=allowed_origins,
  allow_credentials=False,
  allow_methods=["GET", "POST"],
  allow_headers=["Content-Type"],
  expose_headers=["Retry-After"],
)


@app.get("/health")
async def health() -> Dict[str, Any]:
  model_loaded = False
  try:
    from . import predict as pred_module
    model_loaded = pred_module._MODEL is not None
  except Exception:
    pass
  return {
    "status": "healthy",
    "model_loaded": model_loaded,
    "supported_crops": ["Tomato", "Potato", "Pepper"],
    "version": "2.0.0"
  }


@app.get("/ready/model")
async def model_readiness() -> JSONResponse:
  """Report this worker's validated, cached model pair without loading it."""
  ready = predict._MODEL is not None and predict._CLASS_NAMES is not None
  return JSONResponse(
    status_code=200 if ready else 503,
    content={"status": "ready" if ready else "not_loaded"},
    headers={"Cache-Control": "no-store"},
  )


MAX_CROP_UPLOAD_BYTES = 10 * 1024 * 1024
_prediction_slot = Lock()


class _PredictionBusy(Exception):
  pass


def _predict_in_worker(contents: bytes) -> Dict[str, Any]:
  # Keep the permit in the worker until native inference is actually done.
  if not _prediction_slot.acquire(blocking=False):
    raise _PredictionBusy
  try:
    return predict.predict_image(image_bytes=contents)
  finally:
    _prediction_slot.release()


async def _read_crop_upload(file: UploadFile) -> bytes:
  """Preserve the image limit within the separate complete-request cap."""
  contents = await file.read(MAX_CROP_UPLOAD_BYTES + 1)
  if len(contents) > MAX_CROP_UPLOAD_BYTES:
    raise HTTPException(status_code=413, detail="Crop images must be at most 10 MiB.")
  return contents


@app.post("/predict/enhanced")
async def predict_enhanced(file: UploadFile = File(...)) -> JSONResponse:
  """Enhanced prediction endpoint with confidence threshold metadata."""
  if not file.content_type or not file.content_type.startswith("image/"):
    raise HTTPException(
      status_code=status.HTTP_400_BAD_REQUEST,
      detail="Uploaded file must be an image.",
    )

  contents = await _read_crop_upload(file)
  try:
    result = await run_in_threadpool(_predict_in_worker, contents)
    confidence = result.get("confidence", 0)
    result["confidence_percent"] = round(confidence * 100, 1)
    result["use_ml"] = confidence >= 0.40
    result["requires_vision_fallback"] = confidence < 0.40
    return JSONResponse(content=result)
  except InvalidCropImage as exc:
    raise HTTPException(status_code=400, detail="Provide a readable JPG or PNG image.") from exc
  except _PredictionBusy as exc:
    raise HTTPException(
      status_code=503, detail="Crop prediction busy. Please retry.", headers={"Retry-After": "2"}
    ) from exc
  except PredictionUnavailable as exc:
    logger.warning("crop_prediction outcome=unavailable route=enhanced")
    raise HTTPException(status_code=503, detail="Crop prediction unavailable.") from exc
  except Exception as exc:
    logger.error("crop_prediction outcome=internal_error route=enhanced")
    raise HTTPException(
      status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
      detail="Prediction failed.",
    ) from exc


@app.post("/predict")
async def predict_endpoint(file: UploadFile = File(...)) -> JSONResponse:
  if not file.content_type or not file.content_type.startswith("image/"):
    raise HTTPException(
      status_code=status.HTTP_400_BAD_REQUEST,
      detail="Uploaded file must be an image.",
    )

  contents = await _read_crop_upload(file)
  try:
    result = await run_in_threadpool(_predict_in_worker, contents)
    return JSONResponse(content=result)
  except InvalidCropImage as exc:
    raise HTTPException(status_code=400, detail="Provide a readable JPG or PNG image.") from exc
  except _PredictionBusy as exc:
    raise HTTPException(
      status_code=503, detail="Crop prediction busy. Please retry.", headers={"Retry-After": "2"}
    ) from exc
  except PredictionUnavailable as exc:
    logger.warning("crop_prediction outcome=unavailable route=standard")
    raise HTTPException(status_code=503, detail="Crop prediction unavailable.") from exc
  except Exception as exc:  # noqa: BLE001
    logger.error("crop_prediction outcome=internal_error route=standard")
    raise HTTPException(
      status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
      detail="Prediction failed.",
    ) from exc


def _simulation_unavailable() -> HTTPException:
  return HTTPException(
    status_code=503, detail="Simulation records unavailable. Operator review required.",
    headers={"Cache-Control": "no-store"},
  )


def _read_json_log(path: Path) -> List[Dict[str, Any]]:
  try:
    return read_json_records(path)
  except SimulationLogUnavailable as exc:
    logger.warning("simulation_log outcome=unavailable route=read")
    raise _simulation_unavailable() from exc


@admin.get("/droughts")
async def get_droughts() -> Dict[str, Any]:
  data = _read_json_log(insurance_config.DROUGHT_ALERTS_LOG_PATH)
  return {"count": len(data), "items": data}


@admin.get("/payouts")
async def get_payouts() -> Dict[str, Any]:
  data = _read_json_log(insurance_config.PAYOUTS_LOG_PATH)
  return {"count": len(data), "items": data}


@admin.get("/risk/{district}")
async def get_risk_for_district(district: str) -> Dict[str, Any]:
  droughts = _read_json_log(insurance_config.DROUGHT_ALERTS_LOG_PATH)
  if any(not isinstance(d.get("district"), str) or type(d.get("year")) is not int for d in droughts):
    logger.warning("simulation_log outcome=unavailable route=risk")
    raise _simulation_unavailable()
  filtered = [
    d for d in droughts if d.get("district", "").lower() == district.lower()
  ]
  if not filtered:
    raise HTTPException(
      status_code=status.HTTP_404_NOT_FOUND,
      detail=f"No drought records found for district '{district}'.",
    )
  latest = max(filtered, key=lambda d: d.get("year", 0))
  return {"latest": latest, "history": filtered}


@admin.post("/run-rainfall-monitor")
async def run_rainfall_monitor() -> Dict[str, Any]:
  try:
    result = rainfall_monitor.run_monitor()
    return result
  except SimulationLogUnavailable as exc:
    logger.warning("simulation_log outcome=unavailable route=monitor")
    raise _simulation_unavailable() from exc
  except Exception as exc:  # noqa: BLE001
    logger.error("simulation_monitor outcome=internal_error")
    raise HTTPException(
      status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
      detail="Rainfall monitor execution failed.",
    ) from exc


app.include_router(admin)
