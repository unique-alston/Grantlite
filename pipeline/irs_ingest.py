"""Build the grantmakers and grants tables from the IRS Form 990 e-file bulk data.

Usage:
  python3 pipeline/irs_ingest.py 2024 2025 2026        # process every bulk file of those filing years
  python3 pipeline/irs_ingest.py --batch 2024_TEOS_XML_01A   # one file only (for testing)

Source: https://www.irs.gov/charities-non-profits/form-990-series-downloads (public, free).
Each bulk zip (about 100 MB) is downloaded to a cache folder, read, and deleted.
Already processed files are skipped (see the ingest_log table), so the script can be re-run.

From every private foundation return (990-PF) it keeps the foundation profile, the
"application submission information" (contact, form, deadlines, restrictions and whether it
only gives to preselected organizations) and its grants. From public charity returns (990)
with a Schedule I it keeps the grants too (community foundations and other intermediaries).
All grants feed the per-grantmaker statistics; individual grant rows are stored only when they
concern education, leadership or equity, or go to an MCEL peer.
"""
import datetime
import os
import re
import shutil
import statistics
import subprocess
import sys
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import PRIORITY_STATES, classify, connect, load_peers, match_peer, norm_name  # noqa: E402

BASE = "https://apps.irs.gov/pub/epostcard/990/xml"
LIST_PAGE = "https://www.irs.gov/charities-non-profits/form-990-series-downloads"
CACHE = os.environ.get("GRANTLITE_CACHE", os.path.join(os.path.expanduser("~"), "irs-cache"))
UA = {"User-Agent": "grantlite-data-pipeline"}
PRI = set(PRIORITY_STATES)


def fetch(url, dest=None):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=300) as r:
        if dest is None:
            return r.read()
        with open(dest + ".part", "wb") as f:
            while True:
                b = r.read(1 << 20)
                if not b:
                    break
                f.write(b)
    os.replace(dest + ".part", dest)
    return dest


def batches_for(year):
    html = fetch(LIST_PAGE).decode("utf-8", "replace")
    found = sorted(set(re.findall(r"/990/xml/%d/(%d_TEOS_XML_[0-9A-Z]+)\.zip" % (year, year), html)))
    return found


def strip_ns(root):
    for el in root.iter():
        if isinstance(el.tag, str) and "}" in el.tag:
            el.tag = el.tag.split("}", 1)[1]
    return root


def t(el, path):
    if el is None:
        return ""
    x = el.find(path)
    return (x.text or "").strip() if x is not None and x.text else ""


def num(s):
    try:
        return int(float(s))
    except (TypeError, ValueError):
        return 0


def business_name(el, tag):
    """Name from a RecipientBusinessName-style group (two lines) or a person name."""
    b = el.find(tag)
    if b is not None:
        return " ".join(x for x in (t(b, "BusinessNameLine1Txt"), t(b, "BusinessNameLine2Txt")) if x)
    return ""


def address(el, tag):
    a = el.find(tag)
    if a is None:
        return "", ""
    return t(a, "CityNm"), t(a, "StateAbbreviationCd")


