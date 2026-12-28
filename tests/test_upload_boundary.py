import asyncio
import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from backend import upload_boundary
from test_admin_access import app

class UploadBoundaryTests(unittest.TestCase):
  def test_normal_multipart_and_existing_file_validation(self):
    with TestClient(app) as client:
      for path in ("/predict", "/predict/enhanced"):
        self.assertEqual(client.post(path, files={"file": ("sample.txt", b"small", "text/plain")}).status_code, 400)
        self.assertEqual(client.post(path, data={"note": "no file"}).status_code, 422)

  def test_small_fixture_hits_reduced_total_limit_before_multipart_validation(self):
    with TestClient(app) as client, patch.object(upload_boundary, "MAX_CROP_REQUEST_BYTES", 80):
      for path in ("/predict", "/predict/enhanced"):
        response = client.post(path, files={"file": ("sample.txt", b"small", "text/plain")},
                               headers={"Origin": "http://localhost:8000"})
        self.assertEqual(response.status_code, 413)
        self.assertEqual(response.headers["access-control-allow-origin"], "http://localhost:8000")
      self.assertEqual(client.get("/health").status_code, 200)

  def test_streamed_fixture_is_counted_without_a_content_length(self):
    async def submit():
      async def chunks():
        yield b"a" * 24
        yield b"b" * 24
      async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        return await client.post("/predict/enhanced", content=chunks(),
                                 headers={"content-type": "multipart/form-data; boundary=fixture"})
    with patch.object(upload_boundary, "MAX_CROP_REQUEST_BYTES", 40):
      response = asyncio.run(submit())
    self.assertEqual(response.status_code, 413)
    self.assertEqual(response.json(), {"detail": "Crop upload request is too large."})
