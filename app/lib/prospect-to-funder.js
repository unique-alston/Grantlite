'use strict';
// Turns a grantmaker found in IRS filings into a row for a team list.
// Everything written here follows the standing writing rule: neutral, third-person, factual,
// no "you", no sources or process notes inside the Notes cell.

const SMALL = new Set(['and', 'of', 'the', 'for', 'in', 'on', 'at', 'to', 'by']);
const KEEP_UPPER = new Set(['II', 'III', 'IV', 'USA', 'US', 'NY', 'NJ', 'DC', 'LA', 'KC', 'YMCA', 'NAACP', 'PNC', 'TD', 'BNY', 'JP', 'AT&T', 'UPS', 'CVS', 'MCEL']);

function prettyName(raw) {
  let s = String(raw || '').replace(/\s+C\/O\b.*$/i, '').replace(/\s+/g, ' ').trim();
  if (s !== s.toUpperCase()) return s; // already mixed case
  return s.split(' ').map((w, i) => {
    if (KEEP_UPPER.has(w)) return w;
    const lw = w.toLowerCase();
    if (i > 0 && SMALL.has(lw)) return lw;
    return lw.replace(/(^|[-/'(])([a-z])/g, (m, a, b) => a + b.toUpperCase());
  }).join(' ').replace(/\bInc\b\.?$/, 'Inc.');
}

const money = (n) => {
  n = Number(n) || 0;
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
  return '$' + n;
};

const LEADER_PEERS = ['New Leaders', 'The Holdsworth Center', 'The Leadership Academy (NYC Leadership Academy)', 'NAESP Foundation', 'Learning Forward', 'Leading Educators'];
const DISTRICT_PEERS = ['Chiefs for Change', 'TNTP', 'Instruction Partners', 'The Education Trust', 'Education Pioneers'];
const EQUITY_PEERS = ['Profound Gentlemen', 'Center for Black Educator Development', 'Latinos for Education', 'The Surge Institute',
  'National Alliance of Black School Educators', 'Association of Latino Administrators and Superintendents',
  'Coalition of Schools Educating Boys of Color', 'Black Teacher Collaborative', 'BMe Community', "My Brother's Keeper Alliance",
  'Campaign for Black Male Achievement'];

function pickPrograms(pr) {
  const peers = String(pr?.peer_names || '').split('; ').filter(Boolean);
  const has = (list) => peers.some((p) => list.includes(p));
  const out = [];
  if ((pr?.equity_count || 0) > 0 || has(EQUITY_PEERS)) out.push('NLI', 'MCEL Next');
  if ((pr?.leader_count || 0) > 0 || has(LEADER_PEERS)) out.push('Principal Supervisor Lab', 'Leaders Developing Leaders Summit');
  if (has(DISTRICT_PEERS)) out.push('District Partnerships & Consulting');
  if (!out.length) out.push('NLI');
  return [...new Set(out)].slice(0, 3);
}

const joinAnd = (a) => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];

function buildFunderFromProspect(g, pr, { id, listId, today, now }) {
  const name = prettyName(g.name);
  const suggested = String(pr?.tier || '3');
  const invite = g.invite_only === 1 ? 'yes' : g.invite_only === 0 ? 'no' : '';
  const tier = String(Math.max(Number(suggested) || 3, 2)); // unverified leads are capped at 2
  const programs = pickPrograms(pr);
  const rating = suggested === '1' ? 'STRONG FIT' : suggested === '2' ? 'MEDIUM FIT' : 'LOWER-PRIORITY FIT';

  const profile = [];
  if (g.website && !/^n\/?a$|^none$/i.test(g.website)) profile.push('Website: ' + g.website.toLowerCase());
  if (g.app_contact) profile.push('Contact: ' + prettyName(g.app_contact));
  if (g.app_email) profile.push('Email: ' + g.app_email);
  if (g.app_phone) profile.push('Phone: ' + g.app_phone);
  if (g.city || g.state) profile.push('Address: ' + [prettyName(g.city), g.state].filter(Boolean).join(', '));
  profile.push('EIN: ' + g.ein);

  const reqs = [];
  if (invite === 'yes') reqs.push('Invitation only: the funder reports that it contributes only to preselected organizations.');
  if (g.app_form) reqs.push('Application materials: ' + g.app_form);
  if (g.app_restrictions) reqs.push('Restrictions: ' + g.app_restrictions);

  const desc = [];
  if (pr) {
    desc.push(`${Math.round((pr.edu_share || 0) * 100)}% of grant dollars went to education in tax year ${g.tax_year}.`);
    if (pr.peer_names) desc.push('Recent grantees include organizations similar to MCEL: ' + pr.peer_names + '.');
    if (pr.leader_count) desc.push(`${pr.leader_count} recent grants support school or educator leadership and professional development.`);
    if (pr.equity_count) desc.push(`${pr.equity_count} recent grants name educators or men of color, or educational equity.`);
  }
  desc.push(`Grantees are located in ${g.state_spread || 0} states; most giving goes to ${g.top_states || 'unreported states'}.`);

  const fit = [`PROGRAM FIT: ${rating} for ${joinAnd(programs)}.`];
  if (pr?.peer_names) fit.push(`The funder supports organizations with work similar to MCEL's (${pr.peer_names}), which supports a case for ${programs[0]}.`);
  else if (pr?.leader_count) fit.push(`The funder's education giving includes school and educator leadership development, the focus of ${programs[0]}.`);
  else fit.push(`The funder's education giving is broad; the connection to ${programs[0]} rests on its support for K-12 education.`);
  fit.push(`Typical grants average ${money(g.grant_avg)}, above MCEL's $10,000 minimum.`);
  fit.push(invite === 'yes' ? 'The funder gives only to preselected organizations, so an introduction is the first step.'
    : 'Whether the funder provides program or general operating support is not yet confirmed.');

  const action = (invite === 'yes' ? 'RELATIONSHIP / INTRODUCTION NEEDED. ' : '') +
    'Verify current guidelines, eligibility, budget limits and 2027 dates on the funder\'s website.';

  return {
    id, list_id: listId, ein: g.ein, funder: name, tier, ai_tier: suggested,
    cycle: g.app_deadlines ? 'Stated deadlines: ' + g.app_deadlines : '',
    program: programs.join(', '), profile: profile.join('\n'), grant_name: name,
    amount: `Average grant ${money(g.grant_avg)}; median ${money(g.grant_median)}; ${money(g.total_paid)} paid in tax year ${g.tax_year}.`,
    avg_grant: String(g.grant_avg || ''), requirements: reqs.join('\n'), description: desc.join(' '),
    owner: 'Unique Alston', deadline_text: g.app_deadlines || '', deadline_iso: '', date_status: '',
    submission_date: '', action, status: 'Not Yet Started', notes: fit.join(' '),
    geo_scope: pr?.geo || '', invite_only: invite, comparable: pr?.comparables || 'unknown',
    verified_on: '', verified_via: '', source: 'irs-discovery', on_sheet: pr?.tracked ? 1 : 0, seen: 1,
    first_found: today, extra: null, updated_at: now,
  };
}

module.exports = { buildFunderFromProspect, prettyName, pickPrograms };
