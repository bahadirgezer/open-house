-- The whole database of a new site. Made by a script, not by hand.
-- Never edited once a database has run it: every change is a new numbered file after it.

-- Homes. One that turned out to be another home points at it (merged_into).
CREATE TABLE properties (
  id TEXT PRIMARY KEY,
  postcode TEXT, street TEXT, number TEXT, box TEXT, lat REAL, lon REAL,
  type TEXT, bedrooms INTEGER, living_m2 INTEGER, plot_m2 INTEGER,
  price INTEGER,
  status TEXT NOT NULL DEFAULT 'for_sale' CHECK (status IN ('for_sale', 'under_option', 'gone')),
  main_photo TEXT,
  user_status_before_hunts TEXT CHECK (user_status_before_hunts IN ('watching', 'visiting', 'offer', 'passed')),
  user_status_at_before_hunts INTEGER,
  merged_into TEXT REFERENCES properties(id),
  first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL
, address_key TEXT, address_slot INTEGER NOT NULL DEFAULT 0, address_id TEXT, identity_version INTEGER, register_checked TEXT, placed_key TEXT);

-- Ads, each in the home it is for. `data` is the ad as it was read, in JSON.
CREATE TABLE listings (
  key TEXT PRIMARY KEY,
  property_id TEXT NOT NULL REFERENCES properties(id),
  source TEXT NOT NULL, source_id TEXT NOT NULL, url TEXT NOT NULL,
  data TEXT NOT NULL,
  hash TEXT NOT NULL, row_hash TEXT NOT NULL,
  price INTEGER, status TEXT,
  missed_runs INTEGER NOT NULL DEFAULT 0, gone INTEGER NOT NULL DEFAULT 0,
  first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL,
  seen_in_search INTEGER,
  epc TEXT GENERATED ALWAYS AS (CASE WHEN substr(upper(trim(json_extract(data, '$.epc_label'))), 1, 1)
    IN ('A', 'B', 'C', 'D', 'E', 'F', 'G') THEN substr(upper(trim(json_extract(data, '$.epc_label'))), 1, 1) END) VIRTUAL,
  garage INTEGER GENERATED ALWAYS AS (CASE WHEN json_extract(data, '$.garage_box') IS NULL
    AND json_extract(data, '$.parking_indoor') IS NULL THEN NULL
    ELSE COALESCE(json_extract(data, '$.garage_box'), 0) + COALESCE(json_extract(data, '$.parking_indoor'), 0) END) VIRTUAL,
  parking INTEGER GENERATED ALWAYS AS (CASE WHEN json_extract(data, '$.garage_box') IS NULL
    AND json_extract(data, '$.parking_indoor') IS NULL AND json_extract(data, '$.parking_outdoor') IS NULL THEN NULL
    ELSE COALESCE(json_extract(data, '$.garage_box'), 0) + COALESCE(json_extract(data, '$.parking_indoor'), 0)
      + COALESCE(json_extract(data, '$.parking_outdoor'), 0) END) VIRTUAL
);

CREATE INDEX listings_property ON listings(property_id);

-- What happened to a home or an ad: new, a price, a status, gone, back.
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id TEXT NOT NULL REFERENCES properties(id),
  listing_key TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('new', 'price', 'status', 'description', 'photos', 'gone', 'relisted')),
  old TEXT, new TEXT,
  ingested_at INTEGER,
  UNIQUE (property_id, listing_key, kind, at)
);

-- Each run of the program, and until when it holds the site for itself.
CREATE TABLE runs (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('sweep', 'normal', 'mac')),
  started INTEGER NOT NULL, finished INTEGER, summary TEXT,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'failed')),
  lease_until INTEGER,
  lease_ms INTEGER,
  sha TEXT, judge_version TEXT
, scope_version INTEGER REFERENCES scopes(version), steps TEXT CHECK (steps IS NULL OR json_valid(steps)), only TEXT REFERENCES hunts(id));

-- Guard: a run writes while another one holds the site.
CREATE TABLE lease_guard (held_by_another_run INTEGER NOT NULL);

-- What a judge was given to read, once, under the hash of its text.
CREATE TABLE inputs (
  hash TEXT PRIMARY KEY, json TEXT NOT NULL, at INTEGER NOT NULL
);

-- What a judge said of a home for a hunt. The latest of each home and hunt is `current`.
CREATE TABLE verdicts (
  id TEXT PRIMARY KEY,
  property_id TEXT NOT NULL REFERENCES properties(id),
  run_id TEXT NOT NULL REFERENCES runs(id), at INTEGER NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('screen', 'assess', 'final')),
  stage_rank INTEGER GENERATED ALWAYS AS (CASE stage WHEN 'screen' THEN 1 WHEN 'assess' THEN 2 ELSE 3 END) VIRTUAL,
  tier TEXT NOT NULL CHECK (tier IN ('opportunity', 'maybe', 'no')),
  score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 100),
  why TEXT NOT NULL,
  tradeoffs TEXT NOT NULL DEFAULT '[]', unknowns TEXT NOT NULL DEFAULT '[]', red_flags TEXT NOT NULL DEFAULT '[]',
  energy TEXT,
  input_hash TEXT NOT NULL CHECK (input_hash <> '') REFERENCES inputs(hash),
  judge_version TEXT NOT NULL CHECK (judge_version <> ''),
  models TEXT NOT NULL, raw TEXT,
  current INTEGER NOT NULL DEFAULT 1
, fit TEXT, hunt_id TEXT NOT NULL DEFAULT 'h_t000000000', places TEXT);

CREATE INDEX verdicts_property ON verdicts(property_id, current);

