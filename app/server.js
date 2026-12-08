// Grantlite web app server. No dependencies: Node 22+ built-in http and sqlite.
//   node --no-warnings app/server.js            (http://localhost:3000)
// Environment:
//   PORT                 default 3000
//   GRANTLITE_DB         default db/grantlite.db
//   GRANTLITE_PASSWORD   if set, the app asks for this shared team password
//   GRANTLITE_SECRET     cookie signing secret (set in production)
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { buildFunderFromProspect } = require('./lib/prospect-to-funder');

const ROOT = path.resolve(__dirname, '..');
const DB_PATH = process.env.GRANTLITE_DB || path.join(ROOT, 'db', 'grantlite.db');
const PUBLIC = path.join(__dirname, 'public');
const PASSWORD = process.env.GRANTLITE_PASSWORD || '';
const SECRET = process.env.GRANTLITE_SECRET || crypto.randomBytes(32).toString('hex');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
db.exec(fs.readFileSync(path.join(ROOT, 'db', 'schema.sql'), 'utf8'));
try { db.exec('ALTER TABLE removed ADD COLUMN ein TEXT'); } catch (e) { /* already there */ }
const hasTable = (n) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(n);

// Columns the team may edit from the browser.
const EDITABLE = new Set(['tier', 'cycle', 'program', 'profile', 'grant_name', 'amount', 'requirements',
  'description', 'owner', 'deadline_text', 'deadline_iso', 'date_status', 'submission_date', 'action', 'status',
  'notes', 'geo_scope', 'invite_only', 'comparable', 'verified_on', 'verified_via', 'avg_grant', 'list_id']);

const today = () => new Date().toISOString().slice(0, 10);
const nowIso = () => new Date().toISOString().slice(0, 19);
const slug = (n) => String(n || '').toLowerCase().replace(/&/g, 'and')
  .replace(/\b(the|inc|foundation|fund|trust|corporation|family)\b/g, '').replace(/[^a-z0-9]/g, '').slice(0, 80) || 'x';

// ---------- auth (optional shared password) ----------
const sign = (v) => crypto.createHmac('sha256', SECRET).update(v).digest('hex');
function authed(req) {
  if (!PASSWORD) return true;
  const c = Object.fromEntries((req.headers.cookie || '').split(';').map((s) => s.trim().split('=')));
  const tok = c.gl_session || '';
  const [ts, sig] = tok.split('.');
  return ts && sig && sign(ts) === sig && Date.now() - Number(ts) < 30 * 864e5;
}

