-- Smart Muhafiz Plus: base schema (Cloudflare D1 / SQLite). All times are Unix milliseconds.
CREATE TABLE users (
  id TEXT PRIMARY KEY, login TEXT NOT NULL UNIQUE, phone TEXT, name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'adult' CHECK (kind IN ('adult','child')),
  age_band TEXT CHECK (age_band IN ('under13','teen')),
  pass_hash TEXT NOT NULL, recovery_hash TEXT, avatar TEXT,
  lang TEXT NOT NULL DEFAULT 'ur' CHECK (lang IN ('ur','en')), large_text INTEGER NOT NULL DEFAULT 0,
  sos_message TEXT, status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled','deleted')),
  created_at INTEGER NOT NULL, deleted_at INTEGER);
CREATE TABLE staff (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, pass_hash TEXT NOT NULL,
  is_super INTEGER NOT NULL DEFAULT 0, perms TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')), created_at INTEGER NOT NULL);
-- Only a SHA-256 of each token is kept. scope 'device' may only send location/status and collect alerts.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('user','staff')), subject_id TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'full' CHECK (scope IN ('full','device')), parent_hash TEXT, device_id TEXT,
  created_at INTEGER NOT NULL, last_used INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX ix_sessions_subject ON sessions(kind, subject_id);
CREATE TABLE families (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, image TEXT, owner_id TEXT NOT NULL REFERENCES users(id),
  tz_offset INTEGER NOT NULL DEFAULT 300, history_days INTEGER NOT NULL DEFAULT 7,
  local_numbers TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled','archived')),
  created_at INTEGER NOT NULL);
CREATE TABLE members (
  family_id TEXT NOT NULL REFERENCES families(id), user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('owner','guardian','adult','child','elder','caregiver')),
  status TEXT NOT NULL CHECK (status IN ('pending','active','removed')),
  care_for TEXT NOT NULL DEFAULT '[]', child_can_pause INTEGER NOT NULL DEFAULT 0,
  prefs TEXT NOT NULL DEFAULT '{}', joined_at INTEGER NOT NULL, PRIMARY KEY (family_id, user_id));
CREATE INDEX ix_members_user ON members(user_id, status);
CREATE TABLE invites (
  id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id), code_hash TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  uses_left INTEGER NOT NULL DEFAULT 1, revoked_at INTEGER);
-- Consent record + state of location sharing. One row per person per family.
CREATE TABLE shares (
  family_id TEXT NOT NULL REFERENCES families(id), user_id TEXT NOT NULL REFERENCES users(id),
  state TEXT NOT NULL CHECK (state IN ('active','paused','stopped')), audience TEXT NOT NULL DEFAULT '"guardians"',
  started_at INTEGER NOT NULL, expires_at INTEGER, consent_by TEXT NOT NULL, consent_at INTEGER NOT NULL,
  consent_version TEXT NOT NULL, offline_alerted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (family_id, user_id));
CREATE INDEX ix_shares_state ON shares(state, expires_at);
CREATE INDEX ix_shares_user ON shares(user_id, state);
-- A point is stored only for the family and reason (share / journey / sos) that allowed it when it was taken.
CREATE TABLE locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, family_id TEXT NOT NULL, user_id TEXT NOT NULL,
  ctx TEXT NOT NULL CHECK (ctx IN ('share','journey','sos')), ctx_id TEXT NOT NULL,
  lat REAL NOT NULL, lng REAL NOT NULL, acc REAL, battery INTEGER, ts INTEGER NOT NULL, received_at INTEGER NOT NULL,
  UNIQUE (family_id, user_id, ctx, ctx_id, ts));
CREATE INDEX ix_loc_ts ON locations(ts);
CREATE TABLE zones (
  id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id), name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('home','school','college','work','office','relative','other')),
  lat REAL NOT NULL, lng REAL NOT NULL, radius INTEGER NOT NULL, created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL, archived_at INTEGER);