-- A person's answer on a home: worth a visit (1) or not (-1), and why. One taken back is kept.
CREATE TABLE reactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id TEXT NOT NULL REFERENCES properties(id),
  verdict_id TEXT, at INTEGER NOT NULL,
  thumb INTEGER NOT NULL CHECK (thumb IN (1, -1)), because TEXT,
  reason TEXT,
  undone_at INTEGER
, undone_by TEXT CHECK (undone_by IN ('undo', 'take-back', 'answer')), hunt_id TEXT NOT NULL DEFAULT 'h_t000000000', person_id TEXT NOT NULL DEFAULT 'u_k000000000', restored_at INTEGER);

CREATE INDEX reactions_property ON reactions(property_id, at);

-- A person's notes on a home. One taken away is kept, with when.
CREATE TABLE notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id TEXT NOT NULL REFERENCES properties(id), at INTEGER NOT NULL, body TEXT NOT NULL
, removed_at INTEGER, hunt_id TEXT NOT NULL DEFAULT 'h_t000000000', person_id TEXT NOT NULL DEFAULT 'u_k000000000');

-- How each site answered in each run.
CREATE TABLE source_health (
  run_id TEXT NOT NULL REFERENCES runs(id), source TEXT NOT NULL,
  requests INTEGER NOT NULL, results INTEGER NOT NULL, parse_failures INTEGER NOT NULL, blocks INTEGER NOT NULL,
  outcome TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
  seen INTEGER, read INTEGER,
  fill TEXT NOT NULL DEFAULT '{}', cells INTEGER, covered INTEGER, missed INTEGER, checked INTEGER, gone INTEGER,
  PRIMARY KEY (run_id, source)
);

-- The page a reader could not read, gzipped in base64, for whoever mends the reader.
CREATE TABLE failed_pages (
  run_id TEXT NOT NULL REFERENCES runs(id), source TEXT NOT NULL,
  url TEXT NOT NULL, outcome TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (run_id, source)
);

-- Ads read once and found outside every search, so that they are not read again.
CREATE TABLE out_of_scope (
  key TEXT PRIMARY KEY, row_hash TEXT NOT NULL, last_seen INTEGER NOT NULL
, facts TEXT);

-- Alert mails already read, by their message id.
CREATE TABLE mail_seen (
  id TEXT PRIMARY KEY, source TEXT NOT NULL, at INTEGER NOT NULL,
  outcome TEXT NOT NULL DEFAULT 'ok', listings INTEGER NOT NULL DEFAULT 0
);

-- The site's own few values, by name.
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE UNIQUE INDEX one_home_per_address ON properties(address_key, address_slot) WHERE merged_into IS NULL AND address_key IS NOT NULL;

CREATE UNIQUE INDEX one_home_per_register_id ON properties(address_id, address_slot) WHERE merged_into IS NULL AND address_id IS NOT NULL;

-- Every act of a person on the site, in order. Never changed and never deleted.
CREATE TABLE "actions" (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  property_id TEXT,
  verdict_id TEXT,
  data TEXT NOT NULL,
  asked INTEGER NOT NULL,
  screen TEXT
, hunt_id TEXT NOT NULL DEFAULT 'h_t000000000', person_id TEXT NOT NULL DEFAULT 'u_k000000000');

CREATE TRIGGER actions_never_changed BEFORE UPDATE ON actions BEGIN SELECT RAISE(ABORT, 'an action is never changed'); END;

CREATE TRIGGER actions_never_deleted BEFORE DELETE ON actions BEGIN SELECT RAISE(ABORT, 'an action is never deleted'); END;

CREATE TRIGGER actions_never_replaced BEFORE INSERT ON actions WHEN EXISTS (SELECT 1 FROM actions WHERE id = NEW.id)
  BEGIN SELECT RAISE(ABORT, 'an action is never replaced'); END;

-- A hunt's search, a row for each version.
CREATE TABLE scopes (
  version INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  author TEXT NOT NULL CHECK (author IN ('him', 'accepted', 'start')),
  json TEXT NOT NULL,
  proposal_id TEXT
, hunt_id TEXT NOT NULL DEFAULT 'h_t000000000', person_id TEXT NOT NULL DEFAULT 'u_k000000000');

CREATE TRIGGER scopes_never_changed BEFORE UPDATE ON scopes BEGIN SELECT RAISE(ABORT, 'a version of the search is never changed'); END;

CREATE TRIGGER scopes_never_deleted BEFORE DELETE ON scopes BEGIN SELECT RAISE(ABORT, 'a version of the search is never deleted'); END;

CREATE TRIGGER scopes_never_replaced BEFORE INSERT ON scopes WHEN EXISTS (SELECT 1 FROM scopes WHERE version = NEW.version)
  BEGIN SELECT RAISE(ABORT, 'a version of the search is never replaced'); END;

-- Taps that have landed, by an id the device made: one sent twice counts once.
CREATE TABLE taps (
  id TEXT PRIMARY KEY,
  at INTEGER NOT NULL
, property_id TEXT, sets TEXT) WITHOUT ROWID;

-- Suggested changes to a hunt's guidance or search, and what was decided.
CREATE TABLE "proposals" (
  id TEXT PRIMARY KEY,
  at INTEGER NOT NULL,
  diff TEXT NOT NULL,
  rationale TEXT,
  decision TEXT CHECK (decision IN ('accepted', 'rejected', 'edited')),
  decided_at INTEGER,
  kind TEXT NOT NULL DEFAULT 'preferences' CHECK (kind IN ('preferences', 'scope')),
  text TEXT,
  base_version INTEGER
, hunt_id TEXT NOT NULL DEFAULT 'h_t000000000');

CREATE TRIGGER notes_never_reworded BEFORE UPDATE OF body, at ON notes BEGIN SELECT RAISE(ABORT, 'a note is never changed'); END;