// ---------- helpers ----------
function send(res, code, body, type = 'application/json') {
  const data = type === 'application/json' ? JSON.stringify(body) : body;
  res.writeHead(code, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(data);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let b = '';
    req.on('data', (c) => { b += c; if (b.length > 5e6) req.destroy(); });
    req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch (e) { reject(e); } });
  });
}
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
function serveStatic(res, p) {
  const f = path.join(PUBLIC, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
  if (!f.startsWith(PUBLIC) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(res, 404, 'Not found', 'text/plain');
  send(res, 200, fs.readFileSync(f), MIME[path.extname(f)] || 'application/octet-stream');
}

// ---------- routes ----------
const routes = [];
const route = (method, pattern, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn });

route('GET', '/api/lists', () => db.prepare(
  "SELECT l.*, (SELECT count(*) FROM funders f WHERE f.list_id=l.id) AS n FROM lists l ORDER BY ord, name").all());
route('POST', '/api/lists', (req, p, body) => {
  const id = 'l' + Date.now();
  const ord = (db.prepare('SELECT max(ord) m FROM lists').get().m || 0) + 1;
  db.prepare('INSERT INTO lists (id,name,ord) VALUES (?,?,?)').run(id, String(body.name || 'New list').slice(0, 80), ord);
  return { id };
});
route('PATCH', '/api/lists/:id', (req, p, body) => {
  for (const k of ['name', 'descr', 'crit']) if (k in body) db.prepare(`UPDATE lists SET ${k}=? WHERE id=?`).run(String(body[k]), p.id);
  return { ok: true };
});
route('DELETE', '/api/lists/:id', (req, p) => {
  if (db.prepare('SELECT count(*) n FROM lists').get().n <= 1) return [400, { error: 'Keep at least one list.' }];
  db.prepare('DELETE FROM funders WHERE list_id=?').run(p.id);
  db.prepare('DELETE FROM removed WHERE list_id=?').run(p.id);
  db.prepare('DELETE FROM lists WHERE id=?').run(p.id);
  return { ok: true };
});

route('GET', '/api/funders', (req, p, b, q) => q.get('list')
  ? db.prepare('SELECT * FROM funders WHERE list_id=?').all(q.get('list'))
  : db.prepare('SELECT * FROM funders').all());
route('PATCH', '/api/funders/:id', (req, p, body) => {
  const keys = Object.keys(body).filter((k) => EDITABLE.has(k));
  if (!keys.length) return [400, { error: 'Nothing to update.' }];
  db.prepare(`UPDATE funders SET ${keys.map((k) => k + '=?').join(',')}, updated_at=? WHERE id=?`)
    .run(...keys.map((k) => body[k] == null ? null : String(body[k])), nowIso(), p.id);
  return db.prepare('SELECT * FROM funders WHERE id=?').get(p.id) || [404, { error: 'Not found' }];
});
route('DELETE', '/api/funders/:id', (req, p) => {
  const f = db.prepare('SELECT * FROM funders WHERE id=?').get(p.id);
  if (!f) return [404, { error: 'Not found' }];
  db.prepare('INSERT OR REPLACE INTO removed (key,list_id,funder_id,funder,removed_on,ein) VALUES (?,?,?,?,?,?)')
    .run(f.list_id + '__' + f.id, f.list_id, f.id, f.funder, today(), f.ein || null);
  db.prepare('DELETE FROM funders WHERE id=?').run(p.id);
  return { removed: f };
});
route('POST', '/api/funders/restore', (req, p, body) => {
  // body: a full funder row returned by DELETE (undo)
  const f = body || {};
  if (!f.id || !f.funder) return [400, { error: 'Missing funder.' }];
  const cols = Object.keys(f).filter((k) => /^[a-z_]+$/.test(k));
  db.prepare(`INSERT OR REPLACE INTO funders (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`)
    .run(...cols.map((k) => f[k] == null ? null : f[k]));
  db.prepare('DELETE FROM removed WHERE key=?').run(f.list_id + '__' + f.id);
  return { ok: true };
});

route('GET', '/api/removed', (req, p, b, q) => db.prepare('SELECT * FROM removed WHERE list_id=? ORDER BY removed_on DESC').all(q.get('list') || ''));
route('DELETE', '/api/removed/:key', (req, p) => { db.prepare('DELETE FROM removed WHERE key=?').run(decodeURIComponent(p.key)); return { ok: true }; });

route('GET', '/api/stats', () => {
  const s = { prospects: 0, grantmakers: 0, grants: 0, batches: 0 };
  if (hasTable('prospects')) s.prospects = db.prepare('SELECT count(*) n FROM prospects').get().n;
  s.grantmakers = db.prepare('SELECT count(*) n FROM grantmakers').get().n;
  s.grants = db.prepare('SELECT count(*) n FROM grants').get().n;
  s.batches = db.prepare('SELECT count(*) n FROM ingest_log').get().n;
  s.years = db.prepare('SELECT min(tax_year) a, max(tax_year) b FROM grantmakers').get();
  return s;
});

route('GET', '/api/prospects', (req, p, b, q) => {
  if (!hasTable('prospects')) return { total: 0, rows: [] };
  const where = [], args = [];
  if (q.get('tier')) { where.push('tier<=?'); args.push(q.get('tier')); }
  if (q.get('geo')) { where.push('geo=?'); args.push(q.get('geo')); }
  if (q.get('state')) { where.push('(state=? OR geo=\'national\')'); args.push(q.get('state')); }
  if (q.get('open') === '1') where.push('invite_only=0');
  if (q.get('peers') === '1') where.push('peer_count>0');
  if (q.get('hideTracked') === '1') where.push('tracked=0 AND funds_mcel=0');
  if (q.get('minAvg')) { where.push('grant_avg>=?'); args.push(Number(q.get('minAvg'))); }
  if (q.get('q')) { where.push('(name LIKE ? OR peer_names LIKE ? OR comparables LIKE ?)'); const s = '%' + q.get('q') + '%'; args.push(s, s, s); }
  // hide prospects already added to any list, and ones removed from the current list
  where.push("lower(name) NOT IN (SELECT lower(funder) FROM funders) AND ein NOT IN (SELECT ifnull(ein,'') FROM funders)");
  // anything the team removed from any list stays out of discovery
  where.push("ein NOT IN (SELECT ifnull(ein,'') FROM removed) AND lower(name) NOT IN (SELECT lower(funder) FROM removed)");
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = db.prepare(`SELECT count(*) n FROM prospects ${w}`).get(...args).n;
  const lim = Math.min(Number(q.get('limit') || 50), 200), off = Number(q.get('offset') || 0);
  const rows = db.prepare(`SELECT * FROM prospects ${w} ORDER BY score DESC LIMIT ? OFFSET ?`).all(...args, lim, off);
  return { total, rows };
});

route('GET', '/api/grantmakers/:ein', (req, p) => {
  const g = db.prepare('SELECT * FROM grantmakers WHERE ein=?').get(p.ein);
  if (!g) return [404, { error: 'Not found' }];
  const prospect = hasTable('prospects') ? db.prepare('SELECT * FROM prospects WHERE ein=?').get(p.ein) : null;
  const grants = db.prepare('SELECT tax_year, recipient, r_city, r_state, amount, purpose, edu, leader, equity, peer FROM grants WHERE ein=? ORDER BY tax_year DESC, (peer IS NOT NULL) DESC, leader DESC, amount DESC LIMIT 400').all(p.ein);
  return { grantmaker: g, prospect, grants };
});

route('POST', '/api/prospects/:ein/add', (req, p, body) => {
  const g = db.prepare('SELECT * FROM grantmakers WHERE ein=?').get(p.ein);
  if (!g) return [404, { error: 'Not found' }];
  const pr = hasTable('prospects') ? db.prepare('SELECT * FROM prospects WHERE ein=?').get(p.ein) : null;
  const listId = body.list || 'l1';
  const id = slug(g.name);
  const ex = db.prepare('SELECT id, list_id FROM funders WHERE id=? OR ein=?').get(id, p.ein);
  if (ex) return [409, { error: 'Already on a list.', list_id: ex.list_id }];
  const row = buildFunderFromProspect(g, pr, { id, listId, today: today(), now: nowIso() });
  const cols = Object.keys(row);
  db.prepare(`INSERT INTO funders (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map((k) => row[k]));
  return row;
});

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/login' && req.method === 'POST') {
      const body = await readBody(req);
      if (PASSWORD && crypto.timingSafeEqual(Buffer.from(sign(String(body.password || ''))), Buffer.from(sign(PASSWORD)))) {
        const ts = String(Date.now());
        res.setHeader('Set-Cookie', `gl_session=${ts}.${sign(ts)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${30 * 86400}`);
        return send(res, 200, { ok: true });
      }
      return send(res, 401, { error: 'Wrong password.' });
    }
    if (!authed(req)) {
      if (url.pathname.startsWith('/api/')) return send(res, 401, { error: 'Sign in first.' });
      return serveStatic(res, 'login.html');
    }
    if (url.pathname.startsWith('/api/')) {
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = url.pathname.match(r.re);
        if (!m) continue;
        const body = ['POST', 'PATCH', 'PUT'].includes(req.method) ? await readBody(req) : {};
        const out = await r.fn(req, m.groups || {}, body, url.searchParams);
        return Array.isArray(out) && typeof out[0] === 'number' ? send(res, out[0], out[1]) : send(res, 200, out);
      }
      return send(res, 404, { error: 'No such endpoint.' });
    }
    return serveStatic(res, url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
  } catch (e) {
    console.error(e);
    send(res, 500, { error: String(e.message || e) });
  }
});

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  server.listen(port, () => console.log(`Grantlite running at http://localhost:${port}${PASSWORD ? ' (password required)' : ''}`));
}
module.exports = { server, db };