def parse_return(xml_bytes):
    root = strip_ns(ET.fromstring(xml_bytes))
    hdr = root.find("ReturnHeader")
    form = t(hdr, "ReturnTypeCd")
    filer = hdr.find("Filer") if hdr is not None else None
    ein = t(filer, "EIN")
    name = business_name(filer, "BusinessName") if filer is not None else ""
    city, state = address(filer, "USAddress") if filer is not None else ("", "")
    tax_year = num(t(hdr, "TaxYr"))
    data = root.find("ReturnData")
    rec = dict(ein=ein, name=name, form=form, city=city, state=state, tax_year=tax_year,
               website="", assets=0, invite_only=None, app={}, grants=[])
    if data is None:
        return rec

    if form == "990PF":
        pf = data.find("IRS990PF")
        if pf is None:
            return rec
        rec["website"] = t(pf, "StatementsRegardingActyGrp/WebsiteAddressTxt")
        rec["assets"] = num(t(pf, "FMVAssetsEOYAmt"))
        sup = pf.find("SupplementaryInformationGrp")
        if sup is not None:
            rec["invite_only"] = 1 if t(sup, "OnlyContriToPreselectedInd").upper() in ("X", "1", "TRUE") else 0
            app = sup.find("ApplicationSubmissionInfoGrp")
            if app is not None:
                ph = t(app, "RecipientPhoneNum") or t(app, "RecipientForeignPhoneNum")
                ac, ast = address(app, "RecipientUSAddress")
                rec["app"] = dict(
                    contact=t(app, "RecipientPersonNm") or business_name(app, "RecipientBusinessName"),
                    phone=ph, email=t(app, "RecipientEmailAddressTxt"),
                    form=t(app, "FormAndInfoAndMaterialsTxt"),
                    deadlines=t(app, "SubmissionDeadlinesTxt"),
                    restrictions=t(app, "RestrictionsOnAwardsTxt"))
            for g in sup.findall("GrantOrContributionPdDurYrGrp"):
                rname = business_name(g, "RecipientBusinessName") or t(g, "RecipientPersonNm")
                rc, rs = address(g, "RecipientUSAddress")
                rec["grants"].append((rname, rc, rs, num(t(g, "Amt")),
                                      t(g, "GrantOrContributionPurposeTxt"),
                                      bool(t(g, "RecipientPersonNm"))))
    elif form == "990":
        f = data.find("IRS990")
        if f is not None:
            rec["website"] = t(f, "WebsiteAddressTxt")
            rec["assets"] = num(t(f, "TotalAssetsEOYAmt"))
        si = data.find("IRS990ScheduleI")
        if si is not None:
            for g in si.findall("RecipientTable"):
                rname = business_name(g, "RecipientBusinessName")
                rc, rs = address(g, "USAddress")
                amt = num(t(g, "CashGrantAmt")) + num(t(g, "NonCashAssistanceAmt"))
                rec["grants"].append((rname, rc, rs, amt, t(g, "PurposeOfGrantTxt"), False))
    return rec


def summarize(rec, peers):
    grants = [g for g in rec["grants"] if g[3] > 0 and not g[5]]  # organizations only, positive amounts
    amounts = [g[3] for g in grants]
    keep, edu_c, edu_a, lead_c, eq_c = [], 0, 0, 0, 0
    peer_hits, funds_mcel = {}, 0
    st_amt = Counter()
    for rname, rc, rs, amt, purpose, _ in grants:
        rn = norm_name(rname)
        e, l, q = classify(rn, purpose)
        p = match_peer(rn, peers)
        pname = None
        if p:
            if p[0] == "MCEL":
                funds_mcel = 1
                pname = "MCEL"
            else:
                pname = p[0]
                peer_hits[pname] = p[1]
        if rs:
            st_amt[rs] += amt
        edu_c += e
        edu_a += amt if e else 0
        lead_c += l
        eq_c += q
        if e or l or q or pname:
            keep.append((rec["ein"], rec["tax_year"], rname, rn, rc, rs, amt, purpose, e, l, q, pname))
    total = sum(amounts)
    pri_amt = sum(v for k, v in st_amt.items() if k in PRI)
    app = rec["app"]
    row = dict(
        ein=rec["ein"], name=rec["name"], name_norm=norm_name(rec["name"]), form=rec["form"],
        city=rec["city"], state=rec["state"], website=rec["website"], tax_year=rec["tax_year"],
        object_id=rec.get("object_id", ""), assets=rec["assets"], total_paid=total,
        grant_count=len(amounts),
        grant_median=int(statistics.median(amounts)) if amounts else 0,
        grant_avg=int(total / len(amounts)) if amounts else 0,
        edu_count=edu_c, edu_amount=edu_a, leader_count=lead_c, equity_count=eq_c,
        peer_count=len(peer_hits), peer_score=round(sum(peer_hits.values()), 2),
        peer_names="; ".join(sorted(peer_hits)), funds_mcel=funds_mcel,
        state_spread=len(st_amt), priority_share=round(pri_amt / total, 3) if total else 0,
        top_states=", ".join(s for s, _ in st_amt.most_common(5)),
        invite_only=rec["invite_only"],
        app_contact=app.get("contact", ""), app_phone=app.get("phone", ""), app_email=app.get("email", ""),
        app_form=app.get("form", ""), app_deadlines=app.get("deadlines", ""),
        app_restrictions=app.get("restrictions", ""),
        updated_at=datetime.date.today().isoformat())
    return row, keep


