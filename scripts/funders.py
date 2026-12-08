"""Command-line access to the team's funder lists, used by the verify-funders skill.

  python3 scripts/funders.py show <id> [<id> ...]        # print rows as JSON
  python3 scripts/funders.py unverified [--list ID] [--n 10]
  python3 scripts/funders.py update <id> '<json>'        # merge fields into one row
  python3 scripts/funders.py lists
  python3 scripts/funders.py export                     # write lists, funders and removed to data/*.json (commit these)

`update` never overwrites the team's own work in status, owner or submission_date, and keeps
hand-edited action and profile text unless --force is given.
"""
import datetime
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "pipeline"))
from common import connect  # noqa: E402

FIELDS = {  # accepted keys (artifact-style names are accepted too) -> column
    "tier": "tier", "cycle": "cycle", "program": "program", "profile": "profile", "grant_name": "grant_name",
    "grantName": "grant_name", "amount": "amount", "avg_grant": "avg_grant", "avgGrant": "avg_grant",
    "requirements": "requirements", "description": "description", "deadline_text": "deadline_text",
    "deadlineText": "deadline_text", "deadline_iso": "deadline_iso", "deadlineISO": "deadline_iso",
    "date_status": "date_status", "dateStatus": "date_status", "action": "action", "notes": "notes",
    "geo_scope": "geo_scope", "geoScope": "geo_scope", "invite_only": "invite_only", "inviteOnly": "invite_only",
    "comparable": "comparable", "verified_on": "verified_on", "verifiedOn": "verified_on",
    "verified_via": "verified_via", "verifiedVia": "verified_via", "ein": "ein",
    "status": "status", "owner": "owner", "submission_date": "submission_date",
}
PROTECTED = {"status", "owner", "submission_date"}
HAND_EDITED = {"action", "profile"}
BANNED = ("weak fit", "poor fit", "not a fit", "mismatch", "stretch")


def rows(con, sql, args=()):
    cur = con.execute(sql, args)
    cols = [c[0] for c in cur.description]
    return [dict(zip(cols, r)) for r in cur.fetchall()]


def main(argv):
    con = connect()
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return
    cmd = argv[0]
    if cmd == "lists":
        print(json.dumps(rows(con, "SELECT id,name,(SELECT count(*) FROM funders f WHERE f.list_id=l.id) n FROM lists l ORDER BY ord"), indent=1))
    elif cmd == "show":
        print(json.dumps([r for i in argv[1:] for r in rows(con, "SELECT * FROM funders WHERE id=?", (i,))], indent=1))
    elif cmd == "unverified":
        lid = argv[argv.index("--list") + 1] if "--list" in argv else None
        n = int(argv[argv.index("--n") + 1]) if "--n" in argv else 10
        sql = "SELECT id,list_id,funder,ein,tier FROM funders WHERE ifnull(verified_on,'')=''"
        args = []
        if lid:
            sql += " AND list_id=?"
            args.append(lid)
        print(json.dumps(rows(con, sql + " ORDER BY tier, funder LIMIT ?", args + [n]), indent=1))
    elif cmd == "update":
        fid, payload = argv[1], json.loads(argv[2])
        force = "--force" in argv
        cur = rows(con, "SELECT * FROM funders WHERE id=?", (fid,))
        if not cur:
            sys.exit("No funder with id %s" % fid)
        cur = cur[0]
        changes, skipped = {}, []
        for k, v in payload.items():
            col = FIELDS.get(k)
            if not col:
                skipped.append(k + " (unknown field)")
                continue
            if col in PROTECTED and (cur.get(col) or "") and not force:
                skipped.append(col + " (team-owned)")
                continue
            if col in HAND_EDITED and cur.get("source") == "artifact" and (cur.get(col) or "") and not force:
                skipped.append(col + " (hand-edited; pass --force to replace)")
                continue
            v = "" if v is None else str(v)
            if col == "notes" and any(b in v.lower() for b in BANNED):
                sys.exit("Notes use banned wording (%s). Use STRONG FIT, MEDIUM FIT or LOWER-PRIORITY FIT." % ", ".join(BANNED))
            if col == "notes" and v and not v.startswith("PROGRAM FIT:"):
                sys.exit('Notes must be one paragraph starting "PROGRAM FIT:".')
            if v != (cur.get(col) or ""):
                changes[col] = v
        if changes:
            changes["updated_at"] = datetime.datetime.now().isoformat(timespec="seconds")
            con.execute("UPDATE funders SET %s WHERE id=?" % ",".join(k + "=?" for k in changes), list(changes.values()) + [fid])
            con.commit()
        print(json.dumps({"id": fid, "changed": sorted(k for k in changes if k != "updated_at"), "skipped": skipped}))
    elif cmd == "export":
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        for name, sql in (("lists", "SELECT * FROM lists ORDER BY ord"), ("funders", "SELECT * FROM funders ORDER BY list_id, id"),
                          ("removed", "SELECT * FROM removed ORDER BY list_id, key")):
            data = rows(con, sql)
            with open(os.path.join(root, "data", name + ".json"), "w") as f:
                json.dump(data, f, indent=2, ensure_ascii=False)
                f.write("\n")
            print(name, len(data))
    else:
        sys.exit("Unknown command. Run with --help.")


if __name__ == "__main__":
    main(sys.argv[1:])
