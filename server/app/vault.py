"""Versioned envelope encryption. The wrapping key lives outside SQLite."""
import base64
import os
from pathlib import Path

from . import kms

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


class VaultError(RuntimeError):
    pass


def wrapping_key(create=False):
    try:
        encoded = os.getenv("FOLIO_MASTER_KEY")
        if encoded:
            key = base64.b64decode(encoded, validate=True)
        elif os.getenv("FOLIO_LOCAL_DEV") == "1":
            path = Path.home() / ".config/folio/master.key"
            if create and not path.exists():
                path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as f:
                    f.write(os.urandom(32))
            if path.stat().st_mode & 0o077:
                raise VaultError("Restrict local key permissions to 0600.")
            key = path.read_bytes()
        else:
            raise VaultError("Configure FOLIO_MASTER_KEY.")
        if len(key) != 32:
            raise ValueError
        return AESGCM(key)
    except (ValueError, OSError) as exc:
        raise VaultError("Check the Folio master key.") from exc


def wrap(key, aad):
    if kms.enabled():
        try:
            return "gcp." + base64.b64encode(kms.transform(key,aad)).decode()
        except Exception:
            raise VaultError("Cloud key wrapping failed.") from None
    nonce = os.urandom(12)
    return "local." + base64.b64encode(nonce + wrapping_key(True).encrypt(nonce,key,aad)).decode()


def unwrap(envelope, aad):
    try:
        kind, raw = envelope.split(".",1)
        data = base64.b64decode(raw,validate=True)
        if kind == "gcp":
            key = kms.transform(data,aad,decrypt=True)
        elif kind == "local":
            key = wrapping_key().decrypt(data[:12],data[12:],aad)
        else:
            raise ValueError
        if len(key) != 32:
            raise ValueError
        return key
    except Exception:
        raise VaultError("Key unwrapping failed.") from None


def seal(uid, provider, value):
    aad = f"folio:v1:{uid}:{provider}".encode()
    key, nonce = os.urandom(32), os.urandom(12)
    payload = nonce + AESGCM(key).encrypt(nonce, value.encode(), aad)
    return wrap(key,aad) + "." + base64.b64encode(payload).decode()


def reveal(uid, provider, value):
    aad = f"folio:v1:{uid}:{provider}".encode()
    try:
        if "." in value:
            envelope, encoded = value.rsplit(".",1)
            key = unwrap(envelope,aad)
            data = base64.b64decode(encoded,validate=True)
            return AESGCM(key).decrypt(data[:12],data[12:],aad).decode()
        # Read the original envelope until its data key has been rewrapped.
        data = base64.b64decode(value, validate=True)
        key = wrapping_key().decrypt(data[:12], data[24:72], aad)
        return AESGCM(key).decrypt(data[12:24], data[72:], aad).decode()
    except (ValueError, InvalidTag) as exc:
        raise VaultError("Credential verification failed.") from exc


def rewrap(uid, provider, value):
    aad = f"folio:v1:{uid}:{provider}".encode()
    if not kms.enabled():
        raise VaultError("Configure Cloud KMS before rewrapping.")
    if value.startswith("gcp."):
        reveal(uid,provider,value)
        return value
    if value.startswith("local."):
        envelope, payload = value.rsplit(".",1)
        key = unwrap(envelope,aad)
    else:
        data = base64.b64decode(value,validate=True)
        key = wrapping_key().decrypt(data[:12],data[24:72],aad)
        payload = base64.b64encode(data[12:24]+data[72:]).decode()
    result = wrap(key,aad)+"."+payload
    reveal(uid,provider,result)
    return result
