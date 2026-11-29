-- Ценолов 2.0, этап A: «Накопление на скин» и «Аудит сделки». Только новые таблицы (additive).
CREATE TABLE IF NOT EXISTS goals (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  telegram_id    INTEGER NOT NULL,
  item_id        INTEGER NOT NULL REFERENCES items(id),
  wallet         TEXT    NOT NULL,              -- steam | cash
  base_quote_kop INTEGER,                       -- цена цели в момент создания (для «как изменилась цена»)
  base_quote_src TEXT,
  base_quote_at  INTEGER,
  created_at     INTEGER NOT NULL,
  done_at        INTEGER,
  archived_at    INTEGER
);
CREATE INDEX IF NOT EXISTS idx_goals_user ON goals(telegram_id, archived_at);

-- Ручные накопления для цели «внешние деньги»: неизменяемые записи (исправление — отдельной записью со знаком минус).
CREATE TABLE IF NOT EXISTS goal_deposits (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  goal_id     INTEGER NOT NULL REFERENCES goals(id),
  telegram_id INTEGER NOT NULL,
  amount_kop  INTEGER NOT NULL,
  note        TEXT,
  idem_key    TEXT    NOT NULL,
  created_at  INTEGER NOT NULL,
  UNIQUE (telegram_id, idem_key)
);
CREATE INDEX IF NOT EXISTS idx_goal_dep ON goal_deposits(goal_id);

-- Сохранённые аудиты сделок: входные данные и результат (для повторяемости — версия расчёта).
CREATE TABLE IF NOT EXISTS audit_runs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  telegram_id INTEGER NOT NULL,
  item_id     INTEGER,
  input_json  TEXT    NOT NULL,
  result_json TEXT    NOT NULL,
  version     INTEGER NOT NULL DEFAULT 1,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_runs(telegram_id, created_at);
