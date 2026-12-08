'use strict';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const api = async (path, opts = {}) => {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  if (r.status === 401) { location.href = '/'; throw new Error('Sign in'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || r.statusText), { status: r.status, body: j });
  return j;
};
const PRIORITY_STATES = ['FL', 'GA', 'PA', 'NY', 'NJ', 'MD', 'DC', 'VA', 'TX', 'CA', 'IL', 'MO', 'KS', 'NE', 'IA', 'NC', 'SC'];
const money = (n) => { n = Number(n) || 0; return n >= 1e6 ? '$' + (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e3 ? '$' + Math.round(n / 1e3) + 'K' : '$' + n; };
const title = (s) => String(s || '').replace(/\s+C\/O\b.*$/i, '').toLowerCase().replace(/(^|[\s\-/(])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(And|Of|The|For|In)\b/g, (w, x, i) => i ? w.toLowerCase() : w);

let lists = [], cur = localStorage.getItem('glCur') || '', rows = [], trash = [];

// ---------------- navigation ----------------
document.querySelector('nav').onclick = (e) => {
  const v = e.target.dataset.view; if (!v) return;
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  $('v-discover').hidden = v !== 'discover'; $('v-lists').hidden = v !== 'lists';
  if (v === 'lists') loadRows(); else loadProspects(true);
};

// ---------------- DISCOVER ----------------
let pOff = 0;
$('fstate').innerHTML += PRIORITY_STATES.map((s) => `<option>${s}</option>`).join('');
['fq', 'ftier', 'fgeo', 'fstate', 'favg', 'fpeers', 'fopen', 'ftracked'].forEach((id) => {
  $(id).addEventListener(id === 'fq' ? 'input' : 'change', () => { clearTimeout(window._pt); window._pt = setTimeout(() => loadProspects(true), 250); });
});
$('pmore').onclick = () => loadProspects(false);

async function loadProspects(reset) {
  if (reset) { pOff = 0; $('plist').innerHTML = ''; }
  const q = new URLSearchParams({ limit: 40, offset: pOff });
  if ($('fq').value.trim()) q.set('q', $('fq').value.trim());
  if ($('ftier').value) q.set('tier', $('ftier').value);
  if ($('fgeo').value) q.set('geo', $('fgeo').value);
  if ($('fstate').value) q.set('state', $('fstate').value);
  if ($('favg').value) q.set('minAvg', $('favg').value);
  if ($('fpeers').checked) q.set('peers', '1');
  if ($('fopen').checked) q.set('open', '1');
  if ($('ftracked').checked) q.set('hideTracked', '1');
  const { total, rows: P } = await api('/api/prospects?' + q);
  pOff += P.length;
  $('pcount').textContent = total ? `${total.toLocaleString()} funders match` : 'No funders match. Loosen the filters, or the IRS data has not been loaded yet (see README).';
  $('plist').insertAdjacentHTML('beforeend', P.map(pcard).join(''));
  $('pmore').style.display = pOff < total ? '' : 'none';
}

function pcard(p) {
  const tags = [`<span class="tag ${p.tier === '1' ? 't1' : ''}">Priority ${p.tier}</span>`];
  if (p.invite_only === 1) tags.push('<span class="tag">Relationship</span>');
  if (p.invite_only === 0) tags.push('<span class="tag">Accepts applications</span>');
  if (p.geo === 'national') tags.push('<span class="tag">National</span>');
  if (p.tracked) tags.push('<span class="tag hot">Already on the workbook</span>');
  if (p.funds_mcel) tags.push('<span class="tag hot">Has funded MCEL</span>');
  return `<div class="pcard" data-ein="${esc(p.ein)}">
  <div class="row" style="justify-content:space-between;align-items:flex-start">
   <div><h3>${esc(title(p.name))}</h3>
   <div class="meta">${esc(p.state || '')} · average grant ${money(p.grant_avg)} · ${money(p.total_paid)} paid in ${p.tax_year} · ${Math.round(p.edu_share * 100)}% to education${p.website ? ' · ' + esc(p.website.toLowerCase()) : ''}</div></div>
   <div class="row"><span class="score">score ${p.score}</span><button class="s sm" data-open="${esc(p.ein)}">Grant history</button><button class="p sm" data-add="${esc(p.ein)}">Add to list</button></div></div>
  <div>${tags.join('')}</div>
  <div class="why">${esc(p.reasons)}</div>
  ${p.comparables ? `<div class="comp"><b>Comparable grants:</b> ${esc(p.comparables)}</div>` : ''}
  </div>`;
}

$('plist').onclick = async (e) => {
  const add = e.target.dataset.add, open = e.target.dataset.open;
  if (add) {
    e.target.disabled = true;
    try {
      await api(`/api/prospects/${add}/add`, { method: 'POST', body: { list: $('addto').value } });
      e.target.textContent = 'Added ✓';
      const lname = (lists.find((l) => l.id === $('addto').value) || {}).name;
      e.target.title = 'Added to ' + lname + ' as Priority 2 (unverified) until checked on the funder\'s site.';
      refreshLists();
    } catch (err) { e.target.textContent = err.status === 409 ? 'Already on a list' : 'Error'; }
  }
  if (open) openDrawer(open);
};

async function openDrawer(ein) {
  const d = $('drawer'); d.classList.add('open'); d.innerHTML = '<p class="note">Loading…</p>';
  const { grantmaker: g, prospect: p, grants } = await api('/api/grantmakers/' + ein);
  const kv = [['EIN', g.ein], ['Location', [title(g.city), g.state].filter(Boolean).join(', ')], ['Website', g.website], ['Return', `${g.form}, tax year ${g.tax_year}`],
    ['Assets', money(g.assets)], ['Grants paid', `${money(g.total_paid)} across ${g.grant_count} grants (average ${money(g.grant_avg)}, median ${money(g.grant_median)})`],
    ['Recipient states', `${g.state_spread} states; most to ${g.top_states}`],
    ['Application policy', g.invite_only === 1 ? 'Gives only to preselected organizations' : g.invite_only === 0 ? 'Accepts unsolicited requests' : 'Not stated'],
    ['Contact', [g.app_contact, g.app_phone, g.app_email].filter(Boolean).join(' · ')], ['Application form', g.app_form], ['Deadlines', g.app_deadlines], ['Restrictions', g.app_restrictions],
    ['MCEL peers funded', p ? p.peer_names : g.peer_names]].filter(([, v]) => v);
  d.innerHTML = `<div class="row" style="justify-content:space-between"><h2 style="margin:0">${esc(title(g.name))}</h2><button class="s" id="dclose">Close</button></div>
   <div class="kv">${kv.map(([k, v]) => `<div>${esc(k)}</div><div>${esc(v)}</div>`).join('')}</div>
   <h2>Education, leadership, equity and peer grants (${grants.length})</h2>
   <div class="tw"><table><thead><tr><th>Year</th><th>Recipient</th><th>State</th><th>Amount</th><th>Purpose</th><th></th></tr></thead><tbody>
   ${grants.map((x) => `<tr><td>${x.tax_year}</td><td>${esc(x.recipient)}</td><td>${esc(x.r_state || '')}</td><td>${money(x.amount)}</td><td>${esc(x.purpose || '')}</td><td>${x.peer ? `<span class="tag t1">${x.peer === 'MCEL' ? 'MCEL' : 'Peer'}</span>` : x.leader ? '<span class="tag">Leadership</span>' : x.equity ? '<span class="tag">Equity</span>' : ''}</td></tr>`).join('')}
   </tbody></table></div>`;
  $('dclose').onclick = () => d.classList.remove('open');
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('drawer').classList.remove('open'); });

// ---------------- LISTS ----------------
const F = [['tier', 'Priority'], ['cycle', 'Grant Cycle (Annual/Quarterly)'], ['program', 'MCEL Program'], ['funder', 'Funder'], ['profile', 'Funder Profile (Contact Information)'],
  ['grant_name', 'Grant Name'], ['amount', 'Amount'], ['requirements', 'Application Requirements'], ['description', 'Funding Description (RFP)'], ['owner', 'Owner'],
  ['deadline_text', 'Deadline'], ['submission_date', 'Submission Date'], ['action', 'Action Item'], ['status', 'Status'], ['notes', 'Notes (Passwords/Account access, etc)']];
const WIDE = ['profile', 'requirements', 'description', 'notes', 'action', 'program', 'cycle'];
const LRE = /https?:\/\/[^\s<>"']+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi;
function links(t) { const out = [], seen = new Set(); String(t || '').replace(LRE, (m) => { m = m.replace(/[.,;:)\]]+$/, ''); if (seen.has(m)) return; seen.add(m); const em = !/^https?:/i.test(m); out.push({ href: em ? 'mailto:' + m : m, label: em ? m : m.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '') }); }); return out; }
const lk = (t) => `<div class="lk">${links(t).map((x) => `<a href="${esc(x.href)}" target="_blank" rel="noopener noreferrer">${esc(x.label.length > 60 ? x.label.slice(0, 58) + '…' : x.label)}</a>`).join('')}</div>`;
const vDate = (r) => r.verified_on || '';
const isRel = (r) => String(r.invite_only || '').toLowerCase() === 'yes' || /^RELATIONSHIP \/ INTRODUCTION NEEDED/i.test(r.action || '');
function needList(r) {
  const n = [], num = (v) => parseFloat(String(v || '').replace(/[^0-9.]/g, '')) > 0;
  if (!num(r.avg_grant) && !/\d/.test(r.amount || '')) n.push('grant size');
  if (!r.date_status && !r.deadline_iso) n.push('dates');
  if (!r.geo_scope) n.push('geography');
  if (!r.invite_only && !isRel(r)) n.push('open or invitation-only');
  if (!r.comparable || /^unknown/i.test(r.comparable)) n.push('comparable grant');
  if (!/(Website|Email|Phone):/i.test(r.profile || '')) n.push('contact');
  return n;
}
const days = (r) => r.deadline_iso ? Math.ceil((new Date(r.deadline_iso + 'T23:59:00') - new Date()) / 864e5) : null;