CREATE TRIGGER notes_never_deleted BEFORE DELETE ON notes BEGIN SELECT RAISE(ABORT, 'a note is never deleted'); END;

CREATE TRIGGER notes_removed_once BEFORE UPDATE OF removed_at ON notes WHEN OLD.removed_at IS NOT NULL
  BEGIN SELECT RAISE(ABORT, 'a note is removed once'); END;

CREATE TRIGGER notes_never_replaced BEFORE INSERT ON notes WHEN EXISTS (SELECT 1 FROM notes WHERE id = NEW.id)
  BEGIN SELECT RAISE(ABORT, 'a note is never replaced'); END;

-- Guard: a tap on something that has changed since its page was drawn.
CREATE TABLE stood_guard (changed_since_he_tapped INTEGER NOT NULL);

-- What public maps say of a home's address: its plot, noise and flood risk.
CREATE TABLE place (
  property_id TEXT PRIMARY KEY REFERENCES properties(id),
  looked_up_at INTEGER NOT NULL CHECK (looked_up_at > 0),
  read_lat REAL NOT NULL CHECK (read_lat BETWEEN -90 AND 90),
  read_lon REAL NOT NULL CHECK (read_lon BETWEEN -180 AND 180),
  region TEXT CHECK (region IS NULL OR region IN ('be-vl', 'be-bru')),
  precision TEXT NOT NULL CHECK (precision IN ('exact', 'street', 'none')),
  parcel_capakey TEXT CHECK (parcel_capakey IS NULL OR length(parcel_capakey) BETWEEN 1 AND 40),
  parcel_ring TEXT CHECK (parcel_ring IS NULL OR (json_valid(parcel_ring) AND json_type(parcel_ring) = 'array')),
  parcel_m2 INTEGER CHECK (parcel_m2 IS NULL OR parcel_m2 > 0),
  parcel_source TEXT,
  garden_lat REAL CHECK (garden_lat IS NULL OR garden_lat BETWEEN 49.45 AND 51.55),
  garden_lon REAL CHECK (garden_lon IS NULL OR garden_lon BETWEEN 2.5 AND 6.45),
  noise_front TEXT CHECK (noise_front IS NULL OR noise_front GLOB 'Lden[0-9][0-9]' OR noise_front GLOB 'Lden[0-9][0-9][0-9][0-9]'),
  noise_garden TEXT CHECK (noise_garden IS NULL OR noise_garden GLOB 'Lden[0-9][0-9]' OR noise_garden GLOB 'Lden[0-9][0-9][0-9][0-9]'),
  noise_source TEXT,
  flood_plot INTEGER CHECK (flood_plot IS NULL OR flood_plot IN (0, 1, 2, 3)),
  flood_near INTEGER CHECK (flood_near IS NULL OR flood_near IN (0, 1, 2, 3)),
  flood_source TEXT,
  error TEXT,
  CHECK ((garden_lat IS NULL) = (garden_lon IS NULL)),
  CHECK (noise_garden IS NULL OR garden_lat IS NOT NULL),
  CHECK (region IS NULL OR (read_lat BETWEEN 49.45 AND 51.55 AND read_lon BETWEEN 2.5 AND 6.45)),
  CHECK ((region IS NOT NULL AND precision = 'exact') OR (
    parcel_capakey IS NULL AND parcel_ring IS NULL AND parcel_m2 IS NULL AND parcel_source IS NULL AND garden_lat IS NULL
    AND noise_front IS NULL AND noise_garden IS NULL AND noise_source IS NULL
    AND flood_plot IS NULL AND flood_near IS NULL AND flood_source IS NULL)),
  CHECK (region IS NOT 'be-bru' OR (
    parcel_capakey IS NULL AND parcel_ring IS NULL AND parcel_m2 IS NULL AND parcel_source IS NULL AND garden_lat IS NULL
    AND flood_plot IS NULL AND flood_near IS NULL AND flood_source IS NULL))
) WITHOUT ROWID;

-- Two homes that may be one, the ads of each side, and what a person answered.
CREATE TABLE "match_candidates" (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  a TEXT NOT NULL REFERENCES properties(id), b TEXT NOT NULL REFERENCES properties(id),
  reason TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL,
  ads_a TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(ads_a)),
  ads_b TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(ads_b)),
  decided TEXT CHECK (decided IN ('same', 'different')),
  decided_at INTEGER,
  his_at INTEGER,
  apart INTEGER NOT NULL DEFAULT 0 CHECK (apart IN (0, 1)),
  ended_by INTEGER,
  evidence TEXT,
  later_at INTEGER,
  later_facts TEXT,
  facts TEXT, settled TEXT,
  UNIQUE (a, b), CHECK (a < b),
  CHECK (decided IS NOT 'different' OR apart = 1), CHECK (decided IS NOT 'same' OR apart = 0),
  CHECK (apart = 0 OR his_at IS NOT NULL), CHECK (decided IS NULL OR his_at IS NOT NULL), CHECK (later_at IS NULL OR decided IS NULL)
);

-- Each time two homes were made one, or taken apart again. Never changed.
CREATE TABLE joins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('join', 'apart')),
  kept TEXT NOT NULL,
  absorbed TEXT NOT NULL,
  who TEXT NOT NULL CHECK (who IN ('rule', 'him')),
  rule TEXT,
  run_id TEXT,
  action_id INTEGER,
  listings TEXT NOT NULL,
  carried TEXT NOT NULL DEFAULT '{}',
  undoes INTEGER REFERENCES joins(id)
);

CREATE INDEX joins_kept ON joins(kept, id);

CREATE INDEX joins_absorbed ON joins(absorbed, id);

