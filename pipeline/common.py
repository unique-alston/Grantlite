"""Shared helpers for the Grantlite data pipeline (Python standard library only)."""
import json
import os
import re
import sqlite3

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.environ.get("GRANTLITE_DB", os.path.join(ROOT, "db", "grantlite.db"))
SCHEMA_PATH = os.path.join(ROOT, "db", "schema.sql")

PRIORITY_STATES = ["FL", "GA", "PA", "NY", "NJ", "MD", "DC", "VA", "TX", "CA",
                   "IL", "MO", "KS", "NE", "IA", "NC", "SC"]

_SUFFIX = re.compile(r"\b(INC|INCORPORATED|CORP|CORPORATION|LLC|LTD|CO)\b\.?$")


def norm_name(s):
    """Upper-case a name, strip punctuation, a leading THE and trailing INC/CORP/LLC."""
    s = (s or "").upper().replace("&", " AND ")
    s = re.sub(r"[^A-Z0-9 ]+", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"^THE ", "", s)
    prev = None
    while prev != s:
        prev = s
        s = _SUFFIX.sub("", s).strip()
    return s


def connect(path=None):
    path = path or DB_PATH
    os.makedirs(os.path.dirname(path), exist_ok=True)
    con = sqlite3.connect(path, timeout=120)
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("PRAGMA synchronous=NORMAL")
    con.execute("PRAGMA busy_timeout=120000")
    with open(SCHEMA_PATH) as f:
        con.executescript(f.read())
    try:
        con.execute("ALTER TABLE removed ADD COLUMN ein TEXT")
    except sqlite3.OperationalError:
        pass  # column already exists
    return con


def load_peers():
    with open(os.path.join(ROOT, "pipeline", "peers.json")) as f:
        cfg = json.load(f)
    table = {}
    for p in cfg["peers"]:
        for a in p["aliases"]:
            table[norm_name(a)] = (p["name"], float(p.get("weight", 1)))
    for p in cfg.get("self", []):
        for a in p["aliases"]:
            table[norm_name(a)] = ("MCEL", 0.0)
    return table


def match_peer(recipient_norm, table):
    """Exact match on the normalized name, or a prefix match for longer aliases
    (catches 'NEW LEADERS INC CHICAGO' style variants)."""
    if recipient_norm in table:
        return table[recipient_norm]
    for alias, v in table.items():
        if len(alias) >= 12 and recipient_norm.startswith(alias + " "):
            # guard against e.g. NEW LEADERS COUNCIL
            rest = recipient_norm[len(alias) + 1:]
            if not re.match(r"^(COUNCIL|FUND)\b", rest):
                return v
    return None


EDU_RE = re.compile(r"\b(SCHOOLS?|EDUCAT\w*|TEACH\w*|PRINCIPALS?|STUDENTS?|ACADEM\w*|K ?12|LEARNING|"
                    r"LITERACY|COLLEGE|UNIVERSITY|SUPERINTENDENTS?|DISTRICT|PUBLIC EDUCATION)\b")
LEADER_RE = re.compile(r"\b(PRINCIPALS?|SCHOOL LEADER\w*|EDUCATIONAL LEADER\w*|EDUCATION LEADER\w*|"
                       r"LEADERSHIP DEVELOPMENT|LEADERSHIP ACADEMY|LEADERSHIP INSTITUTE|EDUCATOR\w*|"
                       r"TEACHER (DEVELOPMENT|PIPELINE|RESIDENC\w*|LEADERSHIP|DIVERSITY|RETENTION)|"
                       r"PROFESSIONAL (DEVELOPMENT|LEARNING)|SUPERINTENDENTS?)\b")
EQUITY_RE = re.compile(r"\b(MEN OF COLOR|BOYS AND MEN OF COLOR|BMOC|BLACK MALE\w*|BLACK MEN|LATINO MEN|"
                       r"EDUCATORS? OF COLOR|TEACHERS? OF COLOR|LEADERS? OF COLOR|BLACK EDUCATORS?|"
                       r"DIVERSE EDUCATORS?|EDUCATIONAL EQUITY|EDUCATION EQUITY|EQUITY IN EDUCATION|RACIAL EQUITY|EQUITABLE SCHOOLS?)\b")


def classify(recipient_norm, purpose):
    """Return (edu, leader, equity) flags for one grant."""
    text = recipient_norm + " " + norm_name(purpose)
    return (1 if EDU_RE.search(text) else 0,
            1 if LEADER_RE.search(text) else 0,
            1 if EQUITY_RE.search(text) else 0)
