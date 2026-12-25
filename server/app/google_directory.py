"""Operator-only Google Group import. Preview by default, no Google writes."""
import argparse
from urllib.parse import quote

from google.auth.transport.requests import AuthorizedSession
from google.oauth2 import service_account

from . import directory, scim, store

SCOPE = "https://www.googleapis.com/auth/admin.directory.group.member.readonly"


def members(session, group):
    url = "https://admin.googleapis.com/admin/directory/v1/groups/" + quote(group,safe="") + "/members"
    params = {"maxResults":200, "includeDerivedMembership":"false"}
    seen = set()
    result = []
    while True:
        response = session.get(url,params=params,timeout=15,allow_redirects=False)
        response.raise_for_status()
        page = response.json()
        if page.get("kind") != "admin#directory#members":
            raise ValueError("Invalid group response")
        result.extend(page.get("members",[]))
        token = page.get("nextPageToken")
        if not token:
            return result
        if token in seen:
            raise ValueError("Repeated directory page")
        seen.add(token)
        params["pageToken"] = token


def reconcile(wid, group, roster, apply=False):
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE" if apply else "BEGIN")
        cfg = directory.enabled(db,wid)
        if cfg["issuer"] != "https://accounts.google.com" or cfg.get("group_id") != group:
            raise ValueError("Google group is not configured for this workspace")
        prefix = "google:"+group+":"
        existing = {r["external_id"]:r for r in db.execute(scim.SELECT,(wid,))
                    if (r["external_id"] or "").startswith(prefix)}
        wanted = {}
        for member in roster:
            if member.get("type") != "USER":
                continue
            email = member["email"].lower()
            if email.rsplit("@",1)[-1] != cfg["domain"]:
                continue
            if member.get("status") not in ("ACTIVE","SUSPENDED","ARCHIVED"):
                raise ValueError("Unrecognized member status")
            if member["status"]=="ACTIVE":
                wanted[prefix+member["id"]] = email
        changes = []
        for key,row in existing.items():
            if key in wanted and wanted[key] != row["email"]:
                raise ValueError("Review a changed directory email before applying")
            if bool(row["active"]) != (key in wanted):
                changes.append(("PUT",row["uid"],{"active":key in wanted}))
        for key,email in wanted.items():
            if key not in existing:
                if db.execute("SELECT 1 FROM users WHERE email=?",(email,)).fetchone():
                    raise ValueError("Existing Folio identity needs manual review")
                changes.append(("POST",None,dict(userName=email,externalId=key)))
        if apply:
            for method, uid, body in changes:
                scim.write(db,wid,method,uid,body)
        return dict(applied=apply,creates=sum(m=="POST" for m,_,_ in changes),
                    reactivations=sum(b.get("active") is True for _,_,b in changes),
                    deactivations=sum(b.get("active") is False for _,_,b in changes))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("workspace")
    parser.add_argument("--apply",action="store_true")
    args = parser.parse_args()
    with store.connect() as connection:
        config = directory.enabled(connection,args.workspace)
    credentials = service_account.Credentials.from_service_account_file(
        config["credentials_path"], scopes=[SCOPE], subject=config["delegated_admin"])
    with AuthorizedSession(credentials) as client:
        users = members(client, config["group_id"])
    print(reconcile(args.workspace,config["group_id"],users,args.apply))