async function refreshLists() {
  lists = await api('/api/lists');
  if (!lists.some((l) => l.id === cur)) cur = lists[0]?.id || '';
  $('addto').innerHTML = lists.map((l) => `<option value="${l.id}" ${l.id === cur ? 'selected' : ''}>${esc(l.name)}</option>`).join('');
  tabs();
}
function tabs() {
  $('tabs').innerHTML = lists.map((l) => `<button class="tab ${l.id === cur ? 'on' : ''}" data-l="${l.id}" title="Double-click to rename"><span>${esc(l.name)}</span><span class="n">${l.n}</span>${l.id === cur && lists.length > 1 ? `<span class="xx" data-del="${l.id}" title="Delete list">×</span>` : ''}</button>`).join('') + '<button class="tab" id="addl">+ Add list</button>';
  const l = lists.find((x) => x.id === cur) || {};
  if (document.activeElement !== $('ldesc')) $('ldesc').value = l.descr || '';
  if (document.activeElement !== $('lcrit')) $('lcrit').value = l.crit || '';
}
function ask(text, fn) { const c = $('cf'); c.style.display = 'block'; c.innerHTML = esc(text) + '<button class="p sm" id="cfy">Yes</button><button class="s sm" id="cfn">Cancel</button>'; $('cfy').onclick = () => { c.style.display = 'none'; fn(); }; $('cfn').onclick = () => { c.style.display = 'none'; }; }
$('tabs').onclick = async (e) => {
  if (e.target.id === 'addl') { const n = lists.length + 1; const { id } = await api('/api/lists', { method: 'POST', body: { name: 'List ' + n } }); cur = id; localStorage.setItem('glCur', cur); await refreshLists(); return loadRows(); }
  const del = e.target.dataset.del;
  if (del) { const l = lists.find((x) => x.id === del); return ask(`Delete "${l.name}" and its ${l.n} funders? This cannot be undone.`, async () => { await api('/api/lists/' + del, { method: 'DELETE' }); await refreshLists(); loadRows(); }); }
  const t = e.target.closest('.tab[data-l]'); if (t && t.dataset.l !== cur) { cur = t.dataset.l; localStorage.setItem('glCur', cur); tabs(); loadRows(); }
};
$('tabs').ondblclick = (e) => {
  const t = e.target.closest('.tab[data-l]'); if (!t) return; const l = lists.find((x) => x.id === t.dataset.l);
  const sp = t.querySelector('span'), inp = document.createElement('input'); inp.value = l.name; sp.replaceWith(inp); inp.focus(); inp.select();
  inp.onclick = (ev) => ev.stopPropagation();
  inp.onkeydown = (ev) => { if (ev.key === 'Enter') inp.blur(); if (ev.key === 'Escape') { inp.value = l.name; inp.blur(); } };
  inp.onblur = async () => { const v = inp.value.trim(); if (v && v !== l.name) await api('/api/lists/' + l.id, { method: 'PATCH', body: { name: v } }); refreshLists(); };
};
['ldesc', 'lcrit'].forEach((id) => $(id).addEventListener('input', () => {
  clearTimeout(window['_t' + id]); window['_t' + id] = setTimeout(() => api('/api/lists/' + cur, { method: 'PATCH', body: { [id === 'ldesc' ? 'descr' : 'crit']: $(id).value } }), 400);
}));