CREATE INDEX ix_zones_family ON zones(family_id, archived_at);
CREATE TABLE zone_rules (
  zone_id TEXT NOT NULL REFERENCES zones(id), user_id TEXT NOT NULL REFERENCES users(id),
  arrive INTEGER NOT NULL DEFAULT 1, depart INTEGER NOT NULL DEFAULT 1, days TEXT NOT NULL DEFAULT '1111111',
  from_time TEXT NOT NULL DEFAULT '00:00', to_time TEXT NOT NULL DEFAULT '23:59', notify TEXT NOT NULL DEFAULT '[]',
  accepted INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'unknown' CHECK (state IN ('unknown','inside','outside')),
  state_at INTEGER, last_ts INTEGER, PRIMARY KEY (zone_id, user_id));
CREATE INDEX ix_zone_rules_user ON zone_rules(user_id);
CREATE TABLE contacts (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL, phone TEXT NOT NULL,
  relation TEXT, level TEXT NOT NULL CHECK (level IN ('primary','secondary','family','caregiver')),
  linked_user_id TEXT, verified_at INTEGER, created_at INTEGER NOT NULL);
CREATE INDEX ix_contacts_user ON contacts(user_id);
CREATE TABLE sos (
  id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id), user_id TEXT NOT NULL REFERENCES users(id),
  message TEXT, status TEXT NOT NULL CHECK (status IN ('active','cancelled','resolved')),
  lat REAL, lng REAL, acc REAL, loc_ts INTEGER, pressed_at INTEGER NOT NULL, created_at INTEGER NOT NULL,
  closed_at INTEGER, closed_by TEXT, close_note TEXT, level INTEGER NOT NULL DEFAULT 1, next_escalation_at INTEGER);
CREATE INDEX ix_sos_family ON sos(family_id, status, created_at);
CREATE INDEX ix_sos_escalate ON sos(status, next_escalation_at);
CREATE INDEX ix_sos_user ON sos(user_id, status);
CREATE TABLE sos_recipients (
  sos_id TEXT NOT NULL REFERENCES sos(id), user_id TEXT NOT NULL, level INTEGER NOT NULL,
  queued_at INTEGER NOT NULL, delivered_at INTEGER, ack_at INTEGER, ack_note TEXT, PRIMARY KEY (sos_id, user_id));
CREATE TABLE checkins (
  id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id), user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('home','school','work','returning','help','safe')), note TEXT,
  recipients TEXT NOT NULL, made_at INTEGER NOT NULL, received_at INTEGER NOT NULL);
CREATE INDEX ix_checkins ON checkins(family_id, user_id, made_at);
CREATE TABLE schedules (
  id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id), user_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL CHECK (type IN ('checkin','medication','appointment','safety')), title TEXT NOT NULL DEFAULT '',
  time TEXT, days TEXT NOT NULL DEFAULT '1111111', once_at INTEGER, grace_min INTEGER NOT NULL DEFAULT 30,
  created_by TEXT NOT NULL, accepted INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 1,
  next_at INTEGER, created_at INTEGER NOT NULL);
CREATE INDEX ix_schedules_next ON schedules(enabled, accepted, next_at);
CREATE INDEX ix_schedules_family ON schedules(family_id);
CREATE TABLE dues (
  schedule_id TEXT NOT NULL REFERENCES schedules(id), due_at INTEGER NOT NULL, deadline INTEGER NOT NULL,
  family_id TEXT NOT NULL, user_id TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('pending','done','missed')),
  PRIMARY KEY (schedule_id, due_at));
CREATE INDEX ix_dues ON dues(status, deadline);
CREATE TABLE journeys (
  id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id), user_id TEXT NOT NULL REFERENCES users(id),
  contacts TEXT NOT NULL, from_label TEXT, dest_label TEXT NOT NULL, dest_lat REAL, dest_lng REAL,
  started_at INTEGER NOT NULL, eta_at INTEGER NOT NULL, reminded INTEGER NOT NULL DEFAULT 0, overdue_at INTEGER,
  status TEXT NOT NULL CHECK (status IN ('active','arrived','cancelled','expired')), ended_at INTEGER);
