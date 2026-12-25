"""SCIM 2.0 Users subset. One directory credential manages one workspace."""
import re
import sqlite3

from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse, Response

from . import administration, company, directory, google_login, identity, plans, store

USER = "urn:ietf:params:scim:schemas:core:2.0:User"
MESSAGE = "urn:ietf:params:scim:api:messages:2.0:"
MEDIA = "application/scim+json"
SELECT = """SELECT d.uid,d.external_id,d.active,d.issuer,u.email,u.full_name FROM directory_users d
            JOIN users u ON d.uid=u.id WHERE d.workspace=?"""


def resource(row):
    return dict(schemas=[USER], id=row["uid"], userName=row["email"], displayName=row["full_name"],
                active=bool(row["active"]), emails=[dict(value=row["email"],primary=True)],
                meta=dict(resourceType="User",location=google_login.origin()+"/api/catalog/scim/v2/Users/"+row["uid"]),
                **({"externalId":row["external_id"]} if row["external_id"] else {}))


def listing(db, wid, query):
    where, args = SELECT, [wid]
    if query.get("filter"):
        match = re.fullmatch(r'(userName|externalId)\s+eq\s+"([^"]{1,254})"', query["filter"], re.I)
        if not match:
            raise HTTPException(400,"Use userName or externalId equality.")
        email = match[1].lower() == "username"
        where += " AND u.email=?" if email else " AND d.external_id=?"
        args.append(match[2].lower() if email else match[2])
    try:
        start = min(2**31, max(1,int(query.get("startIndex",1))))
        count = min(100,max(0,int(query.get("count",100))))
    except ValueError:
        raise HTTPException(400,"Invalid pagination.") from None
    total = db.execute("SELECT count(*) FROM (" + where + ") AS matches",args).fetchone()[0]
    items = [resource(row) for row in db.execute(where+" ORDER BY d.uid LIMIT ? OFFSET ?",args+[count,start-1])]
    return dict(schemas=[MESSAGE+"ListResponse"],totalResults=total,startIndex=start,
                itemsPerPage=len(items),Resources=items)


def changes(body):
    ops = body.get("Operations")
    if not isinstance(ops,list) or not ops:
        raise HTTPException(400,"Expected PATCH operations.")
    result = {}
    for op in ops:
        if not isinstance(op,dict) or str(op.get("op")).lower() not in ("replace","add"):
            raise HTTPException(400,"Only add and replace are supported.")
        fields = {op["path"]:op.get("value")} if "path" in op and isinstance(op["path"],str) else op.get("value")
        if not isinstance(fields,dict) or not fields.keys() <= {"active","displayName"}:
            raise HTTPException(400,"Only active and displayName can change.")
        result.update(fields)
    return result


def write(db, wid, method, uid, body):
    if method == "DELETE":
        body = {}
    if not isinstance(body,dict):
        raise HTTPException(400,"User object required.")
    cfg = directory.enabled(db,wid)
    if method == "POST":
        email = str(body.get("userName","")).lower().strip()
        if len(email)>120 or not re.fullmatch(r"[a-z0-9._+%'-]+@"+re.escape(cfg["domain"]),email):
            raise HTTPException(400,"Use a verified company email as userName.")
        ext = body.get("externalId")
        if ext is not None and (not isinstance(ext,str) or not 1 <= len(ext) <= 254):
            raise HTTPException(400,"Invalid externalId.")
        uid = store.new_id()
        name = identity.name(body.get("displayName") or email.split("@")[0])
        db.execute("""INSERT INTO users(id,email,password_hash,created_at,full_name,username,verified)
                     VALUES(?,?,'sso',?,?,?,1)""",(uid,email,store.now(),name,"user-"+uid))
        db.execute("INSERT INTO workspaces VALUES(?,'Personal',NULL,?)",(uid,uid))
        db.execute("INSERT INTO directory_users VALUES(?,?,?,?,NULL,0)",(uid,wid,ext,cfg["issuer"]))
        body = {"active":body.get("active",True)}
    row = db.execute(SELECT+" AND d.uid=?",(wid,uid)).fetchone()
    if not row or row["issuer"] != cfg["issuer"]:
        raise HTTPException(404,"Managed user unavailable.")
    if method == "PATCH":
        body = changes(body)
    if method == "DELETE":
        body = {"active":False}
    if (body.get("userName",row["email"]) != row["email"] or
            body.get("externalId",row["external_id"]) != row["external_id"]):
        raise HTTPException(400,"Identity fields are immutable.")
    if "displayName" in body:
        db.execute("UPDATE users SET full_name=? WHERE id=?",(identity.name(body["displayName"]),uid))
    active = body.get("active",bool(row["active"]))
    if not isinstance(active,bool):
        raise HTTPException(400,"Expected boolean active.")
    if active and not row["active"]:
        company.check_admission(db,wid,row["email"],uid,managed_google=cfg["issuer"]=="https://accounts.google.com")
        plans.check_seat(db,wid)
        db.execute("INSERT INTO workspace_members VALUES(?,?,'viewer')",(wid,uid))
    if not active:
        from . import security
        security.event(db, uid, "Directory access disabled · sessions revoked")
        db.execute("DELETE FROM workspace_invites WHERE issuer=? AND workspace=?",(uid,wid))
        db.execute("DELETE FROM workspace_members WHERE uid=? AND workspace=?",(uid,wid))
        db.execute("DELETE FROM oauth_grants WHERE uid=?",(uid,))
        db.execute("DELETE FROM mcp_tokens WHERE user_id=?",(uid,))
        db.execute("DELETE FROM sessions WHERE user_id=?",(uid,))
    db.execute("UPDATE directory_users SET active=? WHERE uid=?",(int(active),uid))
    administration.audit(db,wid,"operator:scim","SCIM "+method,uid+(" active" if active else " inactive"))
    if method == "DELETE":
        db.execute("UPDATE users SET email=? WHERE id=?",("retired-"+uid+"@deleted.invalid",uid))
        db.execute("DELETE FROM directory_users WHERE uid=?",(uid,))
        return Response(status_code=204)
    data = resource(db.execute(SELECT+" AND d.uid=?",(wid,uid)).fetchone())
    return JSONResponse(data,201 if method=="POST" else 200,media_type=MEDIA,headers={"Location":data["meta"]["location"]})


def handle(request: Request, uid, body):
    try:
        auth = request.headers.get("authorization","")
        with store.connect() as db:
            db.execute("BEGIN" if request.method=="GET" else "BEGIN IMMEDIATE")
            token = db.execute("SELECT workspace FROM directory_tokens WHERE digest=?",
                               (store.secret_hash(auth[7:]),)).fetchone() if auth.startswith("Bearer ") else None
            if not token:
                raise HTTPException(401,"Directory authentication required.")
            wid = token[0]
            directory.enabled(db,wid)
            if request.method != "GET":
                return write(db,wid,request.method,uid,body)
            if uid:
                row = db.execute(SELECT+" AND d.uid=?",(wid,uid)).fetchone()
                if not row:
                    raise HTTPException(404,"Managed user unavailable.")
                data = resource(row)
            else:
                data = listing(db,wid,request.query_params)
            return JSONResponse(data,media_type=MEDIA)
    except sqlite3.IntegrityError:
        status, detail = 409, "User or external ID already exists."
    except plans.LimitReached as exc:
        status, detail = 409, str(exc)
    except HTTPException as exc:
        status, detail = exc.status_code, exc.detail
    return JSONResponse(dict(schemas=[MESSAGE+"Error"],status=str(status),detail=detail),status,media_type=MEDIA)
