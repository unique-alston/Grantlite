# Grantlite: notes for Claude

The README explains what this is and how to run it. `HANDOFF.md` has MCEL facts, priority rules and open data items.

## Standing rules
- Anything written into funder records (the `funders` table, `data/*.json`) goes to MCEL's supervisor and team. Write it in neutral, third-person, factual language. Never address the reader as "you". Keep sources and process notes out of the Notes field.
- Notes field: one paragraph starting `PROGRAM FIT: <STRONG FIT|MEDIUM FIT|LOWER-PRIORITY FIT> for <programs>.` Never write "weak fit", "poor fit", "not a fit", "mismatch" or "stretch".
- Do not overwrite the team's status, owner or submission_date, or hand-edited Action and Profile text.
- Invitation-only funders: Action starts "RELATIONSHIP / INTRODUCTION NEEDED.", and Priority is at most 2. Unverified leads are capped at Priority 2.
- No Excel workbook sync. The user asked for a standalone tool; Excel export exists only as a download.
- No Claude API key yet. AI work, such as verification, runs in Claude Code via `.claude/skills/verify-funders`.

## Working here
- No npm dependencies on purpose: Node built-in `http` and `node:sqlite`, and the Python standard library. Ask before adding packages.
- After changing the funder lists in a session, run `python3 scripts/funders.py export` and commit `data/*.json`; the database itself is not in git.
- After editing `pipeline/peers.json` or the rules in `pipeline/score.py`, run `python3 pipeline/score.py`.
- Check syntax with `node --check app/server.js app/public/app.js` and `python3 -m py_compile pipeline/*.py scripts/*.py`.