CREATE TRIGGER joins_never_changed BEFORE UPDATE ON joins BEGIN SELECT RAISE(ABORT, 'a join is never changed'); END;

CREATE TRIGGER joins_never_deleted BEFORE DELETE ON joins BEGIN SELECT RAISE(ABORT, 'a join is never deleted'); END;

CREATE TRIGGER joins_never_replaced BEFORE INSERT ON joins WHEN EXISTS (SELECT 1 FROM joins WHERE id = NEW.id)
  BEGIN SELECT RAISE(ABORT, 'a join is never replaced'); END;

-- Guard: a join or an answer that no longer fits the homes as they are.
CREATE TABLE same_guard (
  moved_meanwhile INTEGER NOT NULL DEFAULT 0,
  into_gone INTEGER NOT NULL DEFAULT 0,
  from_gone INTEGER NOT NULL DEFAULT 0,
  ad_moved INTEGER NOT NULL DEFAULT 0,
  acted_meanwhile INTEGER NOT NULL DEFAULT 0,
  apart_in_one INTEGER NOT NULL DEFAULT 0,
  same_in_two INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX properties_merged_into ON properties(merged_into) WHERE merged_into IS NOT NULL;

CREATE UNIQUE INDEX joins_undoes ON joins(undoes);

CREATE INDEX match_candidates_decided ON match_candidates(id) WHERE decided IS NOT NULL;

CREATE INDEX match_candidates_open ON match_candidates(at, id) WHERE decided IS NULL;

CREATE INDEX actions_same_pair ON actions(json_extract(data, '$.pair'), id) WHERE kind = 'same';

CREATE INDEX properties_first_seen ON properties(first_seen) WHERE merged_into IS NULL;

CREATE INDEX actions_property ON actions(property_id, kind);

CREATE INDEX runs_started ON runs(started);

-- Counters that move with every change, so that the site knows when what it kept is old. One row.
CREATE TABLE data_version (
  one INTEGER PRIMARY KEY CHECK (one = 1),
  data INTEGER NOT NULL,
  answers INTEGER NOT NULL
, unread INTEGER NOT NULL DEFAULT 1, news INTEGER NOT NULL DEFAULT 1, sun INTEGER NOT NULL DEFAULT 1, moved_at INTEGER NOT NULL DEFAULT 0, behind INTEGER NOT NULL DEFAULT 0);

-- Numbers worked out once and kept until their counter moves.
CREATE TABLE cached (
  key TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  value TEXT NOT NULL,
  at INTEGER NOT NULL
);

-- Guard: a verdict written twice with other words, or a final call without its assessment.
CREATE TABLE verdict_guard (
  changed INTEGER NOT NULL DEFAULT 0,
  unconfirmed INTEGER NOT NULL DEFAULT 0
);

-- Each time a person opened a home. Never changed.
CREATE TABLE opens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  property_id TEXT NOT NULL REFERENCES properties(id),
  screen TEXT NOT NULL CHECK (screen IN ('page', 'today', 'all', 'taste', 'push'))
, hunt_id TEXT NOT NULL DEFAULT 'h_t000000000', person_id TEXT NOT NULL DEFAULT 'u_k000000000');

CREATE TRIGGER opens_never_changed BEFORE UPDATE ON opens BEGIN SELECT RAISE(ABORT, 'an open is never changed'); END;

CREATE TRIGGER opens_never_deleted BEFORE DELETE ON opens BEGIN SELECT RAISE(ABORT, 'an open is never deleted'); END;

CREATE TRIGGER opens_never_replaced BEFORE INSERT ON opens WHEN EXISTS (SELECT 1 FROM opens WHERE id = NEW.id)
  BEGIN SELECT RAISE(ABORT, 'an open is never replaced'); END;

CREATE INDEX opens_home ON opens(property_id, at);

CREATE INDEX actions_kind ON actions(kind, at);

CREATE INDEX events_news ON events(COALESCE(ingested_at, at)) WHERE kind IN ('price', 'status', 'gone', 'relisted');

CREATE TRIGGER home_gone_with_its_ads AFTER UPDATE OF gone ON listings
WHEN NEW.gone <> 0 AND OLD.gone = 0
BEGIN
  UPDATE properties SET status = 'gone'
  WHERE id = NEW.property_id AND merged_into IS NULL AND status <> 'gone'
    AND NOT EXISTS (SELECT 1 FROM listings WHERE property_id = NEW.property_id AND gone = 0);
END;

CREATE TRIGGER home_back_with_an_ad AFTER UPDATE OF gone, property_id ON listings
WHEN NEW.gone = 0 AND (OLD.gone <> 0 OR OLD.property_id IS NOT NEW.property_id) AND COALESCE(NEW.status, '') <> 'sold'
BEGIN
  UPDATE properties SET status = CASE WHEN NEW.status = 'under_option' THEN 'under_option' ELSE 'for_sale' END
  WHERE id = NEW.property_id AND merged_into IS NULL AND status = 'gone';
END;

CREATE TRIGGER home_back_with_a_new_ad AFTER INSERT ON listings
WHEN NEW.gone = 0 AND COALESCE(NEW.status, '') <> 'sold'
BEGIN
  UPDATE properties SET status = CASE WHEN NEW.status = 'under_option' THEN 'under_option' ELSE 'for_sale' END
  WHERE id = NEW.property_id AND merged_into IS NULL AND status = 'gone';
END;

-- Devices that take the site's pushes. `proven_at`: a test was seen on it.
CREATE TABLE subscriptions (
  endpoint TEXT PRIMARY KEY CHECK (endpoint LIKE 'https://%'),
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  label TEXT NOT NULL,
  at INTEGER NOT NULL,
  proven_at INTEGER,
  gone_at INTEGER
, person_id TEXT NOT NULL DEFAULT 'u_k000000000');