async function loadRows() { if (!cur) await refreshLists(); rows = await api('/api/funders?list=' + encodeURIComponent(cur)); render(); renderRemoved(); }

function render() {
  const vk = (r) => vDate(r) || '';
  rows.sort((a, b) => ((parseInt(a.tier) || 9) - (parseInt(b.tier) || 9)) || (vk(b) > vk(a) ? 1 : vk(b) < vk(a) ? -1 : 0) || String(a.funder).localeCompare(String(b.funder)));
  const V = $('vonly').checked ? rows.filter(vDate) : rows;
  $('tb').innerHTML = V.map((r) => {
    const d = days(r);
    const cells = F.map(([k]) => {
      let badge = '';
      if (k === 'funder') {
        if (r.seen > 1) badge += `<br><span class="tag hot">Repeat · seen ${r.seen}×</span>`;
        if (Number(r.on_sheet)) badge += '<br><span class="tag hot">Already on the workbook</span>';
        if (isRel(r)) badge += '<br><span class="tag">Relationship</span>';
        if (!vDate(r) && needList(r).length) badge += `<br><span class="tag hot">Needs verification: ${esc(needList(r).join(', '))}</span>`;
        if (r.comparable) badge += `<div class="note" style="font-size:12px;margin-top:4px">Comparable grant: ${esc(r.comparable)}</div>`;
        if (r.ein) badge += `<div><a href="#" data-gm="${esc(r.ein)}" style="font-size:12px">Grant history</a></div>`;
      }
      if (k === 'tier' && !vDate(r) && String(r.ai_tier) === '1' && String(r.tier) === '2') badge = '<br><span class="tag">Capped at 2 until verified</span>';
      if (k === 'deadline_text' && d !== null) badge = d >= 0 ? `<br><span class="tag ${d <= 21 ? 'hot' : ''}">${d <= 21 ? 'Due in ' : ''}${d} days</span>` : '<br><span class="tag hot">Passed</span>';
      return `<td class="${WIDE.includes(k) ? 'wide' : ''}" data-k="${k}"><div contenteditable="plaintext-only">${esc(r[k])}</div>${lk(r[k])}${badge}</td>`;
    }).join('');
    const v = vDate(r);
    const vcell = v ? `<td style="text-align:center;white-space:nowrap"><span class="tag" style="font-size:15px">✓</span><div class="note" style="font-size:11px">${esc(v)}</div><div class="note" style="font-size:11px">${esc(r.verified_via || '')}</div></td>`
      : '<td style="text-align:center"><span class="tag hot" style="font-size:15px">○</span><div class="note" style="font-size:11px;color:var(--warn)">Unverified</div></td>';
    return `<tr data-id="${esc(r.id)}" class="${d !== null && d >= 0 && d <= 21 ? 'soon' : ''}">${vcell}${cells}<td><button class="x" data-r="${esc(r.id)}" title="Remove">×</button></td></tr>`;
  }).join('');
  $('m3').textContent = V.length ? '' : rows.length ? 'No verified funders in this list yet. Untick Verified only to see all rows.' : 'Nothing in this list yet. Add funders from Discover.';
  $('count').textContent = rows.length ? (V.length < rows.length ? `(${V.length} of ${rows.length} shown)` : `(${rows.length} in this list)`) : '';
  const nd = rows.filter((r) => !vDate(r)).length; $('rsq').textContent = nd ? `Research request (${nd})` : 'Research request';
}
$('vonly').onchange = render;