def save(con, row, keep):
    """Grants are kept per tax year (several years build the giving history); the grantmaker
    profile always reflects the newest return."""
    seen = con.execute("SELECT object_id FROM grant_years WHERE ein=? AND tax_year=?",
                       (row["ein"], row["tax_year"])).fetchone()
    if seen and (seen[0] or "") >= row["object_id"]:
        return False  # same year already stored from a later-filed (amended) return
    con.execute("INSERT OR REPLACE INTO grant_years VALUES (?,?,?)", (row["ein"], row["tax_year"], row["object_id"]))
    cur = con.execute("SELECT tax_year FROM grantmakers WHERE ein=?", (row["ein"],)).fetchone()
    if not cur or (cur[0] or 0) <= row["tax_year"]:
        cols = list(row)
        con.execute("INSERT OR REPLACE INTO grantmakers (%s) VALUES (%s)" % (",".join(cols), ",".join("?" * len(cols))),
                    [row[c] for c in cols])
    con.execute("DELETE FROM grants WHERE ein=? AND tax_year=?", (row["ein"], row["tax_year"]))
    con.executemany("INSERT INTO grants (ein,tax_year,recipient,recipient_norm,r_city,r_state,amount,purpose,"
                    "edu,leader,equity,peer) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)", keep)
    return True


def iter_xml(path):
    """Yield (name, bytes) for each XML file in a bulk zip. Some IRS zips use Deflate64,
    which Python's zipfile cannot read; those are unpacked with the unzip tool instead."""
    with zipfile.ZipFile(path) as z:
        names = [n for n in z.namelist() if n.endswith(".xml")]
        try:
            z.read(names[0])
            for n in names:
                yield n, z.read(n)
            return
        except NotImplementedError:
            pass
    tmp = path + ".d"
    shutil.rmtree(tmp, ignore_errors=True)
    subprocess.run(["unzip", "-q", "-o", path, "-d", tmp], check=True)
    try:
        for dirpath, _, files in os.walk(tmp):
            for f in files:
                if f.endswith(".xml"):
                    with open(os.path.join(dirpath, f), "rb") as fh:
                        yield f, fh.read()
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def process_batch(con, batch, peers):
    if con.execute("SELECT 1 FROM ingest_log WHERE batch=?", (batch,)).fetchone():
        print(batch, "already done", flush=True)
        return
    year = batch[:4]
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, batch + ".zip")
    if not os.path.exists(path):
        fetch("%s/%s/%s.zip" % (BASE, year, batch), path)
    n_ret = n_gm = 0
    for member, b in iter_xml(path):
        head = b[:6000]
        is_pf = b"<ReturnTypeCd>990PF</ReturnTypeCd>" in head
        if not is_pf and not (b"<ReturnTypeCd>990</ReturnTypeCd>" in head and b"<IRS990ScheduleI" in b):
            continue
        try:
            rec = parse_return(b)
        except ET.ParseError:
            continue
        if not rec["ein"] or not rec["grants"]:
            continue
        rec["object_id"] = os.path.basename(member).split("_")[0]
        n_ret += 1
        row, keep = summarize(rec, peers)
        if save(con, row, keep):
            n_gm += 1
        if n_ret % 500 == 0:
            con.commit()  # short transactions so the web app can write meanwhile
    con.execute("INSERT OR REPLACE INTO ingest_log VALUES (?,?,?,?)",
                (batch, n_ret, n_gm, datetime.datetime.now().isoformat(timespec="seconds")))
    con.commit()
    os.remove(path)
    print("%s: %d grantmaking returns, %d stored" % (batch, n_ret, n_gm), flush=True)


def main(argv):
    con = connect()
    peers = load_peers()
    if argv[:1] == ["--batch"]:
        for b in argv[1:]:
            process_batch(con, b, peers)
        return
    years = [int(a) for a in argv] or [2024, 2025, 2026]
    for y in years:
        for b in batches_for(y):
            try:
                process_batch(con, b, peers)
            except Exception as e:  # keep going; a re-run retries failed files
                print(b, "FAILED:", e, flush=True)


if __name__ == "__main__":
    main(sys.argv[1:])
