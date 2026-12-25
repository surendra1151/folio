"""GitHub App authorization and read-only Actions artifact ingestion."""
import base64
import hashlib
import hmac
import logging
import io
import json
import os
import re
import secrets
import time
import zipfile
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import urlencode, urlsplit

import requests
from fastapi import HTTPException
from google.auth import crypt, jwt

from . import automation, plans, store, tenancy, vault
from .administration import audit
from .google_login import origin

API = "https://api.github.com"
MAX = 20_000_000


def callback():
    return origin() + "/api/catalog/github/callback"


LOCAL_CONFIG = Path(__file__).resolve().parents[1] / "data" / "github-app.enc"


def credentials():
    if os.getenv("FOLIO_LOCAL_DEV") == "1" and not os.getenv("GITHUB_CLIENT_ID") and LOCAL_CONFIG.is_file():
        return json.loads(vault.reveal("local-operator", "github-app", LOCAL_CONFIG.read_text()))
    path = Path(os.getenv("GITHUB_PRIVATE_KEY_PATH", ""))
    return dict(slug=os.getenv("GITHUB_APP_SLUG", ""), client_id=os.getenv("GITHUB_CLIENT_ID"),
                client_secret=os.getenv("GITHUB_CLIENT_SECRET"), pem=path.read_text() if path.is_file() else "")


def configured():
    config = credentials()
    return bool(re.fullmatch(r"[a-zA-Z0-9-]+", config["slug"]) and all(config.values()) and
                (origin().startswith("https://") or origin() in ("http://localhost:3847", "http://127.0.0.1:3847")))


@contextmanager
def access(uid, target, *, write=False, manage=False, importing=False):
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        space = tenancy.resolve(db, uid, target)
        if manage and space["role"] not in ("owner", "admin"):
            raise HTTPException(403, "Workspace administrator required.")
        if importing:
            plans.require_feature(db, space["id"], "imports")
        yield db, space


def listing(uid, target):
    with access(uid, target) as (db, space):
        rows = db.execute("""SELECT id,repo,branch,synced,last_run AS lastRun FROM github_sources
            WHERE workspace=? ORDER BY repo,branch""", (space["id"],))
        return dict(polling=polling_enabled(), webhooks=bool(os.getenv("GITHUB_WEBHOOK_SECRET")), ready=configured(), callback=callback(), sources=list(map(dict, rows)),
                    slug=credentials()["slug"] if configured() else None,
                    admin=space["role"] in ("admin", "owner"),
                    enabled=plans.describe(db, space["id"])["features"]["imports"])


def start(uid, target, repo, branch):
    if not configured():
        raise HTTPException(503, "Configure the GitHub App first.")
    if not re.fullmatch(r"[A-Za-z0-9-]{1,39}/[A-Za-z0-9_.-]{1,100}", repo) or repo.split("/")[1] in (".", ".."):
        raise HTTPException(400, "Enter owner/repository.")
    if not re.fullmatch(r"[A-Za-z0-9._/-]{0,200}", branch):
        raise HTTPException(400, "Invalid branch.")
    state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
    with access(uid, target, write=True, manage=True, importing=True) as (db, space):
        db.execute("DELETE FROM github_pending WHERE expires<=?", (int(time.time()),))
        db.execute("INSERT INTO github_pending VALUES(?,?,?,?,?,?,?)",
                   (store.secret_hash(state), uid, space["id"], repo, branch, verifier, int(time.time()) + 600))
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    return {"url": "https://github.com/login/oauth/authorize?" + urlencode(dict(
        client_id=credentials()["client_id"], redirect_uri=callback(), state=state,
        code_challenge=challenge, code_challenge_method="S256"))}


@contextmanager
def provider_errors():
    try:
        yield
    except (requests.RequestException, ValueError, KeyError, TypeError, OSError, zipfile.BadZipFile,
            RuntimeError, RecursionError) as exc:
        raise HTTPException(502, "GitHub sync failed. Check App permissions, workflow and report format.") from exc


def api(path, token, payload=None, params=None):
    response = requests.request("GET" if payload is None else "POST", API + path,
        headers={"Authorization": "Bearer " + token, "Accept": "application/vnd.github+json"},
        json=payload, params=params, timeout=15, allow_redirects=False)
    if response.status_code not in (200, 201):
        raise HTTPException(502, "GitHub could not access this resource. Check the installation and workflow.")
    return response.json()


def app_token():
    now = int(time.time())
    signer = crypt.RSASigner.from_string(credentials()["pem"].encode())
    return jwt.encode(signer, dict(iat=now-60, exp=now+480, iss=credentials()["client_id"])).decode()


