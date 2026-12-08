---
name: verify-funders
description: Verify Grantlite funders against each funder's own website and write the results back to the database. Use when the user pastes a Grantlite "Research request", asks to verify funders or leads, or asks to check deadlines, eligibility or contacts for funders on a list.
---

# Verify Grantlite funders

Grantlite has no Claude API key yet, so verification runs here, in Claude Code. You read each
funder's own website and update its row with `scripts/funders.py`.

## 1. Get the rows
- If the user pasted funder ids, run `python3 scripts/funders.py show <id> <id> ...`.
- Otherwise run `python3 scripts/funders.py unverified --n 10` (add `--list <id>` for one list; `lists` shows the ids).
- If a row has an `ein`, the IRS profile is in the `grantmakers` table and its grants are in `grants`. Use them for grant size and comparable grants.

## 2. Research each funder on its own website
- Find the official site: web search for the funder name plus "grants". Use directories (Candid, GrantStation, Instrumentl and the like) only to find the official site, never as the final answer.
- Read Home, About, Grants or Apply, Eligibility, Deadlines, FAQ, Contact, Staff, and any guidelines PDF.
- The funder's own site is authoritative. When it disagrees with the saved row, the site wins.
- Never guess. Leave a field blank when the site does not state it.
- Do not log in to anything and do not submit forms.

## 3. Decide
Check these in order:
- **Grant size:** if the average or typical grant is under $10,000, set notes to `GRANT SIZE: average grant $X is below MCEL's $10,000 minimum` and action to `Remove from list`.
- **Budget cap:** if applicants must have budgets under $1,000,000, set notes to `BUDGET ELIGIBILITY: MCEL's $1M+ budget exceeds this funder's cap of $X` and action to `Remove from list`.
- **Dates:** a fixed-cycle funder that has not posted 2027 dates gets notes starting `DATE NOT POSTED:` and action `Remove until 2027 dates are posted`. Rolling funders are fine.
- **Invitation only:** set `invite_only` to `yes` and start action with `RELATIONSHIP / INTRODUCTION NEEDED.` Priority is at most 2.
- **Priority:**
  - 1 = STRONG FIT: funds education, K-12 or school leadership, educator professional development, leaders of color, or equity in education, AND has an open way in (not invitation-only), AND serves a priority state (FL, GA, PA, NY, NJ, MD, DC, VA, TX, CA, IL, MO, KS, NE, IA, NC, SC) or funds nationally.
  - 2 = MEDIUM FIT: adjacent areas (workforce, youth, college access, community development, equity), or any invitation-only funder.
  - 3 = LOWER-PRIORITY FIT: little overlap, or the fit is unconfirmed.
- **Programs:** NLI, MCEL Next, Principal Supervisor Lab, Leaders Developing Leaders Summit, Resilient Leader Convening, Women's Leadership Sprints, District Partnerships & Consulting, Who Has the Principal's Back, RRL Framework, Research & Thought Leadership.

## 4. Write back, one row at a time
```
python3 scripts/funders.py update <id> '{"tier":"1","profile":"Website: ...\nContact: ...\nEmail: ...","amount":"...","avg_grant":"25000","requirements":"...","description":"...","cycle":"...","deadline_text":"...","deadline_iso":"2027-03-01","date_status":"posted","geo_scope":"national","invite_only":"no","comparable":"Recipient, 2024, $50K","action":"...","notes":"PROGRAM FIT: STRONG FIT for NLI. ...","verified_on":"YYYY-MM-DD","verified_via":"web fetch"}'
```
- `date_status` is one of `posted`, `rolling` or `not_posted`. `geo_scope` is one of `national`, `priority` or `other`. `profile` has one labeled item per line.
- Notes are one paragraph starting `PROGRAM FIT: <STRONG FIT|MEDIUM FIT|LOWER-PRIORITY FIT> for <programs>.` No sources, no verification text, no "you", and nothing about how the research was done. Never write "weak fit", "poor fit", "not a fit", "mismatch" or "stretch".
- Every field goes straight to MCEL's supervisor and team, so write in neutral, third-person, factual language.
- The script never overwrites status, owner or submission_date. It keeps hand-edited action and profile text on rows imported from the artifact unless you pass `--force`; only do that when the site proves the saved text wrong.
- Set `verified_on` to today and `verified_via` to `web fetch` (or `Chrome`).

## 5. Report back in chat (short and conversational)
List what changed, anything time-sensitive, funders that now say "Remove", and the source URLs used. Source URLs go in chat only, never into the database.
