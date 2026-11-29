-- Ценолов 2.0, этап B: симулятор (виртуальный счёт, неизменяемый журнал) и сохранённые маршруты. Только новые таблицы.
CREATE TABLE IF NOT EXISTS paper_accounts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  telegram_id INTEGER NOT NULL,
  start_kop   INTEGER NOT NULL,
  created_at  INTEGER NOT NULL,
  closed_at   INTEGER
);
CREATE INDEX IF NOT EXISTS idx_paper_acc ON paper_accounts(telegram_id, closed_at);
CREATE TABLE IF NOT EXISTS paper_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id  INTEGER NOT NULL REFERENCES paper_accounts(id),
  telegram_id INTEGER NOT NULL,
  kind        TEXT    NOT NULL,              -- buy | sell
  item_id     INTEGER NOT NULL REFERENCES items(id),
  market      TEXT    NOT NULL,
  qty         INTEGER NOT NULL,
  price_kop   INTEGER NOT NULL,              -- цена исполнения за 1 шт. (виртуальная)
  fee_kop     INTEGER NOT NULL,              -- комиссия за всю сделку
  quote_kop   INTEGER NOT NULL,              -- объявление на момент снимка
  quote_at    INTEGER NOT NULL,              -- время снимка цены
  idem_key    TEXT    NOT NULL,
  created_at  INTEGER NOT NULL,
  UNIQUE (telegram_id, idem_key)
);
CREATE INDEX IF NOT EXISTS idx_paper_ev ON paper_events(account_id, created_at);
CREATE TABLE IF NOT EXISTS saved_routes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  telegram_id INTEGER NOT NULL,
  json        TEXT    NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_routes_user ON saved_routes(telegram_id, created_at);
