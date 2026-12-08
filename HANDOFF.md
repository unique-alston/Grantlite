# Grantlite AI: Claude Code Handoff

Prepared 2026-12-07 for Unique (MCEL Impact Fellow). Paste the "Starter prompt" at the bottom into a new Claude Code session attached to the MCEL Impact Fellow project.

## What it is
Self-serve grant finder for Men of Color in Education and Leadership (MCEL). It qualifies funders for the Grant/Funding tab of `2026-2027 Fundraising + Prospects_MCEL.xlsx`. Output goes to the supervisor and the team, so list content must be written as neutral, third-person, factual text.

- Artifact: https://claude.ai/artifact/XrNwcis99eF3XuRkSjEhGv (slug `f9d72065-d76e-4f4e-a479-31a1d0789743`, title "Grantlite AI")
- Sharing: only people invited (it must NOT be public, because data writes are blocked on public artifacts)
- Single-file HTML page with a `db` capability. Capabilities declared: db, downloads, sample.
- Collections: `funders` (one doc per funder), `lists` (List 1 to 4), `removed`.
- List ids: l1 = List 1, l1794865901009 = List 2, l1795936941301 = List 3, l1796703034394 = List 4.
- Page limitation: the page's `sample` call cannot browse the web and the page network is blocked. Section 1 lead finding therefore uses AI memory only. Verification needs web fetch or a browser, done outside the page.

## MCEL facts used for matching
- Budget $1M+. Seeks grants of $10K and up.
- Priority states: FL, GA, PA, NY, NJ, MD, DC, VA, TX, CA, IL, MO, KS, NE, IA, NC, SC.
- Programs: NLI, MCEL Next, Principal Supervisor Lab, Leaders Developing Leaders Summit, Resilient Leader Convening, Women's Leadership Sprints, District Partnerships & Consulting, Who Has the Principal's Back, RRL Framework, Research & Thought Leadership.
- Project docs hold more detail: Roles and Responsibilities, Funder Prospecting Guide, Programs and Initiatives Cheat Sheet, Prospect Brief template.

## Row fields (funders collection)
tier ("1"/"2"/"3"), verifiedOn (YYYY-MM-DD), verifiedVia ("Chrome" or "web fetch"), amount, avgGrant (digits string), dateStatus (posted|rolling|not_posted), deadlineISO, deadlineText, cycle, notes, action, requirements, description, grantName, profile (one labeled item per line), program, maxOrgBudget (leave blank), status, owner, submissionDate, list, onSheet, seen, firstFound.
Do not overwrite the team's own edits to status, owner, submissionDate, or hand-edited Action and Profile text.

## Tier and label convention
- Tier 1 = STRONG FIT: funds education, K-12 or school leadership, educator professional development, leaders of color, or equity in education, AND has an open way in (not invitation-only), AND serves a priority state or is national.
- Tier 2 = MEDIUM FIT: adjacent (workforce, youth, college access, community development, equity). Invitation-only funders max out at tier 2.
- Tier 3 = LOWER-PRIORITY FIT: little overlap or unconfirmed.
- Geography, invitation-only status and deadlines go in Action or Requirements.
- Never write "weak fit", "poor fit", "not a fit", "mismatch" or "stretch".
- Invitation-only: Action starts "RELATIONSHIP / INTRODUCTION NEEDED."

## Notes field
One paragraph starting `PROGRAM FIT: <STRONG FIT|MEDIUM FIT|LOWER-PRIORITY FIT> for <programs>.` No source URLs, no verification text, no "you", no explanation of process.

## Removal rules
- Average grant under $10K: Notes "GRANT SIZE: average grant $X is below MCEL's $10,000 minimum"; Action "Remove from list".
- Applicant budget cap under $1M: Notes "BUDGET ELIGIBILITY: MCEL's $1M+ budget exceeds this funder's cap of $X"; Action "Remove from list".
- Fixed-cycle funder with 2027 dates not posted: Notes start "DATE NOT POSTED:"; Action "Remove from list until 2027 dates are posted".
- Rolling funders are fine.

## Standing writing rule
Everything written into the finder goes directly to the supervisor. Neutral, third-person, factual. Chat replies to the user can be conversational and short.

## Exclusion list
The page has an `EXIST` array (about 300 funder names from the workbook, baked into the HTML) and an `onSheet()` match function. It must be refreshed whenever the workbook gains funders.

## Verification process (what was done for List 4)
For each funder: web search limited to the funder's own domain, then fetch the pages it returns. The funder's own site is authoritative. Establish open vs invitation-only, education priority, geography, 2027 dates, grant size, contact. Write back with merge and ifVersion (re-query on 409). Set verifiedOn and verifiedVia.
A weekly scheduled task ("Verify new grant leads", Sundays about 8:17 pm ET, first run 2026-12-13) does this for up to 15 unverified rows per run.

## Planned Section 1 rebuild (not yet done)
1. Seed lead finding with MCEL's existing funders and peer-funder patterns from the workbook.
2. Require one named comparable grant (recipient and approximate year) for every lead; otherwise "unknown" and unverified.
3. Hard filters: priority states or national; $10K+ grants; drop budget caps under $1M; send invitation-only to a "Relationship" tag.
4. Treat blank fields as "needs verification", not a pass.
5. Cap all unverified leads at tier 2.
6. Add a "Verified only" filter, an "Unverified" badge, and sort by tier then verified date.
7. Optional: paste box for names exported from Candid or GrantStation, which the AI only sorts and writes fit notes for.
8. Keep "Generate research request" but batch about 10 funders.

## Known data issues and open items
- Lenfest: current cycle and award size not confirmed on an official page ($5K to $50K came from a third-party listing).
- Sid W. Richardson: spring deadline February 1 and fall September 1; the page does not print the year.
- Chicago Public Education Fund: kept as a relationship and strategic play at priority 3; moves to priority 1 only if an intro call confirms it contracts out programming.
- Moody Foundation: general grant is the application path; M-Pact Fund kept as a watch item (no 2027 cycle dates).
- Older rows still carry NOTES sections that should be stripped; the removed-funders check is not global; an "ALSO FOUND IN LIST X" flag is not built.
- Scan older rows for wording addressed to the user.

## Starter prompt for Claude Code
> Continue the Grantlite AI project from `Grantlite-AI_ClaudeCode_Handoff.md`. Read the file, then read the artifact page (slug f9d72065-d76e-4f4e-a479-31a1d0789743) and the funders collection. First, confirm the artifact sharing is "only people invited". Then rebuild Section 1 per the "Planned Section 1 rebuild" list, keep all writing rules, and publish the page with edit_version.
