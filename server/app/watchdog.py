"""User-scoped local scheduled operations. No customer details in status files."""
import json
import os
import tempfile
from datetime import datetime, timezone

import requests

from . import backup, monitoring


def check():
    status = {"checked":datetime.now(timezone.utc).isoformat(),"alerts":[]}
    try:
        backup.create(backup.ROOT)
        status["backup_age_seconds"] = backup.age(backup.ROOT)
    except Exception:
        status["alerts"].append("backup_failed")
    try:
        with requests.Session() as session:
            session.trust_env = False
            response = session.get("http://127.0.0.1:3848/ready",timeout=5,allow_redirects=False)
            if response.status_code!=200 or not response.json().get("ok"):
                status["alerts"].append("database_not_ready")
            response = session.get("http://127.0.0.1:3848/metrics",timeout=5,allow_redirects=False,
                                   headers={"Authorization":"Bearer "+monitoring.token()})
            if response.status_code != 200:
                raise ValueError
            counters = {line.split()[0]:float(line.split()[1]) for line in response.text.splitlines()
                        if line.startswith("folio_")}
            status["metrics"] = counters
            if counters.get("folio_backup_overdue"):
                status["alerts"].append("backup_overdue")
    except Exception:
        status["alerts"].append("api_unavailable")
    return status


def run():
    path = backup.ROOT.parent/"status.json"
    path.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
    status = check()
    if path.exists():
        try:
            previous = json.loads(path.read_text()).get("metrics",{})
            if status.get("metrics",{}).get("folio_http_5xx_total",0)>previous.get("folio_http_5xx_total",0):
                status["alerts"].append("server_errors")
        except (ValueError,OSError):
            status["alerts"].append("previous_status_unreadable")
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False,mode="w") as out:
        json.dump(status,out,indent=2)
    os.replace(out.name,path)
    return status


if __name__ == "__main__":
    result = run()
    if result["alerts"]:
        raise SystemExit(1)