CREATE INDEX ix_journeys ON journeys(status, eta_at);
CREATE INDEX ix_journeys_user ON journeys(user_id, status);
CREATE TABLE devices (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), platform TEXT NOT NULL, model TEXT, app_version TEXT,
  push_token TEXT, battery INTEGER, loc_perm TEXT, loc_service INTEGER, notif_perm INTEGER, network TEXT,
  low_alerted INTEGER NOT NULL DEFAULT 0, loc_alerted INTEGER NOT NULL DEFAULT 0, last_seen INTEGER NOT NULL, last_sync INTEGER, created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')));
CREATE INDEX ix_devices_user ON devices(user_id);
CREATE TABLE notifications (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), family_id TEXT, cat TEXT NOT NULL, tkey TEXT NOT NULL,
  params TEXT NOT NULL DEFAULT '{}', ref TEXT, urgent INTEGER NOT NULL DEFAULT 0, dedupe TEXT NOT NULL,
  created_at INTEGER NOT NULL, push_status TEXT NOT NULL DEFAULT 'none', push_tries INTEGER NOT NULL DEFAULT 0,
  delivered_at INTEGER, read_at INTEGER, UNIQUE (user_id, dedupe));
CREATE INDEX ix_notif_user ON notifications(user_id, created_at);
CREATE INDEX ix_notif_retry ON notifications(push_status, urgent);
CREATE TABLE templates (key TEXT NOT NULL, lang TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (key, lang));
CREATE TABLE plans (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, name_ur TEXT NOT NULL, price REAL, currency TEXT NOT NULL DEFAULT 'PKR',
  duration_days INTEGER NOT NULL DEFAULT 30, trial_days INTEGER NOT NULL DEFAULT 0, limits TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled','archived')));
CREATE TABLE subscriptions (
  id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id), plan_id TEXT NOT NULL REFERENCES plans(id),
  trial INTEGER NOT NULL DEFAULT 0, starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active','cancelled')), created_at INTEGER NOT NULL);
CREATE INDEX ix_subs ON subscriptions(family_id, status, ends_at);
CREATE TABLE payments (
  id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id), plan_id TEXT NOT NULL REFERENCES plans(id),
  user_id TEXT NOT NULL, amount REAL NOT NULL, currency TEXT NOT NULL, method TEXT NOT NULL, reference TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected')), decided_by TEXT, decided_at INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE tickets (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), family_id TEXT,
  cat TEXT NOT NULL CHECK (cat IN ('technical','recovery','membership','location','sos','subscription','privacy','complaint')),
  subject TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('open','answered','closed')),
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX ix_tickets ON tickets(status, updated_at);
CREATE TABLE ticket_msgs (
  id TEXT PRIMARY KEY, ticket_id TEXT NOT NULL REFERENCES tickets(id), author_kind TEXT NOT NULL, author_id TEXT NOT NULL,
  body TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX ix_ticket_msgs ON ticket_msgs(ticket_id, created_at);
CREATE TABLE flags (key TEXT PRIMARY KEY, enabled INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '');
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE app_versions (
  id TEXT PRIMARY KEY, platform TEXT NOT NULL, version TEXT NOT NULL, code INTEGER NOT NULL, min_code INTEGER NOT NULL DEFAULT 1,
  url TEXT, notes TEXT, status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')), created_at INTEGER NOT NULL);
CREATE TABLE rate (key TEXT PRIMARY KEY, n INTEGER NOT NULL, reset_at INTEGER NOT NULL);
CREATE TABLE audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, actor_kind TEXT NOT NULL, actor_id TEXT NOT NULL,
  family_id TEXT, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '');
CREATE INDEX ix_audit_family ON audit(family_id, ts);
-- Audit records and emergency events cannot be deleted, not even from the admin panel.
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
CREATE TRIGGER sos_no_delete BEFORE DELETE ON sos BEGIN SELECT RAISE(ABORT, 'emergency records are kept'); END;
