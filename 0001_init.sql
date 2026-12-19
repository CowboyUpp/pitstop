CREATE TABLE IF NOT EXISTS faction_roster (
  player_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS processed_races (
  race_id INTEGER PRIMARY KEY,
  submitted_by INTEGER NOT NULL,
  processed_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS records (
  track_id INTEGER NOT NULL,
  car_class TEXT NOT NULL,
  driver_id INTEGER NOT NULL,
  driver_name TEXT NOT NULL,
  best_lap REAL NOT NULL,
  car_name TEXT,
  race_id INTEGER NOT NULL,
  recorded_at INTEGER NOT NULL,
  PRIMARY KEY (track_id, car_class, driver_id)
);

CREATE INDEX IF NOT EXISTS idx_records_board
  ON records (track_id, car_class, best_lap);