-- Every push that went out: its words, its way and when it was seen.
CREATE TABLE sends (
  id TEXT PRIMARY KEY,
  at INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('opportunity', 'source', 'silence', 'note', 'test')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  click TEXT,
  via TEXT NOT NULL CHECK (via IN ('app', 'ntfy')),
  found INTEGER NOT NULL,
  items INTEGER NOT NULL,
  endpoint TEXT,
  seen_at INTEGER, person_id TEXT NOT NULL DEFAULT 'u_k000000000',
  CHECK ((kind = 'test') = (endpoint IS NOT NULL)),
  CHECK (kind <> 'test' OR via = 'app'),
  CHECK (seen_at IS NULL OR via = 'app')
);

CREATE INDEX sends_at ON sends(at);

-- A fingerprint of each photo, to recognise the same one in another ad.
CREATE TABLE photo_prints (
  url TEXT PRIMARY KEY CHECK (substr(url, 1, 8) = 'https://' AND length(url) <= 2000),
  print TEXT CHECK (print IS NULL OR (length(print) = 32 AND print NOT GLOB '*[^0-9a-f]*')),
  error TEXT CHECK (error IS NULL OR length(error) BETWEEN 1 AND 300),
  at INTEGER NOT NULL,
  CHECK ((print IS NULL) <> (error IS NULL))
);

CREATE INDEX verdicts_run ON verdicts(run_id, property_id);

CREATE INDEX properties_waiting ON properties(COALESCE(identity_version, -1), id) WHERE merged_into IS NULL;

-- Who can sign in. One of them is the owner.
CREATE TABLE people (
  id TEXT PRIMARY KEY CHECK (length(id) = 12 AND id GLOB 'u_*' AND substr(id, 3) NOT GLOB '*[^a-z0-9]*'),
  email TEXT UNIQUE CHECK (email = lower(email)),
  name TEXT NOT NULL,
  owner INTEGER NOT NULL DEFAULT 0 CHECK (owner IN (0, 1)),
  created INTEGER NOT NULL,
  signed_out_before INTEGER NOT NULL DEFAULT 0,
  removed_at INTEGER, welcomed_at INTEGER, last_hunt TEXT REFERENCES hunts(id),
  CHECK (email IS NOT NULL OR owner = 1)
);

-- House hunts: each has its places, its search, its guidance and its numbers.
CREATE TABLE hunts (
  id TEXT PRIMARY KEY CHECK (length(id) = 12 AND id GLOB 'h_*' AND substr(id, 3) NOT GLOB '*[^a-z0-9]*'),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 9),
  made_by TEXT NOT NULL REFERENCES people(id),
  made_at INTEGER NOT NULL
, stations TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(stations) AND json_type(stations) = 'array'), ride_km REAL NOT NULL DEFAULT 5.0 CHECK (ride_km > 0 AND ride_km <= 50), price_centre INTEGER NOT NULL DEFAULT 350000 CHECK (price_centre BETWEEN 50000 AND 5000000), price_per_km INTEGER NOT NULL DEFAULT 20000 CHECK (price_per_km BETWEEN 1000 AND 1000000), budget_share INTEGER NOT NULL DEFAULT 0 CHECK (budget_share BETWEEN 0 AND 100), calibrated_at INTEGER, renamed_by TEXT REFERENCES people(id), places TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(places) AND json_type(places) = 'array'), places_version INTEGER NOT NULL DEFAULT 0, places_moved INTEGER NOT NULL DEFAULT 0, alert_floor INTEGER NOT NULL DEFAULT 77 CHECK (alert_floor BETWEEN 0 AND 100), push_share INTEGER NOT NULL DEFAULT 3 CHECK (push_share IN (1, 3, 7, 100)), line_down INTEGER, pool INTEGER, pool_at INTEGER, pool_data INTEGER);

-- Who is in which hunt, and whether its pushes reach them.
CREATE TABLE members (
  hunt_id TEXT NOT NULL REFERENCES hunts(id),
  person_id TEXT NOT NULL REFERENCES people(id),
  for_them INTEGER NOT NULL CHECK (for_them IN (0, 1)),
  pushes_on INTEGER NOT NULL DEFAULT 1 CHECK (pushes_on IN (0, 1)),
  added_by TEXT REFERENCES people(id),
  joined INTEGER NOT NULL,
  removed_at INTEGER, known_name TEXT, known_places INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (hunt_id, person_id)
);

CREATE INDEX members_person ON members(person_id);

-- How far a hunt has gone with a home: watching, visiting, offer or passed. NULL: taken away.
CREATE TABLE steps (
  hunt_id TEXT NOT NULL REFERENCES hunts(id),
  property_id TEXT NOT NULL REFERENCES properties(id),
  step TEXT CHECK (step IS NULL OR step IN ('watching', 'visiting', 'offer', 'passed')),
  person_id TEXT NOT NULL REFERENCES people(id),
  at INTEGER NOT NULL,
  PRIMARY KEY (hunt_id, property_id)
);

CREATE INDEX steps_shortlist ON steps(hunt_id, at DESC) WHERE step IN ('watching', 'visiting', 'offer');

-- The sign-in code an address was sent, as a keyed hash.
CREATE TABLE codes (
  email TEXT PRIMARY KEY,
  hash TEXT NOT NULL,
  at INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  used_at INTEGER
);

-- Counts for the limits on sign-in codes, wrong tries, mails and link previews, kept for a day.
CREATE TABLE limits (
  key TEXT NOT NULL,
  at INTEGER NOT NULL
);

CREATE INDEX limits_key ON limits(key, at);

CREATE INDEX limits_at ON limits(at);