def finish(uid, state, code):
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT * FROM github_pending WHERE state=? AND uid=? AND expires>?",
                         (store.secret_hash(state), uid, int(time.time()))).fetchone()
        if not row:
            raise HTTPException(400, "Authorization expired.")
        db.execute("DELETE FROM github_pending WHERE state=?", (row["state"],))
    with provider_errors():
        response = requests.post("https://github.com/login/oauth/access_token",
            data=dict(client_id=credentials()["client_id"], client_secret=credentials()["client_secret"],
                      code=code, redirect_uri=callback(), code_verifier=row["verifier"]),
            headers={"Accept": "application/json"}, timeout=15, allow_redirects=False)
        response.raise_for_status()
        repo = row["repo"]
        info = api("/repos/" + repo, response.json()["access_token"])
        if info["full_name"].lower() != repo.lower() or not info.get("permissions", {}).get("admin"):
            raise HTTPException(403, "Authorize with a repository administrator account.")
        installation = api("/repos/" + repo + "/installation", app_token())
        if installation.get("suspended_at"):
            raise HTTPException(403, "Installation suspended.")
        with access(uid, row["workspace"], write=True, manage=True, importing=True) as (db, space):
            db.execute("""INSERT INTO github_sources(id,workspace,repo,repo_id,installation,branch,connected,connected_by)
                VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(workspace,repo_id,branch) DO UPDATE SET
                connected_by=excluded.connected_by,id=excluded.id,installation=excluded.installation,repo=excluded.repo,connected=excluded.connected,
                inventory=NULL,last_run=NULL,synced=NULL""",
                (store.new_id(), space["id"], info["full_name"], info["id"], installation["id"], row["branch"], store.now(), uid))
            audit(db, space["id"], uid, "GitHub connected", repo)


def download(repo, artifact, token):
    response = requests.get(f"{API}/repos/{repo}/actions/artifacts/{int(artifact)}/zip",
        headers={"Authorization": "Bearer " + token}, allow_redirects=False, timeout=15)
    if response.status_code != 302:
        raise ValueError("Artifact unavailable")
    url = response.headers["Location"]
    host = urlsplit(url)
    if host.scheme != "https" or not (host.hostname or "").endswith((".blob.core.windows.net", ".actions.githubusercontent.com", ".githubusercontent.com")):
        raise ValueError("Unexpected storage host")
    data = io.BytesIO()
    with requests.get(url, stream=True, timeout=20, allow_redirects=False) as stream:
        if stream.status_code != 200:
            raise ValueError("Download failed")
        for chunk in stream.iter_content(65536):
            if data.tell() + len(chunk) > MAX:
                raise ValueError("Artifact too large")
            data.write(chunk)
    return data


def read_artifact(data, repo):
    with zipfile.ZipFile(data) as archive:
        def read(name, size):
            if archive.namelist().count(name) != 1 or archive.getinfo(name).file_size > size:
                raise ValueError("Invalid artifact")
            return archive.read(name)
        report = automation.Report.model_validate_json(read("report.json", 4_000_000))
        inventory = json.loads(read("inventory.json", 16_000_000))
        if (report.repository.lower() != repo.lower() or not isinstance(inventory, dict)
                or inventory.get("schemaVersion") != 1 or inventory.get("sourceFiles") != report.files
                or not all(isinstance(inventory.get(key), list) for key in ("components","systems","warnings","unresolved"))):
            raise ValueError("Inconsistent scan")
        return report, json.dumps(inventory, allow_nan=False)


def source(db, wid, sid):
    row = db.execute("SELECT * FROM github_sources WHERE workspace=? AND id=?", (wid, sid)).fetchone()
    if not row:
        raise HTTPException(404, "Source unavailable.")
    return row


