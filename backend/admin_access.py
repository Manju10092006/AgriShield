"""Server-side access boundary for internal AgriShield operations."""

import os
import re
from hmac import compare_digest
from typing import Annotated

from fastapi import HTTPException, Response, Security, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

_bearer = HTTPBearer(auto_error=False, scheme_name="AgriShieldOperator")
_token_format = re.compile(r"[A-Za-z0-9_-]{43,128}")


async def require_admin(
  response: Response,
  credentials: Annotated[HTTPAuthorizationCredentials | None, Security(_bearer)],
) -> None:
  configured = os.environ.get("AGRISHIELD_ADMIN_TOKEN", "")
  if not _token_format.fullmatch(configured):
    raise HTTPException(
      status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
      detail="Operator access is not configured.",
      headers={"Cache-Control": "no-store"},
    )

  supplied = credentials.credentials if credentials else ""
  if not _token_format.fullmatch(supplied) or not compare_digest(supplied, configured):
    raise HTTPException(
      status_code=status.HTTP_401_UNAUTHORIZED,
      detail="Operator authorization required.",
      headers={"WWW-Authenticate": "Bearer", "Cache-Control": "no-store"},
    )
  response.headers["Cache-Control"] = "no-store"
