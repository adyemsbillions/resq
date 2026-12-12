-- Armed-state tracking + tamper events.
--
-- device_state holds ONE row per user: whether RESQ is currently armed on
-- their phone, when it last checked in ("heartbeat"), and the last location
-- and battery level it reported. The staleness sweep (api/armed/sweep.php)
-- reads last_heartbeat_at to decide whether an armed phone has gone silent.
--
-- IMPORTANT: nothing in here ever texts the user's emergency contacts. A
-- stale heartbeat or a tamper event only ever pushes a notification to the
-- user's OWN phone. Contacts are messaged only when the SOS phrase fires,
-- through api/relay.php — that rule is deliberate and must not change here.

CREATE TABLE IF NOT EXISTS device_state (
  user_id INT UNSIGNED PRIMARY KEY,
  armed TINYINT(1) NOT NULL DEFAULT 0,
  armed_at DATETIME NULL,
  last_heartbeat_at DATETIME NULL,
  last_latitude DOUBLE NULL,
  last_longitude DOUBLE NULL,
  last_accuracy DOUBLE NULL,
  battery_level TINYINT NULL,          -- 0-100, or NULL if unknown
  location_services_on TINYINT(1) NULL,
  -- Set once the sweep has already alerted the user about the current silent
  -- stretch, so a phone that stays offline doesn't re-notify every sweep.
  stale_alerted_at DATETIME NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_device_state_armed (armed, last_heartbeat_at),
  CONSTRAINT fk_device_state_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS tamper_events (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  -- 'location_off' | 'went_silent' | 'came_back' | 'low_battery' | 'disarmed_remotely'
  kind VARCHAR(32) NOT NULL,
  detail VARCHAR(255) NULL,
  latitude DOUBLE NULL,
  longitude DOUBLE NULL,
  created_at DATETIME NOT NULL,
  INDEX idx_tamper_user (user_id, created_at),
  CONSTRAINT fk_tamper_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
