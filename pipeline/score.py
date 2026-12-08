"""Rank grantmakers as prospects for MCEL and write the prospects table.

Run after irs_ingest.py (and again after editing peers.json or the rules below):
  python3 pipeline/score.py

Hard filters (from MCEL's rules):
  * gives to education at all;
  * average grant of $10,000 or more (MCEL's minimum);
  * serves a priority state (home state, or 20%+ of grant dollars there) or gives nationally
    (recipients in 8+ states);
  * gives at least $50,000 a year in total.
Budget caps and 2027 dates are not in tax filings; those are checked during verification.

Score (higher is better): MCEL peers funded (weighted), leadership and educator-development
grants, grants naming educators or men of color, education share of giving, geography, and
whether the funder accepts unsolicited applications.

Suggested priority:
  1 = funds MCEL peers or school/educator leadership, accepts applications, geography fits;
  2 = the same but invitation-only ("RELATIONSHIP / INTRODUCTION NEEDED"), or education
      giving without a leadership or peer signal;
  3 = the rest that pass the filters.
New leads are still capped at 2 on a list until verified on the funder's website.
"""
import math
import re
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import PRIORITY_STATES, connect, load_peers, match_peer, norm_name  # noqa: E402

PRI = set(PRIORITY_STATES)

# Donor-advised fund sponsors pass donors' gifts through; MCEL cannot apply to them.
DAF_RE = re.compile(r"CHARITABLE GIFT FUND|SCHWAB CHARITABLE|CHARITABLE ENDOWMENT PROGRAM|NATIONAL PHILANTHROPIC TRUST|"
                    r"ONLINE GIVING|GIVING FUND|IMPACT FUNDING TRUST|PHILANTHROPY FUND|COMMUNAL FUND|"
                    r"NATIONAL CHRISTIAN|CHARITABLE GIFT TRUST|DONORS ?TRUST|PAYPAL|NETWORK FOR GOOD|BENEVITY|"
                    r"YOURCAUSE|CHARITIES AID FOUNDATION|BRIGHT FUNDS|AMERICAN ENDOWMENT FOUNDATION|"
                    r"RENAISSANCE CHARITABLE|PROGRAM FOR CHARITABLE GIVING|DAFGIVING|GOLDMAN SACHS PHILANTHROPY|"
                    r"FIDELITY INVESTMENTS CHARITABLE|GLOBAL IMPACT|AMERICA GIVES|CYBERGRANTS|GIVINGA|"
                    r"RAYMOND JAMES CHARITABLE|EDWARD JONES CHARITABLE|US CHARITABLE GIFT|U S CHARITABLE GIFT|"
                    r"CHARITABLE SOLUTIONS|BANK OF AMERICA CHARITABLE|DONOR ADVISED|ACT FOR AMERICA|"
                    # fiscal sponsors: they re-grant for projects they host, not open grantmakers
                    r"TIDES FOUNDATION|NEW VENTURE FUND|ROCKEFELLER PHILANTHROPY ADVISORS|WINDWARD FUND|HOPEWELL FUND|"
                    r"SIXTEEN THIRTY FUND|PANORAMA GLOBAL|MULTIPLYING GOOD|COMMUNITY INITIATIVES|SOCIAL IMPACT COMMONS")


GRANTMAKER_RE = re.compile(r"\b(FOUNDATION|FUND|TRUST|ENDOWMENT|UNITED WAY|PHILANTHROP\w*|GIVING)\b")
NOT_FUNDER_RE = re.compile(r"\b(KIPP|SCHOOLS?|UNIVERSITY|COLLEGE|ASSOCIATION|INSTITUTE|ACADEMY|HOSPITALS?|HEALTH SYSTEMS?|MEDICAL|"
                           r"ALUMNI|ATHLETIC|BOOSTER|PTA|PTO|SCHOLARSHIP)\b")


def key(name):
    """Compact comparison key, the same idea as the artifact's matching: ignores spacing,
    punctuation and words such as foundation, fund, trust, family, inc."""
    s = norm_name(name).lower()
    s = re.sub(r"\b(the|inc|foundation|fund|trust|corporation|corp|family|charitable|co)\b", " ", s)
    return re.sub(r"[^a-z0-9]", "", s)

