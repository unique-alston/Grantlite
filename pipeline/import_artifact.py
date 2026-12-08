"""Load data/*.json into the database: the artifact export, or a later `scripts/funders.py export`.

  python3 pipeline/import_artifact.py

Safe to re-run: rows are upserted by id. Fields the app does not have a column for are kept
in the `extra` JSON column.
"""
import datetime
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import ROOT, connect  # noqa: E402

COLS = set()
MAP = {  # artifact field -> funders column
    "funder": "funder", "tier": "tier", "aiTier": "ai_tier", "cycle": "cycle", "program": "program",
    "profile": "profile", "grantName": "grant_name", "amount": "amount", "avgGrant": "avg_grant",
    "requirements": "requirements", "description": "description", "owner": "owner",
    "deadlineText": "deadline_text", "deadlineISO": "deadline_iso", "dateStatus": "date_status",
    "submissionDate": "submission_date", "action": "action", "status": "status", "notes": "notes",
    "geoScope": "geo_scope", "inviteOnly": "invite_only", "comparable": "comparable",
    "verifiedOn": "verified_on", "verifiedVia": "verified_via", "onSheet": "on_sheet", "seen": "seen",
    "firstFound": "first_found",
}


def main():
    con = connect()
    d = os.path.join(ROOT, "data")
    global COLS
    COLS = {c[1] for c in con.execute("PRAGMA table_info(funders)")}
    lists = json.load(open(os.path.join(d, "lists.json")))
    for l in lists:
        con.execute("INSERT OR REPLACE INTO lists (id,name,ord,descr,crit) VALUES (?,?,?,?,?)",
                    (l["id"], l.get("name") or "List", l.get("ord") or 0, l.get("descr", l.get("desc", "")), l.get("crit", "")))
    if not any(l["id"] == "l1" for l in lists):
        con.execute("INSERT OR IGNORE INTO lists (id,name,ord) VALUES ('l1','List 1',-1)")

    now = datetime.datetime.now().isoformat(timespec="seconds")
    n = 0
    for r in json.load(open(os.path.join(d, "funders.json"))):
        row = {"id": r["id"], "list_id": r.get("list_id") or r.get("list") or "l1",
               "source": r.get("source") or "artifact", "updated_at": r.get("updated_at") or now}
        extra = {}
        for k, v in r.items():
            if k in ("id", "list", "list_id", "_t", "source", "updated_at"):
                continue
            if k == "extra":
                extra.update(json.loads(v) if isinstance(v, str) and v else (v or {}))
            elif k in COLS:
                row[k] = v
            elif k in MAP:
                if isinstance(v, bool):
                    v = int(v)
                row[MAP[k]] = v
            else:
                extra[k] = v
        row["extra"] = json.dumps(extra) if extra else None
        cols = list(row)
        con.execute("INSERT OR REPLACE INTO funders (%s) VALUES (%s)" % (",".join(cols), ",".join("?" * len(cols))),
                    [row[c] for c in cols])
        n += 1

    m = 0
    for r in json.load(open(os.path.join(d, "removed.json"))):
        lid = r.get("list") or "l1"
        k = r.get("key") or r["id"]
        lid = r.get("list_id") or lid
        con.execute("INSERT OR REPLACE INTO removed (key,list_id,funder_id,funder,removed_on,ein) VALUES (?,?,?,?,?,?)",
                    (k, lid, r.get("funder_id") or r.get("fid") or k.split("__")[-1], r.get("funder", ""),
                     r.get("removed_on") or r.get("at", ""), r.get("ein")))
        m += 1
    con.commit()
    print("lists:", len(lists), "funders:", n, "removed:", m)


if __name__ == "__main__":
    main()