def sync(uid, target, sid):
    with access(uid, target, manage=True, importing=True) as (db, space):
        wid = space["id"]
        row = source(db, wid, sid)
    repo = row["repo"]
    with provider_errors():
        token = api(f'/app/installations/{row["installation"]}/access_tokens', app_token(),
                    {"repository_ids":[row["repo_id"]], "permissions":{"actions":"read"}})["token"]
        query = {"status":"success", "per_page":10}
        if row["branch"]:
            query["branch"] = row["branch"]
        runs = api(f"/repos/{repo}/actions/workflows/folio.yml/runs", token, params=query)["workflow_runs"]
        pending = [r for r in runs if r["id"] > (row["last_run"] or 0)
                   and r["repository"]["id"] == row["repo_id"] and r["event"] in ("pull_request","push","workflow_dispatch")]
        if not pending and not row["last_run"]:
            raise HTTPException(409, "No successful Folio run found for this branch.")
        imported = 0
        for run in sorted(pending, key=lambda r: r["id"]):
            rid = int(run["id"])
            artifacts = api(f"/repos/{repo}/actions/runs/{rid}/artifacts", token)["artifacts"]
            artifact = next((a for a in artifacts if a["name"] == "folio-reports" and not a["expired"]), None)
            if not artifact:
                continue
            report, inventory = read_artifact(download(repo, artifact["id"], token), repo)
            if report.comparison != (run["event"] == "pull_request"):
                raise ValueError("Workflow event mismatch")
            if not report.comparison and report.revision != run["head_sha"]:
                raise ValueError("Commit mismatch")
            with access(uid, wid, write=True, manage=True, importing=True) as (db, _):
                current = source(db, wid, sid)
                if (current["last_run"] or 0) >= rid:
                    continue
                if not db.execute("SELECT 1 FROM github_imports WHERE workspace=? AND repo_id=? AND run=?",
                                  (wid, row["repo_id"], rid)).fetchone():
                    mid = automation.save_report(db, wid, uid, report)
                    db.execute("INSERT INTO github_imports VALUES(?,?,?,?)", (wid, row["repo_id"], rid, mid))
                    imported += 1
                db.execute("UPDATE github_sources SET inventory=?,last_run=?,synced=? WHERE id=?",
                           (inventory, rid, store.now(), sid))
        if pending and not imported:
            with store.connect() as db:
                if not source(db, wid, sid)["last_run"]:
                    raise HTTPException(409, "No available folio-reports artifact. Run the workflow again.")
        return {"imported": imported}


def manage(uid, target, sid, remove=False):
    with access(uid, target, write=remove, manage=remove) as (db, space):
        row = source(db, space["id"], sid)
        if remove:
            db.execute("DELETE FROM github_sources WHERE id=?", (sid,))
            audit(db, space["id"], uid, "GitHub disconnected", row["repo"])
            return {"ok":True}
        if not row["inventory"]:
            raise HTTPException(409, "Sync this repository first.")
        return {"scan":row["inventory"]}


def deliveries(raw, signature, event):
    secret = os.getenv("GITHUB_WEBHOOK_SECRET")
    if not secret or not hmac.compare_digest(
            ("sha256=" + hmac.new(secret.encode(), raw, "sha256").hexdigest()).encode(), signature.encode()):
        raise HTTPException(403, "Invalid GitHub signature.")
    if event != "workflow_run":
        return []
    try:
        payload = json.loads(raw)
        run = payload["workflow_run"]
        if (payload["action"] != "completed" or run["conclusion"] != "success"
                or run["path"] != ".github/workflows/folio.yml"):
            return []
        args = (int(payload["repository"]["id"]), int(payload["installation"]["id"]),
                run["head_branch"], int(run["id"]))
        if not isinstance(args[2], str):
            return []
    except (TypeError, ValueError, KeyError, OverflowError, RecursionError) as exc:
        raise HTTPException(400, "Invalid workflow payload.") from exc
    with store.connect() as db:
        return [tuple(r) for r in db.execute("""SELECT connected_by,workspace,id FROM github_sources
            WHERE repo_id=? AND installation=? AND (branch='' OR branch=?) AND coalesce(last_run,0)<?""", args)]


def sync_delivery(uid, wid, sid):
    try:
        sync(uid, wid, sid)
    except HTTPException as exc:
        logging.getLogger(__name__).warning("GitHub sync failed for source %s (%d)", sid, exc.status_code)


def polling_enabled():
    return (os.getenv("FOLIO_GITHUB_POLL", os.getenv("FOLIO_LOCAL_DEV")) == "1"
            and not os.getenv("GITHUB_WEBHOOK_SECRET"))


def poll_once():
    if not configured():
        return
    with store.connect() as db:
        jobs = db.execute("SELECT connected_by,workspace,id FROM github_sources").fetchall()
    for job in jobs:
        try:
            sync_delivery(*job)
        except Exception:
            logging.getLogger(__name__).warning("Automatic sync failed for source %s", job["id"])


async def poll_forever():
    import asyncio
    while True:
        try:
            await asyncio.to_thread(poll_once)
        except Exception:
            logging.getLogger(__name__).warning("GitHub polling unavailable, retrying in five minutes")
        await asyncio.sleep(300)
