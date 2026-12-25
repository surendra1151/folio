"""Cloud KMS symmetric wrapping with Application Default Credentials."""
import base64
import os
import re


def enabled():
    return "FOLIO_KMS_KEY" in os.environ


def valid_resource(resource):
    return bool(re.fullmatch(r"projects/[\w-]+/locations/[\w-]+/keyRings/[\w-]+/cryptoKeys/[\w-]+", resource))


def transform(data, aad, *, decrypt=False):
    import google.auth
    from google.auth.transport.requests import AuthorizedSession
    resource = os.environ.get("FOLIO_KMS_KEY", "")
    if not valid_resource(resource):
        raise ValueError("Invalid Cloud KMS key resource")
    credentials, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
    op, source, target = ("decrypt","ciphertext","plaintext") if decrypt else ("encrypt","plaintext","ciphertext")
    payload = {source: base64.b64encode(data).decode(),
               "additionalAuthenticatedData": base64.b64encode(aad).decode()}
    with AuthorizedSession(credentials) as session:
        response = session.post(f"https://cloudkms.googleapis.com/v1/{resource}:{op}",
                                json=payload,timeout=10,allow_redirects=False)
        response.raise_for_status()
        return base64.b64decode(response.json()[target],validate=True)
