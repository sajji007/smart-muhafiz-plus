-- Two-step sign-in for staff, browser push, optional SMS and email.
ALTER TABLE staff ADD COLUMN totp_secret TEXT;
ALTER TABLE staff ADD COLUMN totp_on INTEGER NOT NULL DEFAULT 0;
ALTER TABLE staff ADD COLUMN totp_last INTEGER NOT NULL DEFAULT 0;
ALTER TABLE devices ADD COLUMN web_push TEXT;
ALTER TABLE users ADD COLUMN email TEXT;
-- One row per message handed to a paid service. status 'accepted' means the service took it, not that a phone received it.
CREATE TABLE outbound (
  id TEXT PRIMARY KEY, channel TEXT NOT NULL CHECK (channel IN ('sms','email')), user_id TEXT, ref TEXT NOT NULL, purpose TEXT NOT NULL,
  target TEXT NOT NULL, name TEXT, status TEXT NOT NULL CHECK (status IN ('sending','accepted','failed')), created_at INTEGER NOT NULL,
  UNIQUE (ref, purpose, target));
CREATE INDEX ix_outbound_day ON outbound(channel, created_at);
INSERT INTO settings (key,value) VALUES ('sms_daily_limit','50'),('email_daily_limit','90');
INSERT INTO flags (key,enabled,note) VALUES ('sms',0,'Send SOS by SMS to contacts outside the app (needs a paid SMS service on the server)'),('email',0,'Send urgent alerts by email too (needs an email service on the server)');
