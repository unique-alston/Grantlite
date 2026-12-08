# Grantlite

Funder research tool for Men of Color in Education and Leadership (MCEL). It replaces the "Grantlite AI" claude.ai artifact.

Grantlite finds funders from what they have actually given, not from directory listings. Every private foundation's tax return (Form 990-PF), and every public charity's Schedule I, lists each grant paid: recipient, amount, purpose and year. Grantlite loads those returns from the IRS. It then ranks grantmakers by how closely their giving matches MCEL:

- **MCEL peers funded.** Organizations doing similar work: New Leaders, Profound Gentlemen, The Surge Institute, The Holdsworth Center, Center for Black Educator Development, Latinos for Education and others. The list is in `pipeline/peers.json`.
- **Leadership and educator-development grants.**
- **Grants naming educators or men of color, or educational equity.**
- **Education share of giving, geography and application policy.**

Every prospect shows real comparable grants from the filings. The team adds prospects to shared lists that keep the MCEL Grant/Funding tab's columns and rules.

## Run it

You need Node 22.5+ and Python 3.10+ (on Windows, tick "Add Python to PATH" when installing). There are no packages to install.

**Fast setup: use the prebuilt database** (`grantlite-db.sqlite.gz`, about 84 MB, from the 2026-12-08 build)

```bash
npm run data:prebuilt -- path/to/grantlite-db.sqlite.gz
npm start
```

**Full setup: build the data yourself** (downloads about 5 GB of IRS files and takes about an hour; on Windows a few IRS files need an `unzip` tool on the PATH)

```bash
npm run setup
npm start
```

Then open http://localhost:3000. To require a shared team password, set `GRANTLITE_PASSWORD` (and `GRANTLITE_SECRET`, a long random string) before `npm start`.

## Where data lives

| What | Where | In git? |
| --- | --- | --- |
| Team lists, funders, removed funders | SQLite database `db/grantlite.db`; snapshot in `data/*.json` | Snapshot yes, database no |
| IRS grantmakers, grants, prospects | `db/grantlite.db` (rebuilt with `npm run data:irs` and `npm run data:score`) | No (large, and rebuildable) |

The database is not committed. Run `npm run data:export` to write the team's current lists to `data/*.json`, then commit them. On a new machine, `npm run data:import` loads them back.

## Verifying funders (no API key yet)

Verification happens in Claude Code:

1. In the app, open a list and click **Research request**. It copies up to 10 unverified funders.
2. Paste that into Claude Code in this repository.
3. The `verify-funders` skill (`.claude/skills/verify-funders/SKILL.md`) reads each funder's own website and writes the results back with `scripts/funders.py`.

When MCEL gets a Claude API key, this step can move into the app as a button and a weekly job.

## Rules the tool follows

These rules are in `HANDOFF.md`:

- **Budget and grant size:** MCEL's budget is $1M+, and it seeks grants of $10K and up.
- **Priority states:** FL, GA, PA, NY, NJ, MD, DC, VA, TX, CA, IL, MO, KS, NE, IA, NC, SC.
- **Priority 1 (STRONG FIT):** education or leadership focus, an open way to apply, and the right geography.
- **Priority 2 (MEDIUM FIT):** adjacent focus, any invitation-only funder, and every unverified lead.
- **Priority 3 (LOWER-PRIORITY FIT):** the rest.
- **Removal:** a funder is removed when its average grant is under $10K, it caps applicant budgets under $1M, or its 2027 dates are not posted.
- **Writing:** everything written into funder records is neutral, third-person and factual, because it goes to MCEL's supervisor and team.

## Layout

```
app/server.js                  web server and JSON API (Node built-ins only)
app/lib/prospect-to-funder.js  turns an IRS prospect into a list row (fit notes, profile, amounts)
app/public/                    browser app: Discover and Lists
pipeline/irs_ingest.py         IRS e-file bulk data -> grantmakers and grants tables
pipeline/score.py              filters and ranks grantmakers -> prospects table
pipeline/peers.json            MCEL peer organizations (edit, then rerun data:score)
pipeline/existing_funders.txt  funders already on the fundraising workbook
pipeline/import_artifact.py    loads data/*.json
scripts/funders.py             command-line access used by the verify-funders skill
db/schema.sql                  database schema
legacy/artifact-index.html     the last version of the artifact, for reference
```
