-- Ценолов 2.0, этап C: индексы рынка, радар аномалий, отключённые похожие события. Только новые таблицы.
CREATE TABLE IF NOT EXISTS index_points (
  cat         TEXT    NOT NULL,              -- cases | knives | gloves | stickers | agents
  day         TEXT    NOT NULL,              -- YYYY-MM-DD (UTC, день снимка архива)
  value_milli INTEGER NOT NULL,              -- значение × 1000 (база 100 = 100000)
  n           INTEGER NOT NULL,              -- сколько предметов корзины с ценой в этот день
  basket      INTEGER NOT NULL,              -- размер корзины (фиксирован на базовую дату)
  coverage_bp INTEGER NOT NULL,
  incomplete  INTEGER NOT NULL DEFAULT 0,
  method      TEXT    NOT NULL DEFAULT 'geo-csfloat-v1',
  PRIMARY KEY (cat, day)
);
CREATE TABLE IF NOT EXISTS anomaly_events (
  key         TEXT    PRIMARY KEY,           -- день|предмет (повтор не создаёт дубль)
  day         TEXT    NOT NULL,
  item        TEXT    NOT NULL,
  kind        TEXT    NOT NULL,              -- price (объём и лоты пока не собираются)
  change_bp   INTEGER NOT NULL,
  z_milli     INTEGER,
  confirmed   INTEGER NOT NULL DEFAULT 0,
  markets     INTEGER NOT NULL DEFAULT 0,
  price_cents INTEGER, med_cents INTEGER, obs INTEGER,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_anom_day ON anomaly_events(day);
CREATE TABLE IF NOT EXISTS anomaly_mutes (
  telegram_id INTEGER NOT NULL,
  pattern     TEXT    NOT NULL,              -- название предмета без износа: «похожие» = тот же скин
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (telegram_id, pattern)
);
