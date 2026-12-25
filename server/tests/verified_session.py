"""Authenticated fixtures for authorization suites. MFA itself runs in test_mfa."""
from app import store, mfa

start = mfa.start


def verified_session(raw):
    start(raw)
    with store.connect() as db:
        db.execute("UPDATE mfa_sessions SET verified=1 WHERE digest=?", (store.secret_hash(raw),))
