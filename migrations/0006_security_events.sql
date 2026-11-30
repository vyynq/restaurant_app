-- 0006_security_events: security event log and detection alerts (threat T10).
--
-- The application can only APPEND events: no SELECT, UPDATE or DELETE. An attacker who takes
-- over the app cannot read the log to see what was noticed, nor erase their traces.
-- Detection runs with a separate role (security_detector) that reads events and writes alerts.

CREATE TABLE security_events (
  id             bigserial PRIMARY KEY,
  at             timestamptz NOT NULL DEFAULT now(),
  type           text NOT NULL,                 -- e.g. auth.sign_in.failure, honeytoken.triggered
  severity       text NOT NULL CHECK (severity IN ('info', 'low', 'medium', 'high', 'critical')),
  restaurant_id  uuid,                          -- no foreign key: events outlive deleted tenants
  actor          text,                          -- email or user id when known
  ip             text,
  user_agent     text,
  details        jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX security_events_type_at ON security_events (type, at DESC);
CREATE INDEX security_events_ip_at ON security_events (ip, at DESC);

CREATE TABLE security_alerts (
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  rule        text NOT NULL,                    -- detection rule id, e.g. R1-brute-force
  severity    text NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  dedup_key   text NOT NULL,                    -- one alert per rule, subject and time bucket
  summary     text NOT NULL,
  evidence    jsonb NOT NULL DEFAULT '{}',
  UNIQUE (rule, dedup_key)
);

-- The app: append-only.
REVOKE ALL ON security_events, security_alerts FROM app_user;
GRANT INSERT ON security_events TO app_user;
GRANT USAGE ON SEQUENCE security_events_id_seq TO app_user;

-- Detection: reads events, writes alerts. Login and password are set outside migrations.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'security_detector') THEN
    CREATE ROLE security_detector LOGIN NOBYPASSRLS;
  END IF;
END $$;
GRANT USAGE ON SCHEMA public TO security_detector;
GRANT SELECT ON security_events TO security_detector;
GRANT SELECT, INSERT ON security_alerts TO security_detector;
GRANT USAGE ON SEQUENCE security_alerts_id_seq TO security_detector;