-- A person's thumb up or down on one side of a home, such as its light.
CREATE TABLE "marks" (
  hunt_id TEXT NOT NULL DEFAULT 'h_t000000000',
  person_id TEXT NOT NULL DEFAULT 'u_k000000000',
  property_id TEXT NOT NULL REFERENCES properties(id),
  category TEXT NOT NULL,
  value INTEGER NOT NULL CHECK (value IN (1, -1)),
  at INTEGER NOT NULL,
  PRIMARY KEY (property_id, category, hunt_id)
);

-- Every push a hunt decided on, claimed here once before it is sent. `sent_at` NULL: not sent, because it waits or because nobody could be reached.
CREATE TABLE "pushes" (
  hunt_id TEXT NOT NULL DEFAULT 'h_t000000000',
  kind TEXT NOT NULL CHECK (kind IN ('opportunity', 'source', 'silence', 'note')),
  key TEXT NOT NULL,
  at INTEGER NOT NULL, sent_at INTEGER,
  sending_until INTEGER,
  title TEXT NOT NULL, message TEXT NOT NULL, click TEXT, held_below INTEGER CHECK (held_below IS NULL OR held_below BETWEEN 1 AND 100), line INTEGER,
  PRIMARY KEY (kind, key, hunt_id)
);

CREATE INDEX pushes_opportunity_at ON pushes(at) WHERE kind = 'opportunity';

CREATE UNIQUE INDEX verdicts_one_current ON verdicts(hunt_id, property_id) WHERE current = 1;

CREATE INDEX verdicts_current ON verdicts(hunt_id, current, tier, score);

CREATE INDEX reactions_hunt ON reactions(hunt_id, property_id, at);

CREATE INDEX notes_hunt ON notes(hunt_id, property_id);

CREATE INDEX opens_person ON opens(person_id, hunt_id, property_id, at);

CREATE INDEX scopes_hunt ON scopes(hunt_id, version);

-- With which judge, screener and search a run worked for a hunt.
CREATE TABLE run_hunts (
  run_id TEXT NOT NULL REFERENCES runs(id),
  hunt_id TEXT NOT NULL,
  judge_version TEXT, screen_version TEXT, scope_version INTEGER,
  PRIMARY KEY (run_id, hunt_id)
) WITHOUT ROWID;

CREATE INDEX runs_running ON runs(lease_until) WHERE status = 'running';

-- A hunt's guidance, a row for each version. Never changed.
CREATE TABLE "preferences" (
  version INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  author TEXT NOT NULL CHECK (author IN ('him', 'accepted', 'start', 'moved')),
  text TEXT NOT NULL,
  proposal_id TEXT,
  hunt_id TEXT NOT NULL DEFAULT 'h_t000000000',
  person_id TEXT NOT NULL DEFAULT 'u_k000000000'
);

CREATE TRIGGER preferences_never_changed BEFORE UPDATE ON preferences BEGIN SELECT RAISE(ABORT, 'a version of the preferences is never changed'); END;

CREATE TRIGGER preferences_never_deleted BEFORE DELETE ON preferences BEGIN SELECT RAISE(ABORT, 'a version of the preferences is never deleted'); END;

CREATE TRIGGER preferences_never_replaced BEFORE INSERT ON preferences WHEN EXISTS (SELECT 1 FROM preferences WHERE version = NEW.version)
  BEGIN SELECT RAISE(ABORT, 'a version of the preferences is never replaced'); END;

CREATE INDEX preferences_hunt ON preferences(hunt_id, version);

