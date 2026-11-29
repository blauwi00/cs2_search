-- 29.11.2026: средние продаж Steam из файла CSGO Trader больше не используются (завышали цены до 2 раз).
DELETE FROM steam_avg;
DELETE FROM meta WHERE key IN ('cases_stats');
-- История стоимости инвентаря считалась по этим средним — начинаем заново по ценам площадок, чтобы не было ложного «падения».
DELETE FROM inv_value_daily;
UPDATE site_price_daily SET json = json_remove(json, '$.steamavg') WHERE json LIKE '%steamavg%';
