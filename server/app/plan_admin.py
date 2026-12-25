"""Run locally on the trusted API host with python3 -m app.plan_admin."""
import argparse
import json
import os
import pwd

from fastapi import HTTPException
from . import administration, store


def main():
    parser = argparse.ArgumentParser(description="Folio organization plan requests")
    actions = parser.add_subparsers(dest="action",required=True)
    actions.add_parser("list")
    for name in ("review","approve","reject"):
        actions.add_parser(name).add_argument("request_id")
    args = parser.parse_args()
    actor = "operator:" + pwd.getpwuid(os.geteuid()).pw_name
    with store.connect() as db:
        if args.action == "list":
            return [dict(row) for row in db.execute("""SELECT r.id,r.org,o.name,r.original,r.target,r.created
                FROM plan_requests r JOIN organizations o ON o.id=r.org
                WHERE r.status='pending' ORDER BY r.created""")]
        if args.action == "review":
            row = db.execute("SELECT * FROM plan_requests WHERE id=? AND status='pending'",(args.request_id,)).fetchone()
            if not row:
                raise HTTPException(404,"No matching pending request.")
            review = administration.preview(db,row["org"],row["requester"])
            return dict(org=row["org"],requester=row["requester"],review=review,
                        stale=administration.snapshot(review)!=row["impact"])
        db.execute("BEGIN IMMEDIATE")
        return administration.decide(db,args.request_id,"approved" if args.action=="approve" else "rejected",actor)


if __name__ == "__main__":
    try:
        print(json.dumps(main(), indent=2))
    except HTTPException as exc:
        raise SystemExit(exc.detail) from None
