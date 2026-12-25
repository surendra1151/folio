"""Run after npm run build with python3 server/test_auth_proxy.py."""
import os
import re
import secrets
import subprocess
import tempfile
import threading
import time
from pathlib import Path
from queue import Queue
from unittest.mock import patch

import requests
import uvicorn
from app import main, store


def exercise(inbox, key):
    url = "http://127.0.0.1:3850/api/catalog/auth/"
    client = requests.Session()
    def post(action, data, status):
        response = client.post(url + action, json=data, timeout=10)
        assert response.status_code == status, (action, response.status_code, status)
        return response

    post("username", {"username":"sample"}, 503)
    client.headers.update({"x-folio-proxy-key":key, "x-folio-client-ip":"invalid"})
    post("username", {"username":"sample"}, 503)
    client.headers["x-folio-client-ip"] = "192.0.2.1"
    for i in range(20):
        client.headers["x-forwarded-for"] = f"192.0.2.{i+1}"
        post("register", {}, 400)
    client.headers["x-folio-client-ip"] = "::ffff:192.0.2.1"
    assert 0 < int(post("register", {}, 429).headers["Retry-After"]) <= 600
    client.headers["x-folio-client-ip"] = "192.0.2.2"
    email = "demo@example.org"
    assert post("email", {"email":email}, 200).json() == {"available":True}
    post("email", {"email":"invalid"}, 400)
    data = dict(email=email, username="demo", fullName="Demo User", password=secrets.token_urlsafe())
    def code(subject):
        message = inbox.get(timeout=3)
        assert message["To"] == email and subject in message["Subject"]
        return re.search(r"\b[0-9]{8}\b", message.get_content()).group()

    data.update(post("register", data, 202).json())
    data["pin"] = code("verify your email")
    post("register", dict(data, pin="invalid"), 400)
    post("register", data, 200)
    assert client.get(url+"me").json()["email"] == email
    assert post("email", {"email":email.upper()}, 200).json() == {"available":False}
    assert inbox.empty()
    post("register", dict(data, username="another", challenge=""), 202)
    assert "existing Folio account" in inbox.get(timeout=3)["Subject"]
    recovery = dict(email=email)
    recovery.update(post("recover", recovery, 202).json())
    recovery.update(pin=code("reset your password"), password=secrets.token_urlsafe())
    post("recover", recovery, 200)
    notice = inbox.get(timeout=3)
    assert notice["To"] == email and notice["Subject"] == "Your Folio password was changed"
    content = notice.get_content()
    assert "UTC" in content and "Forgot password" in content
    assert all(secret not in content for secret in (recovery["pin"], recovery["password"], data["password"]))
    assert client.get(url+"me").status_code == 401
    post("recover", recovery, 400)
    assert inbox.empty()
    post("login", dict(email=email, password=data["password"]), 401)
    post("login", dict(email=email, password=recovery["password"]), 200)
    assert client.get(url+"me").json()["email"] == email
    for action, maximum in (("email", 20), ("login", 40), ("recover", 10)):
        client.headers["x-folio-client-ip"] = "192.0.2.3"
        for _ in range(maximum):
            post(action, {}, 400)
        post(action, {}, 429)
        client.headers["x-folio-client-ip"] = "192.0.2.4"
        post(action, {}, 400)
    print("PASS proxy isolation, Retry-After, verification, duplicate, reset, session revocation and login")


def run():
    key = secrets.token_hex(32)
    inbox = Queue()
    with tempfile.TemporaryDirectory() as tmp, patch.object(store, "DB_PATH", Path(tmp)/"test.db"), \
            patch.dict(os.environ, FOLIO_PROXY_KEY=key, FOLIO_LOCAL_DEV="0",
                       FOLIO_API_URL="http://127.0.0.1:3851", FOLIO_WEB_ORIGIN="http://127.0.0.1:3850",
                       FOLIO_SMTP_HOST="smtp.invalid", FOLIO_SMTP_USER="", FOLIO_SMTP_SECURITY="tls",
                       FOLIO_MAIL_FROM="folio@example.org"), patch("smtplib.SMTP_SSL") as smtp:
        smtp.return_value.__enter__.return_value.send_message.side_effect = inbox.put
        server = uvicorn.Server(uvicorn.Config(main.app, host="127.0.0.1", port=3851, log_level="error", proxy_headers=False))
        thread = threading.Thread(target=server.run, daemon=True)
        thread.start()
        web = subprocess.Popen(["node","node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p","3850"])
        try:
            for _ in range(100):
                if web.poll() is not None or not thread.is_alive():
                    raise RuntimeError("Test servers failed to start")
                if server.started:
                    try:
                        if requests.get("http://127.0.0.1:3850/register", timeout=2).ok:
                            break
                    except requests.ConnectionError:
                        pass
                time.sleep(.1)
            else:
                raise RuntimeError("Test servers timed out")
            exercise(inbox, key)
        finally:
            web.terminate()
            server.should_exit = True
            web.wait(timeout=5)
            thread.join(timeout=5)


if __name__ == "__main__":
    run()