const pend = new Map();
$('tb').addEventListener('input', (e) => {
  const td = e.target.closest('td[data-k]'); if (!td) return;
  const id = td.parentNode.dataset.id, k = td.dataset.k, r = rows.find((x) => x.id === id); if (!r) return;
  r[k] = e.target.innerText;
  const l = td.querySelector('.lk'); if (l) l.outerHTML = lk(r[k]);
  if (!pend.has(id)) pend.set(id, {}); pend.get(id)[k] = r[k];
  $('count').dataset.saving = '1'; clearTimeout(window._sv); window._sv = setTimeout(flush, 500);
});
async function flush() {
  const items = [...pend.entries()]; pend.clear();
  for (const [id, body] of items) { try { await api('/api/funders/' + encodeURIComponent(id), { method: 'PATCH', body }); } catch (e) { $('m3').textContent = 'Not saved: ' + e.message; } }
}
document.addEventListener('focusout', (e) => { if (e.target.closest && e.target.closest('#tb')) flush(); });
window.addEventListener('pagehide', flush);
$('tb').onclick = async (e) => {
  const gm = e.target.dataset.gm; if (gm) { e.preventDefault(); return openDrawer(gm); }
  const id = e.target.dataset.r; if (!id) return;
  const { removed } = await api('/api/funders/' + encodeURIComponent(id), { method: 'DELETE' });
  trash.push(removed); updUndo(); rows = rows.filter((r) => r.id !== id); render(); renderRemoved(); refreshLists();
};
function updUndo() { $('undo').disabled = !trash.length; $('undo').textContent = trash.length ? `Undo delete (${trash.length})` : 'Undo delete'; }
$('undo').onclick = async () => { const r = trash.pop(); updUndo(); if (!r) return; await api('/api/funders/restore', { method: 'POST', body: r }); refreshLists(); loadRows(); };
async function renderRemoved() {
  const R = await api('/api/removed?list=' + encodeURIComponent(cur));
  $('rmv').innerHTML = R.length ? `<details><summary class="note">Removed from this list (${R.length}): kept out of Discover and never re-added</summary>${R.map((v) => `<div class="row" style="margin:4px 0"><span style="flex:1">${esc(v.funder)} <span class="note">· removed ${esc(v.removed_on || '')}</span></span><button class="s sm" data-rs="${esc(v.key)}">Allow again</button></div>`).join('')}</details>` : '';
}
$('rmv').onclick = async (e) => { const k = e.target.dataset.rs; if (k) { await api('/api/removed/' + encodeURIComponent(k), { method: 'DELETE' }); renderRemoved(); } };

