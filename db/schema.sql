-- Grantlite database schema (SQLite). Safe to run repeatedly.

------------------------------------------------------------------
-- Public giving data built from IRS e-file returns (pipeline/)
------------------------------------------------------------------

-- One row per grantmaker: the latest return processed for that EIN.
CREATE TABLE IF NOT EXISTS grantmakers (
  ein              TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  name_norm        TEXT,
  form             TEXT,            -- 990PF (private foundation) or 990 (public charity, Schedule I)
  city             TEXT,
  state            TEXT,
  website          TEXT,
  tax_year         INTEGER,
  object_id        TEXT,            -- IRS e-file id of the return used
  assets           INTEGER,         -- fair market value (990PF) or total assets (990), end of year
  total_paid       INTEGER,         -- grants paid that year
  grant_count      INTEGER,
  grant_median     INTEGER,
  grant_avg        INTEGER,
  edu_count        INTEGER,         -- grants to education recipients or purposes
  edu_amount       INTEGER,
  leader_count     INTEGER,         -- grants for school or educator leadership
  equity_count     INTEGER,         -- grants naming educators or men of color, or equity
  peer_count       INTEGER,         -- distinct MCEL peers funded
  peer_score       REAL,
  peer_names       TEXT,            -- '; ' separated
  funds_mcel       INTEGER DEFAULT 0,
  state_spread     INTEGER,         -- number of distinct recipient states
  priority_share   REAL,            -- share of grant dollars to MCEL priority states
  top_states       TEXT,
  invite_only      INTEGER,         -- 1 = "contributes only to preselected organizations" (990PF)
  app_contact      TEXT,
  app_phone        TEXT,
  app_email        TEXT,
  app_form         TEXT,
  app_deadlines    TEXT,
  app_restrictions TEXT,
  updated_at       TEXT
);
CREATE INDEX IF NOT EXISTS gm_state ON grantmakers(state);
CREATE INDEX IF NOT EXISTS gm_peer ON grantmakers(peer_score);

-- Individual grants worth keeping: education, leadership, equity or peer grants.
CREATE TABLE IF NOT EXISTS grants (
  ein          TEXT NOT NULL,
  tax_year     INTEGER,
  recipient    TEXT,
  recipient_norm TEXT,
  r_city       TEXT,
  r_state      TEXT,
  amount       INTEGER,
  purpose      TEXT,
  edu          INTEGER,
  leader       INTEGER,
  equity       INTEGER,
  peer         TEXT              -- peer name when the recipient is an MCEL peer
);
CREATE INDEX IF NOT EXISTS g_ein ON grants(ein);
CREATE INDEX IF NOT EXISTS g_peer ON grants(peer);

-- Which return each grantmaker's grants for a tax year came from.
CREATE TABLE IF NOT EXISTS grant_years (
  ein       TEXT NOT NULL,
  tax_year  INTEGER NOT NULL,
  object_id TEXT,
  PRIMARY KEY (ein, tax_year)
);

-- Which IRS bulk files have been processed.
CREATE TABLE IF NOT EXISTS ingest_log (
  batch      TEXT PRIMARY KEY,
  returns    INTEGER,
  grantmakers INTEGER,
  done_at    TEXT
);

------------------------------------------------------------------
-- Team working data (the web app)
------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS lists (
  id    TEXT PRIMARY KEY,
  name  TEXT NOT NULL,
  ord   INTEGER DEFAULT 0,
  descr TEXT DEFAULT '',
  crit  TEXT DEFAULT ''
);

-- One row per funder on a list. Columns mirror the MCEL Grant/Funding tab.
CREATE TABLE IF NOT EXISTS funders (
  id             TEXT PRIMARY KEY,
  list_id        TEXT NOT NULL DEFAULT 'l1',
  ein            TEXT,            -- link to grantmakers when known
  funder         TEXT NOT NULL,
  tier           TEXT,
  ai_tier        TEXT,
  cycle          TEXT,
  program        TEXT,
  profile        TEXT,
  grant_name     TEXT,
  amount         TEXT,
  avg_grant      TEXT,
  requirements   TEXT,
  description    TEXT,
  owner          TEXT,
  deadline_text  TEXT,
  deadline_iso   TEXT,
  date_status    TEXT,
  submission_date TEXT,
  action         TEXT,
  status         TEXT,
  notes          TEXT,
  geo_scope      TEXT,
  invite_only    TEXT,
  comparable     TEXT,
  verified_on    TEXT,
  verified_via   TEXT,
  source         TEXT,            -- artifact, irs-discovery, manual, ...
  on_sheet       INTEGER DEFAULT 0,
  seen           INTEGER DEFAULT 1,
  first_found    TEXT,
  extra          TEXT,            -- JSON for any other fields
  updated_at     TEXT
);
CREATE INDEX IF NOT EXISTS f_list ON funders(list_id);

CREATE TABLE IF NOT EXISTS removed (
  key        TEXT PRIMARY KEY,    -- list_id__funder_id
  list_id    TEXT,
  funder_id  TEXT,
  funder     TEXT,
  removed_on TEXT,
  ein        TEXT
);
