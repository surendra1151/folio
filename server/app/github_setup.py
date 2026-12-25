"""One-time loopback-only GitHub App manifest helper for a local Folio operator."""
import html
import json
import os
import re
import secrets
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlsplit

import requests
from google.auth import crypt

from . import github_app, local_auth, vault

HOST = "127.0.0.1:3850"


def manifest():
    return dict(name="Folio Dev " + secrets.token_hex(4), url="https://usefolio.dev",
                redirect_url="http://" + HOST + "/return", callback_urls=[github_app.callback()],
                public=False, hook_attributes={"active": False, "url": "https://usefolio.dev/api/catalog/github/webhook"},
                default_permissions={"actions":"read"})


def save(result):
    if not re.fullmatch(r"[a-zA-Z0-9-]+", result["slug"]) or not result["client_id"] or not result["client_secret"]:
        raise ValueError("Invalid App configuration")
    crypt.RSASigner.from_string(result["pem"].encode())
    credentials = {key:result[key] for key in ("slug","client_id","client_secret","pem")}
    data = vault.seal("local-operator", "github-app", json.dumps(credentials))
    path = github_app.LOCAL_CONFIG
    path.parent.mkdir(exist_ok=True)
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as f:
        f.write(data)


class Setup(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def page(self, body, cookie=None):
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action https://github.com")
        if cookie:
            self.send_header("Set-Cookie", "folio_setup=" + cookie + "; HttpOnly; SameSite=Lax; Path=/return; Max-Age=1800")
        self.end_headers()
        self.wfile.write(("<title>Folio · GitHub setup</title><style>body{font:17px/1.6 system-ui;color:#fafafa;"
            "background:#101014;max-width:580px;margin:12vh auto;padding:24px}a,button{color:#c4b5fd}"
            "button{background:#c4b5fd;color:#19132b;border:0;padding:14px 22px;font:inherit;border-radius:12px}"
            "</style><h1>Folio · GitHub setup</h1>" + body).encode())

    def do_GET(self):
        if self.headers.get("Host") != HOST:
            return self.send_error(403)
        url = urlsplit(self.path)
        if url.path == "/":
            self.server.nonce = secrets.token_urlsafe(32)
            self.server.browser = secrets.token_urlsafe(32)
            value = html.escape(json.dumps(manifest()), quote=True)
            return self.page("<p>Create a private GitHub App with read-only Actions access. Folio will store the App credentials encrypted on this Mac. Webhooks are disabled for loopback development.</p>"
                "<p>After registration, select only <strong>folio-enterprise-demo</strong> when installing.</p>"
                f'<form action="https://github.com/settings/apps/new?state={self.server.nonce}" method="post">'
                f'<input type="hidden" name="manifest" value="{value}"><button>Continue to GitHub</button></form>', self.server.browser)
        args = parse_qs(url.query)
        if (url.path != "/return" or not self.server.nonce or args.get("state") != [self.server.nonce]
                or "folio_setup=" + self.server.browser not in self.headers.get("Cookie","").split("; ")):
            return self.send_error(403)
        self.server.nonce = None
        code = args.get("code", [""])[0]
        if not re.fullmatch("[a-zA-Z0-9_-]+", code):
            return self.send_error(400)
        try:
            response = requests.post("https://api.github.com/app-manifests/" + code + "/conversions",
                                     timeout=20, allow_redirects=False)
            response.raise_for_status()
            result = response.json()
            save(result)
        except (requests.RequestException, ValueError, KeyError, OSError, vault.VaultError):
            return self.page("<p>Registration could not be saved. Check the App settings on GitHub before trying again.</p>")
        self.server.done = True
        self.page(f'<a href="https://github.com/apps/{result["slug"]}/installations/new">Install on GitHub</a>'
                  '<p>Select only folio-enterprise-demo, then open <a href="http://127.0.0.1:3847/sources">Folio Sources</a> and connect surendra1151/folio-enterprise-demo.</p>')


if __name__ == "__main__":
    os.environ["FOLIO_LOCAL_DEV"] = "1"
    local_auth.load()
    if github_app.origin() != "http://127.0.0.1:3847" or github_app.LOCAL_CONFIG.exists() or os.getenv("GITHUB_CLIENT_ID"):
        raise SystemExit("Requires a local development origin and no existing GitHub configuration.")
    vault.wrapping_key(create=True)
    with HTTPServer(("127.0.0.1",3850), Setup) as server:
        server.timeout = 2
        server.done, server.nonce = False, None
        print("Open http://" + HOST + " within 30 minutes.", flush=True)
        until = time.monotonic() + 1800
        while not server.done and time.monotonic() < until:
            server.handle_request()
