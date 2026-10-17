-- Active SOS sessions.
--
-- An SOS no longer ends the moment the first text goes out: it stays ACTIVE
-- until the person confirms they're safe in the app. While active, the phone
-- checks in here every couple of minutes (api/sos/session.php). If it stops —
-- switched off, battery pulled, SIM/data cut, phone smashed — the sweep
-- (api/armed/sweep.php) texts the emergency contacts with the last known
-- location, so switching the phone off can't silence an SOS.
--
-- This is the ONE case where the server messages contacts outside api/relay.php,
-- and only for a phone that is already in an SOS the person triggered.

CREATE TABLE IF NOT EXISTS active_sos (
  user_id INT UNSIGNED PRIMARY KEY,
  incident_id VARCHAR(64) NOT NULL,
  -- Normalized recipient numbers, captured at SOS start so the server can
  -- still reach contacts after the phone is gone.
  recipients_json TEXT NOT NULL,
  started_at DATETIME NOT NULL,
  last_seen_at DATETIME NOT NULL,
  last_latitude DOUBLE NULL,
  last_longitude DOUBLE NULL,
  last_location_at DATETIME NULL,
  location_services_on TINYINT(1) NULL,
  -- Set once contacts have been told the phone went dark, so a phone that
  -- stays off doesn't re-text them every sweep. Cleared when it checks in.
  dark_alerted_at DATETIME NULL,
  INDEX idx_active_sos_seen (last_seen_at),
  CONSTRAINT fk_active_sos_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
