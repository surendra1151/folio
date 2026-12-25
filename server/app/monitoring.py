"""Process-local counters. No request paths, identifiers, bodies or credentials."""
import logging
import os
import secrets
import threading
import time
from collections import Counter
from pathlib import Path

from fastapi import HTTPException, Request
from fastapi.responses import PlainTextResponse

from . import backup

COUNTS = Counter()
LOCK = threading.Lock()
START = time.monotonic()
LOG = logging.getLogger("folio.operations")


class Observe:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope,receive,send)
        start = time.monotonic()
        status = 500

        async def record(message):
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            await send(message)

        try:
            await self.app(scope,receive,record)
        finally:
            elapsed = time.monotonic()-start
            with LOCK:
                COUNTS[f"folio_http_{status//100}xx_total"] += 1
                COUNTS["folio_http_seconds_sum"] += elapsed
                COUNTS["folio_http_seconds_count"] += 1
                COUNTS["folio_http_slow_total"] += int(elapsed >= 2)
                COUNTS["folio_http_throttled_total"] += int(status == 429)
            if status >= 500:
                LOG.error("HTTP server error status=%d",status)


def token():
    configured = os.getenv("FOLIO_METRICS_TOKEN")
    if configured is not None:
        return configured
    if os.getenv("FOLIO_LOCAL_DEV")=="1":
        path = Path(__file__).resolve().parents[1]/"data/metrics.token"
        if path.is_file() and not path.stat().st_mode & 0o077:
            return path.read_text().strip()
    return ""


def metrics(request: Request):
    key = token()
    if len(key)<32 or not secrets.compare_digest(request.headers.get("authorization","").encode(),
                                                 ("Bearer "+key).encode()):
        raise HTTPException(404,"Not found")
    with LOCK:
        values = dict(COUNTS)
    values["folio_uptime_seconds"] = int(time.monotonic()-START)
    if os.getenv("FOLIO_LOCAL_DEV")=="1":
        age = backup.age(backup.ROOT)
        values["folio_backup_age_seconds"] = age if age is not None else -1
        values["folio_backup_overdue"] = int(age is None or age>26*3600)
    return PlainTextResponse("".join(f"{k} {v}\n" for k,v in sorted(values.items())),
                             media_type="text/plain; version=0.0.4",headers={"Cache-Control":"no-store"})
