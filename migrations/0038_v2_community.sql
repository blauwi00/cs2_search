-- Ценолов 2.0, этап D: публичные профили (только по согласию), подписки, жалобы. Только новые таблицы.
CREATE TABLE IF NOT EXISTS public_profiles (
  telegram_id INTEGER PRIMARY KEY,
  alias       TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  is_public   INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS follows (
  follower    INTEGER NOT NULL,
  target      INTEGER NOT NULL,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (follower, target)
);
CREATE TABLE IF NOT EXISTS profile_reports (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter    INTEGER NOT NULL,
  target      INTEGER NOT NULL,
  reason      TEXT    NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reports_target ON profile_reports(target);
