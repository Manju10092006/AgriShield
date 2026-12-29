"""Bound crop request bodies before handing them to multipart parsing."""
from tempfile import SpooledTemporaryFile

from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse

MAX_CROP_REQUEST_BYTES = 11 * 1024 * 1024
CROP_UPLOAD_PATHS = {"/predict", "/predict/", "/predict/enhanced", "/predict/enhanced/"}


class CropUploadBoundary:
  def __init__(self, app):
    self.app = app

  async def __call__(self, scope, receive, send):
    if (scope["type"] != "http" or scope["method"] != "POST"
        or scope["path"] not in CROP_UPLOAD_PATHS):
      return await self.app(scope, receive, send)

    async def reject():
      response = JSONResponse({"detail": "Crop upload request is too large."}, status_code=413)
      await response(scope, receive, send)

    lengths = [value for name, value in scope["headers"] if name.lower() == b"content-length"]
    if len(lengths) == 1 and lengths[0].isdigit():
      # Normalize leading zeroes and compare as strings to avoid unbounded int parsing.
      value = lengths[0].lstrip(b"0") or b"0"
      limit = str(MAX_CROP_REQUEST_BYTES).encode("ascii")
      if (len(value), value) > (len(limit), limit):
        return await reject()

    with SpooledTemporaryFile(max_size=256 * 1024) as buffered:
      total = 0
      while True:
        message = await receive()
        if message["type"] == "http.disconnect":
          return
        chunk = message.get("body", b"")
        total += len(chunk)
        if total > MAX_CROP_REQUEST_BYTES:
          return await reject()
        if chunk:
          await run_in_threadpool(buffered.write, chunk)
        if not message.get("more_body", False):
          break

      await run_in_threadpool(buffered.seek, 0)
      remaining = total
      finished = False

      async def replay():
        nonlocal remaining, finished
        if finished:
          return await receive()
        block = await run_in_threadpool(buffered.read, min(64 * 1024, remaining))
        remaining -= len(block)
        finished = remaining == 0
        return {"type": "http.request", "body": block, "more_body": not finished}

      return await self.app(scope, replay, send)