DDL = """
DROP TABLE IF EXISTS prospects;
CREATE TABLE prospects (
  ein TEXT PRIMARY KEY, name TEXT, state TEXT, website TEXT, form TEXT,
  score REAL, tier TEXT, geo TEXT, invite_only INTEGER,
  peer_count INTEGER, peer_names TEXT, leader_count INTEGER, equity_count INTEGER,
  edu_share REAL, grant_avg INTEGER, grant_median INTEGER, total_paid INTEGER, assets INTEGER,
  tax_year INTEGER, years_seen TEXT, comparables TEXT, reasons TEXT,
  funds_mcel INTEGER, tracked INTEGER
);
"""


def money(n):
    n = n or 0
    if n >= 1_000_000:
        return "$%.1fM" % (n / 1e6)
    if n >= 1000:
        return "$%dK" % round(n / 1000)
    return "$%d" % n


def main():
    con = connect()
    con.executescript(DDL)

    tracked = set()
    for (n,) in con.execute("SELECT funder FROM funders"):
        tracked.add(key(n))
    exist_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "existing_funders.txt")
    if os.path.exists(exist_path):
        for line in open(exist_path):
            if line.strip() and not line.startswith("#"):
                tracked.add(key(line))

    # multi-year signals from the grants table
    hist = {}
    # Leadership and equity signals count only for K-12 school and educator grants, so that
    # large funders' unrelated "professional development" or "equity" grants do not inflate scores.
    k12 = ("(recipient_norm || ' ' || upper(ifnull(purpose,''))) GLOB '*SCHOOL*' OR "
           "(recipient_norm || ' ' || upper(ifnull(purpose,''))) GLOB '*PRINCIPAL*' OR "
           "(recipient_norm || ' ' || upper(ifnull(purpose,''))) GLOB '*EDUCATOR*' OR "
           "(recipient_norm || ' ' || upper(ifnull(purpose,''))) GLOB '*TEACHER*' OR "
           "(recipient_norm || ' ' || upper(ifnull(purpose,''))) GLOB '*K-12*' OR "
           "(recipient_norm || ' ' || upper(ifnull(purpose,''))) GLOB '*K12*' OR "
           "(recipient_norm || ' ' || upper(ifnull(purpose,''))) GLOB '*SUPERINTENDENT*'")
    moc = ("(recipient_norm || ' ' || upper(ifnull(purpose,''))) GLOB '*OF COLOR*' OR "
           "(recipient_norm || ' ' || upper(ifnull(purpose,''))) GLOB '*BLACK MALE*' OR "
           "(recipient_norm || ' ' || upper(ifnull(purpose,''))) GLOB '*BLACK MEN*' OR "
           "(recipient_norm || ' ' || upper(ifnull(purpose,''))) GLOB '*LATINO MEN*'")
    not_higher_ed = ("NOT ((recipient_norm || ' ' || upper(ifnull(purpose,''))) GLOB '*UNIVERSITY*' OR "
                     "(recipient_norm || ' ' || upper(ifnull(purpose,''))) GLOB '*MEDIC*' OR "
                     "(recipient_norm || ' ' || upper(ifnull(purpose,''))) GLOB '*HOSPITAL*' OR "
                     "(recipient_norm || ' ' || upper(ifnull(purpose,''))) GLOB '*RESEARCH*')")
    for ein, peers, leader, equity, years, mcel in con.execute(
            "SELECT ein, group_concat(DISTINCT CASE WHEN peer<>'MCEL' THEN peer END), "
            "sum(leader=1 AND edu=1 AND (%s) AND %s), sum(equity=1 AND edu=1 AND ((%s) OR (%s)) AND %s), "
            "group_concat(DISTINCT tax_year), max(peer='MCEL') FROM grants GROUP BY ein" % (k12, not_higher_ed, k12, moc, not_higher_ed)):
        hist[ein] = (set(p for p in (peers or "").split(",") if p), leader or 0, equity or 0, years or "", mcel or 0)

    # where each grantmaker's education grants go (all stored years)
    geo_amt = {}
    for ein, st, amt in con.execute("SELECT ein, r_state, sum(amount) FROM grants WHERE edu=1 AND r_state<>'' GROUP BY ein, r_state"):
        geo_amt.setdefault(ein, {})[st] = amt or 0

    import json
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "peers.json")) as f:
        weights = {p["name"]: float(p.get("weight", 1)) for p in json.load(f)["peers"]}

    rows = con.execute("SELECT ein,name,state,website,form,grant_avg,grant_median,total_paid,assets,edu_count,"
                       "edu_amount,grant_count,state_spread,priority_share,invite_only,tax_year,name_norm "
                       "FROM grantmakers WHERE edu_count>0").fetchall()
    peer_table = load_peers()
    out = []
    for (ein, name, state, web, form, avg, med, total, assets, edu_c, edu_a, gc, spread, pshare, inv,
         ty, nn) in rows:
        if (avg or 0) < 10000 or (total or 0) < 50000 or DAF_RE.search(nn or ""):
            continue
        if match_peer(nn or "", peer_table):
            continue  # an MCEL peer (or MCEL) is not a prospect
        if form == "990" and (not GRANTMAKER_RE.search(nn or "") or NOT_FUNDER_RE.search(nn or "")):
            continue  # public charities count only when they are grantmakers by nature
        ga = geo_amt.get(ein, {})
        gtot = sum(ga.values())
        if gtot:
            home_share = ga.get(state, 0) / gtot
            pri_share = sum(v for k, v in ga.items() if k in PRI) / gtot
            n_states = sum(1 for v in ga.values() if v >= 0.01 * gtot)
        else:
            home_share, pri_share, n_states = 1.0, (1.0 if state in PRI else 0.0), 0
        in_pri = pri_share >= 0.25
        national = n_states >= 8 and home_share <= 0.6
        if not (in_pri or national):
            continue
        peers, leader, equity, years, mcel = hist.get(ein, (set(), 0, 0, "", 0))
        pscore = sum(weights.get(p, 0.5) for p in peers)
        edu_share = (edu_a or 0) / total if total else 0
        score = (10 * pscore + 2 * min(leader, 8) + 2.5 * min(equity, 5) + 6 * edu_share
                 + (3 if in_pri else 0) + (2 if national else 0)
                 + (2 if inv == 0 else 0) + min(4, math.log10(max(total, 1)) - 4))
        strong_signal = pscore > 0 or (leader >= 3 and equity >= 1)
        if strong_signal and inv != 1:
            tier = "1"
        elif strong_signal or leader >= 2 or equity >= 1 or edu_share >= 0.5:
            tier = "2"
        else:
            tier = "3"
        geo = ("national" if national and not in_pri else "priority" if in_pri else "other")
        reasons = []
        if peers:
            reasons.append("Funds MCEL peers: " + ", ".join(sorted(peers)))
        if leader:
            reasons.append("%d K-12 school or educator leadership and development grants" % leader)
        if equity:
            reasons.append("%d K-12 equity grants or grants naming educators or men of color" % equity)
        reasons.append("%d%% of grant dollars to education" % round(edu_share * 100))
        reasons.append("average grant %s, %s paid in %s" % (money(avg), money(total), ty))
        reasons.append("home state %s; %d%% of education dollars to priority states%s" % (
            state or "?", round(pri_share * 100), ", education grants in %d states" % n_states if n_states else ""))
        reasons.append("only gives to preselected organizations" if inv == 1 else
                       "accepts unsolicited requests" if inv == 0 else "application policy not stated")
        comps = con.execute(
            "SELECT recipient, tax_year, amount, purpose FROM grants WHERE ein=? AND (peer IS NOT NULL OR (edu=1 AND (leader=1 OR equity=1))) "
            "ORDER BY (peer IS NOT NULL) DESC, (leader+equity) DESC, tax_year DESC, amount DESC LIMIT 3", (ein,)).fetchall()
        comp_txt = "; ".join("%s, %s, %s%s" % (r.title() if r.isupper() else r, y, money(a),
                                                (" (" + p[:60].lower() + ")") if p else "")
                             for r, y, a, p in comps)
        out.append((ein, name, state, web, form, round(score, 2), tier, geo, inv, len(peers),
                    "; ".join(sorted(peers)), leader, equity, round(edu_share, 3), avg, med, total, assets,
                    ty, years, comp_txt, " · ".join(reasons), mcel, 1 if key(name) in tracked else 0))
    con.executemany("INSERT INTO prospects VALUES (%s)" % ",".join("?" * 24), out)
    con.commit()
    print("prospects:", len(out), "| tier 1:", sum(o[6] == "1" for o in out),
          "| tier 2:", sum(o[6] == "2" for o in out), "| already tracked:", sum(o[23] for o in out))


if __name__ == "__main__":
    main()