-- Counters of one hunt, as data_version is for the whole site.
CREATE TABLE hunt_versions (
  hunt_id TEXT PRIMARY KEY REFERENCES hunts(id),
  answers INTEGER NOT NULL DEFAULT 1,
  unread INTEGER NOT NULL DEFAULT 1
, pushed INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;

CREATE TRIGGER hunt_versions_made AFTER INSERT ON hunts BEGIN INSERT INTO hunt_versions (hunt_id) VALUES (NEW.id); END;

CREATE INDEX actions_overruled ON actions(hunt_id, at) WHERE kind = 'undo' AND json_extract(data, '$.over') IS NOT NULL;

CREATE INDEX actions_status ON actions(hunt_id, at) WHERE kind = 'status';

CREATE INDEX pushes_hunt_at ON pushes(hunt_id, at) WHERE kind = 'opportunity';

-- A counter for each person in each hunt, for what they have read.
CREATE TABLE reader_versions (
  hunt_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  unread INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (hunt_id, person_id)
) WITHOUT ROWID;

CREATE TRIGGER unread_opened AFTER INSERT ON opens BEGIN
  INSERT INTO reader_versions (hunt_id, person_id, unread) VALUES (NEW.hunt_id, NEW.person_id, 1)
    ON CONFLICT(hunt_id, person_id) DO UPDATE SET unread = unread + 1;
  UPDATE hunt_versions SET unread = unread + 1 WHERE hunt_id = NEW.hunt_id;
END;

CREATE TRIGGER unread_acted AFTER INSERT ON actions BEGIN
  INSERT INTO reader_versions (hunt_id, person_id, unread) VALUES (NEW.hunt_id, NEW.person_id, 1)
    ON CONFLICT(hunt_id, person_id) DO UPDATE SET unread = unread + 1;
  UPDATE hunt_versions SET unread = unread + 1 WHERE hunt_id = NEW.hunt_id;
END;

CREATE TRIGGER unread_told AFTER INSERT ON pushes WHEN NEW.kind = 'opportunity' BEGIN
  UPDATE hunt_versions SET unread = unread + 1, pushed = pushed + 1 WHERE hunt_id = NEW.hunt_id;
END;

CREATE TRIGGER unread_untold AFTER DELETE ON pushes WHEN OLD.kind = 'opportunity' BEGIN
  UPDATE hunt_versions SET unread = unread + 1, pushed = pushed + 1 WHERE hunt_id = OLD.hunt_id;
END;

CREATE TRIGGER unread_retold AFTER UPDATE OF kind, key, at, click, hunt_id ON pushes WHEN NEW.kind = 'opportunity' OR OLD.kind = 'opportunity' BEGIN
  UPDATE hunt_versions SET unread = unread + 1, pushed = pushed + 1 WHERE hunt_id IN (OLD.hunt_id, NEW.hunt_id);
END;

CREATE TRIGGER unread_news AFTER INSERT ON events WHEN NEW.kind IN ('price', 'status', 'gone', 'relisted')
  BEGIN UPDATE data_version SET news = news + 1 WHERE one = 1; END;

CREATE TRIGGER unread_news_moved AFTER UPDATE OF property_id, kind, at, ingested_at, old, new ON events
  WHEN NEW.kind IN ('price', 'status', 'gone', 'relisted') OR OLD.kind IN ('price', 'status', 'gone', 'relisted')
  BEGIN UPDATE data_version SET news = news + 1 WHERE one = 1; END;

CREATE TRIGGER unread_news_gone AFTER DELETE ON events WHEN OLD.kind IN ('price', 'status', 'gone', 'relisted')
  BEGIN UPDATE data_version SET news = news + 1 WHERE one = 1; END;

CREATE TRIGGER member_knows_name AFTER INSERT ON members WHEN NEW.known_name IS NULL BEGIN
  UPDATE members SET known_name = (SELECT name FROM hunts WHERE id = NEW.hunt_id) WHERE hunt_id = NEW.hunt_id AND person_id = NEW.person_id;
END;

-- What each run did for each hunt.
CREATE TABLE run_reports (
  run_id TEXT NOT NULL REFERENCES runs(id), hunt_id TEXT NOT NULL REFERENCES hunts(id),
  judged INTEGER NOT NULL CHECK (judged >= 0), new INTEGER NOT NULL CHECK (new >= 0),
  waiting INTEGER NOT NULL CHECK (waiting >= 0), unchecked INTEGER NOT NULL CHECK (unchecked >= 0),
  places_version INTEGER NOT NULL CHECK (places_version >= 0), only INTEGER NOT NULL CHECK (only IN (0, 1)),
  at INTEGER NOT NULL, PRIMARY KEY (run_id, hunt_id));

CREATE INDEX run_reports_hunt ON run_reports(hunt_id, at);

-- Each save of a hunt's places, and how many homes left or came in.
CREATE TABLE place_changes (
  hunt_id TEXT NOT NULL REFERENCES hunts(id), version INTEGER NOT NULL, by TEXT REFERENCES people(id),
  at INTEGER NOT NULL, what TEXT NOT NULL,
  left_search INTEGER NOT NULL, came_in INTEGER NOT NULL, before TEXT CHECK (before IS NULL OR json_valid(before)), again INTEGER NOT NULL DEFAULT 0, until INTEGER, PRIMARY KEY (hunt_id, version));

CREATE TRIGGER member_knows_places AFTER INSERT ON members
BEGIN UPDATE members SET known_places = (SELECT places_version FROM hunts WHERE id = NEW.hunt_id)
      WHERE hunt_id = NEW.hunt_id AND person_id = NEW.person_id; END;

CREATE INDEX place_changes_moved ON place_changes(hunt_id, version) WHERE left_search > 0 OR came_in > 0;

-- A push still to reach one person. Gone once it went out.
CREATE TABLE deliveries (
  person_id TEXT NOT NULL REFERENCES people(id),
  hunt_id TEXT NOT NULL REFERENCES hunts(id),
  key TEXT NOT NULL,
  at INTEGER NOT NULL,
  sending_until INTEGER,
  PRIMARY KEY (person_id, hunt_id, key)
) WITHOUT ROWID;

CREATE INDEX deliveries_claim ON deliveries(hunt_id, key);

CREATE TRIGGER deliveries_moved AFTER UPDATE OF key ON pushes WHEN OLD.kind = 'opportunity'
  BEGIN UPDATE deliveries SET key = NEW.key WHERE hunt_id = OLD.hunt_id AND key = OLD.key; END;

CREATE TRIGGER deliveries_dropped AFTER DELETE ON pushes WHEN OLD.kind = 'opportunity'
  BEGIN DELETE FROM deliveries WHERE hunt_id = OLD.hunt_id AND key = OLD.key; END;

CREATE INDEX pushes_unsent ON pushes(hunt_id, kind) WHERE sent_at IS NULL;

CREATE INDEX subscriptions_person ON subscriptions(person_id) WHERE proven_at IS NOT NULL AND gone_at IS NULL;

CREATE INDEX sends_person ON sends(person_id, at);

CREATE INDEX properties_postcode ON properties(postcode);

-- How much sun each side of a home gets, worked out from maps of buildings and heights.
CREATE TABLE sun (
  property_id TEXT PRIMARY KEY REFERENCES properties(id),
  looked_up_at INTEGER NOT NULL CHECK (looked_up_at > 0),
  score INTEGER CHECK (score IS NULL OR score BETWEEN 0 AND 100),
  dots TEXT,
  scored TEXT,
  version INTEGER NOT NULL CHECK (version >= 0),
  address_key TEXT,
  asked TEXT,
  building TEXT,
  why TEXT CHECK (why IS NULL OR why IN ('address', 'none', 'two', 'large', 'shut')),
  top INTEGER CHECK (top IS NULL OR top BETWEEN 0 AND 200),
  back INTEGER,
  guessed INTEGER NOT NULL DEFAULT 0,
  x REAL, y REAL, lat REAL, lon REAL,
  error TEXT,
  sides TEXT CHECK (sides IS NULL OR (json_valid(sides) AND json_type(sides) = 'array')),
  plan TEXT CHECK (plan IS NULL OR (json_valid(plan) AND json_type(plan) = 'object')), say TEXT,
  CHECK ((x IS NULL) = (y IS NULL) AND (lat IS NULL) = (lon IS NULL)),
  CHECK (sides IS NULL OR (why IS NULL AND building IS NOT NULL AND lat IS NOT NULL))
);

CREATE INDEX sun_score ON sun(score) WHERE score IS NOT NULL;

-- What a person said of a home's building, floor and rooms. It goes before what was read.
CREATE TABLE sun_set (
  property_id TEXT PRIMARY KEY REFERENCES properties(id),
  at INTEGER NOT NULL CHECK (at > 0),
  person_id TEXT NOT NULL REFERENCES people(id),
  building TEXT,
  floor INTEGER CHECK (floor IS NULL OR floor BETWEEN 0 AND 200),
  rooms TEXT NOT NULL CHECK (json_valid(rooms) AND json_type(rooms) = 'object'),
  undo TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(undo) AND json_type(undo) = 'array')
, word TEXT CHECK (word IS NULL OR (json_valid(word) AND json_type(word) = 'object')));