// research request, batches of 10 (no API key: paste into Claude Code in the grantlite repo)
let rqB = 0;
$('rsq').onclick = async () => {
  const all = rows.filter((r) => !vDate(r)); if (!all.length) { $('m3').textContent = 'Every funder in this list is verified.'; return; }
  const nb = Math.ceil(all.length / 10); if (rqB >= nb) rqB = 0; const batch = all.slice(rqB * 10, rqB * 10 + 10), bn = ++rqB;
  const txt = `Verify these ${batch.length} funders in Grantlite (list "${(lists.find((l) => l.id === cur) || {}).name}"), following the verify-funders skill in the grantlite repository.
Funder ids: ${batch.map((r) => r.id).join(', ')}
Names: ${batch.map((r) => r.funder).join('; ')}`;
  let ok = false; try { await navigator.clipboard.writeText(txt); ok = true; } catch (e) { /* show instead */ }
  $('m3').textContent = ok ? `Copied batch ${bn} of ${nb}. Paste it into Claude Code in the grantlite repository.${nb > 1 ? ' Click again for the next batch.' : ''}` : txt;
};

// export (Excel)
const sheetName = (n) => String(n).replace(/[\[\]:*?\/\\]/g, '').slice(0, 31) || 'Sheet';
function mkws(V) {
  const ws = XLSX.utils.aoa_to_sheet([F.map((x) => x[1]), ...V.map((r) => F.map(([k]) => r[k] ?? ''))]);
  ws['!cols'] = F.map(([k]) => ({ wch: WIDE.includes(k) ? 50 : k === 'tier' ? 9 : 22 }));
  return ws;
}
const stamp = () => new Date().toISOString().slice(0, 10);
$('exp').onclick = () => { const wb = XLSX.utils.book_new(); const n = sheetName((lists.find((l) => l.id === cur) || {}).name || 'List'); XLSX.utils.book_append_sheet(wb, mkws(rows), n); XLSX.writeFile(wb, `MCEL-${n.replace(/\s+/g, '-')}-${stamp()}.xlsx`); };
$('expAll').onclick = async () => {
  const all = await api('/api/funders'); const wb = XLSX.utils.book_new(), used = new Set();
  lists.forEach((l) => { let n = sheetName(l.name), k = 2; while (used.has(n.toLowerCase())) n = sheetName(l.name).slice(0, 28) + ' ' + k++; used.add(n.toLowerCase()); XLSX.utils.book_append_sheet(wb, mkws(all.filter((r) => r.list_id === l.id)), n); });
  XLSX.writeFile(wb, `MCEL-Grant-Funding-all-lists-${stamp()}.xlsx`);
};

// ---------------- start ----------------
(async () => {
  await refreshLists();
  const s = await api('/api/stats');
  $('dbstat').textContent = s.grantmakers ? `${s.grantmakers.toLocaleString()} grantmakers · ${s.grants.toLocaleString()} grants · tax years ${s.years.a}–${s.years.b}` : 'IRS data not loaded yet';
  loadProspects(true);
})();