CREATE INDEX match_candidates_word ON match_candidates(id) WHERE apart = 1 OR decided = 'same';

CREATE INDEX match_candidates_undecided ON match_candidates(at, id) WHERE decided IS NULL AND (his_at IS NOT NULL OR later_at IS NOT NULL);

CREATE INDEX sun_set_at ON sun_set(at);

-- On which side of the building each room is, as read from the photos.
CREATE TABLE sun_read (
  property_id TEXT PRIMARY KEY REFERENCES properties(id),
  read_at INTEGER NOT NULL CHECK (read_at > 0),
  reader TEXT NOT NULL,
  building TEXT NOT NULL,
  ads INTEGER NOT NULL, photos INTEGER NOT NULL,
  why TEXT CHECK (why IS NULL OR why IN ('answer', 'photos', 'refused', 'maps')),
  error TEXT,
  at INTEGER CHECK (at IS NULL OR at > 0),
  outline TEXT,
  rooms TEXT CHECK (rooms IS NULL OR (json_valid(rooms) AND json_type(rooms) = 'object')),
  left_open TEXT CHECK (left_open IS NULL OR (json_valid(left_open) AND json_type(left_open) = 'object')),
  notes TEXT CHECK (notes IS NULL OR (json_valid(notes) AND json_type(notes) = 'object')),
  floor INTEGER CHECK (floor IS NULL OR floor BETWEEN 0 AND 60),
  floor_from TEXT CHECK (floor_from IS NULL OR floor_from IN ('ad', 'plan', 'photos')), looked_of INTEGER, by_room TEXT CHECK (by_room IS NULL OR (json_valid(by_room) AND json_type(by_room) = 'object')),
  CHECK ((at IS NULL) = (outline IS NULL) AND (at IS NULL) = (rooms IS NULL) AND (at IS NULL) = (left_open IS NULL) AND (at IS NULL) = (notes IS NULL))
);

CREATE INDEX joins_apart ON joins(at) WHERE kind = 'apart' AND action_id IS NOT NULL;

-- The rooms of a home and which photo shows which, as read from the photos.
CREATE TABLE home_reads (
  property_id TEXT PRIMARY KEY REFERENCES properties(id),
  read_at INTEGER NOT NULL CHECK (read_at > 0),
  reader TEXT NOT NULL,
  ads TEXT NOT NULL CHECK (json_valid(ads) AND json_type(ads) = 'object'),
  why TEXT CHECK (why IS NULL OR why IN ('answer', 'photos', 'refused', 'portal')),
  error TEXT,
  trace TEXT CHECK (trace IS NULL OR json_valid(trace)),
  at INTEGER CHECK (at IS NULL OR at > 0),
  reading TEXT CHECK (reading IS NULL OR (json_valid(reading) AND json_type(reading) = 'object')),
  CHECK ((at IS NULL) = (reading IS NULL))
);

CREATE TRIGGER gone_guard_on_insert BEFORE INSERT ON listings
WHEN NEW.gone <> 0 AND NEW.missed_runs < 1
BEGIN SELECT RAISE(ABORT, 'gone_guard.too_soon'); END;

CREATE TRIGGER gone_guard_on_update BEFORE UPDATE OF gone, missed_runs ON listings
WHEN NEW.gone <> 0 AND NEW.missed_runs < 1
BEGIN SELECT RAISE(ABORT, 'gone_guard.too_soon'); END;

CREATE INDEX listings_missed ON listings(property_id) WHERE gone = 0 AND missed_runs > 0;

-- What a new site starts with: its owner, one house hunt with no search, no guidance and no place yet, and the site's own counters.
INSERT INTO data_version (one, data, answers) VALUES (1, 1, 1);
INSERT INTO people (id, name, owner, created, welcomed_at) VALUES ('u_k000000000', 'You', 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000, CAST(strftime('%s', 'now') AS INTEGER) * 1000);
INSERT INTO hunts (id, name, made_by, made_at, budget_share) VALUES ('h_t000000000', 'My hunt', 'u_k000000000', CAST(strftime('%s', 'now') AS INTEGER) * 1000, 100);
INSERT INTO members (hunt_id, person_id, for_them, joined) VALUES ('h_t000000000', 'u_k000000000', 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000);
INSERT INTO settings (key, value) VALUES ('deliveries_from', CAST(CAST(strftime('%s', 'now') AS INTEGER) * 1000 AS TEXT));
