// Условия использования и политика конфиденциальности. Человек принимает их один раз (и заново — при новой версии).
// Это не юридическая консультация: тексты — понятное описание того, как работает бот и кто за что отвечает.

import { PRIVACY_POINTS } from './privacy.ts';

/** Меняется при существенных изменениях текста — тогда бот попросит принять заново. */
export const TERMS_VERSION = '2026-11-04';

export const TERMS_SHORT = [
  'ℹ️ Бот — бесплатный <b>сборник открытой информации</b> о ценах CS2. Не магазин, не посредник, не финансовый советник.',
  '🔗 Бот и его автор <b>не связаны</b> с Valve, Steam и сайтами-площадками (Skinport, Market.CSGO, Waxpeer, LIS-SKINS, CSFloat и др.).',
  '⚠️ Все покупки и продажи ты делаешь <b>сам, на свой страх и риск</b>. Автор не отвечает за убытки, ошибки в ценах, действия сайтов, мошенников, блокировки и угон аккаунта.',
  '🔐 Бот <b>никогда</b> не просит пароль Steam, код Steam Guard, API-ключ или деньги. Если кто-то просит «от имени бота» — это мошенник.',
];

export const TERMS_SECTIONS: { title: string; items: string[] }[] = [
  { title: '1. Что это за сервис', items: [
    'Бесплатный Telegram-бот и мини-приложение, которые собирают открытые цены на предметы CS2 с разных площадок, пересчитывают их с учётом комиссий и показывают подсказки.',
    'Бот ничего не продаёт, не покупает, не хранит твои деньги и предметы, не проводит платежи и обмены.',
  ] },
  { title: '2. Не связаны с площадками', items: [
    'Бот и его автор не являются представителями Valve Corporation, Steam, Skinport, Market.CSGO, Waxpeer, LIS-SKINS, CSFloat или других сайтов. Названия и товарные знаки принадлежат их владельцам и используются только чтобы показать, откуда цена.',
    'Ссылки ведут на сторонние сайты. У каждого свои правила, комиссии, проверки и ограничения (в том числе по возрасту) — соблюдать их твоя ответственность.',
    'Некоторые ссылки — партнёрские (помечены так в приложении): если зарегистрируешься по ним, сайт может платить автору бота процент со своей комиссии. Для тебя цена и условия от этого не меняются. Подсказки бота от партнёрских ссылок не зависят.',
  ] },
  { title: '3. Не финансовый совет', items: [
    'Подсказки «купить / продать / держать», рекомендации сделок и рекомендуемые цены — автоматический расчёт по прошлым данным, а не совет и не гарантия прибыли.',
    'Цены могут быть неточными или устаревшими: площадки меняют цены и комиссии, Steam ограничивает запросы, курсы валют меняются. Всегда проверяй цену на сайте перед сделкой.',
    'Рынок скинов рискованный: цены могут упасть, предмет может не продаться, деньги на балансе Steam нельзя вывести.',
  ] },
  { title: '4. Ответственность', items: [
    'Все решения и сделки ты принимаешь и совершаешь сам, на свой страх и риск.',
    'Автор бота не несёт ответственности за любые убытки и последствия: потерю денег или предметов, ошибки в данных, действия или бездействие сторонних сайтов, мошенничество, блокировки (trade ban, VAC и т.п.), взлом или угон аккаунта Steam или Telegram.',
    'Сервис предоставляется «как есть», бесплатно и без гарантий. Он может работать с перебоями, меняться или быть остановлен в любой момент.',
  ] },
  { title: '5. Безопасность', items: [
    'Бот никогда не попросит пароль Steam, код Steam Guard, cookies, API-ключ, трейд-ссылку, данные карты или перевести деньги.',
    'Вход через Steam идёт только на официальной странице steamcommunity.com. Проверяй адрес сайта в браузере.',
    'Если кто-то пишет тебе «от имени бота» и что-то просит — это мошенник.',
  ] },
  { title: '6. Согласие', items: [
    'Нажимая «Принимаю», ты подтверждаешь, что прочитал эти условия и политику конфиденциальности и принимаешь риски. Не согласен — не пользуйся ботом.',
  ] },
];

export const PRIVACY_SECTIONS: { title: string; items: string[] }[] = [
  { title: 'Какие данные хранятся', items: PRIVACY_POINTS.knows },
  { title: 'Чего бот не получает никогда', items: PRIVACY_POINTS.never },
  { title: 'Зачем', items: [
    'Чтобы бот работал: показывал цены, присылал уведомления, считал прибыль по твоим покупкам и подтягивал открытый инвентарь Steam, а владелец видел, как им пользуются, и мог помочь при ошибках.',
    'Данные не продаются, не передаются для рекламы и не публикуются. В канале — только общие цены, без данных пользователей.',
  ] },
  { title: 'Где хранятся', items: [
    'В базе Cloudflare (на ней работает бот). Сообщения доставляет Telegram. Открытый инвентарь Steam загружает сборщик на GitHub Actions — ему передаётся только SteamID.',
    'Когда ты переходишь на сайт-площадку (в том числе по партнёрской ссылке), этот сайт видит переход по своим правилам. Бот твои данные площадкам не передаёт.',
  ] },
  { title: 'Как удалить', items: [
    'Команда /deletemydata в боте удаляет всё о тебе: настройки, список, покупки, привязку Steam, очередь уведомлений и твои сообщения об ошибках. Записи о пожертвованиях звёздами (сумма и номер платежа) остаются без имени — они нужны Telegram для возврата. Отключить только Steam — в приложении: Инвентарь → «Отключить Steam».',
  ] },
];

const sectionsText = (s: { title: string; items: string[] }[]) => s.flatMap((x) => [`<b>${x.title}</b>`, ...x.items.map((i) => `• ${i}`), '']);

export function termsText(): string {
  return ['<b>📄 Условия использования</b>', '', ...sectionsText(TERMS_SECTIONS), 'Конфиденциальность: /privacy'].join('\n');
}

export function privacyPolicyText(): string {
  return ['<b>🛡 Политика конфиденциальности</b>', '', ...sectionsText(PRIVACY_SECTIONS), 'Условия использования: /terms'].join('\n');
}

export function termsPrompt(): string {
  return ['<b>Перед началом — коротко о главном</b>', '', ...TERMS_SHORT.flatMap((x) => [x, '']), 'Полный текст: /terms · Конфиденциальность: /privacy'].join('\n');
}

/** Удаление всех данных человека (по его команде). */
export function deleteUserStmts(d: D1Database, tid: number): D1PreparedStatement[] {
  const q = (sql: string) => d.prepare(sql).bind(tid);
  return [
    q('DELETE FROM trade_sales WHERE trade_id IN (SELECT id FROM trades WHERE telegram_id = ?)'),
    q('DELETE FROM trades WHERE telegram_id = ?'),
    d.prepare('DELETE FROM meta WHERE key GLOB ?').bind(`invbuy:${tid}:*`),
    q('DELETE FROM goal_deposits WHERE telegram_id = ?'),
    q('DELETE FROM goals WHERE telegram_id = ?'),
    q('DELETE FROM audit_runs WHERE telegram_id = ?'),
    q('DELETE FROM paper_events WHERE telegram_id = ?'),
    q('DELETE FROM paper_accounts WHERE telegram_id = ?'),
    q('DELETE FROM saved_routes WHERE telegram_id = ?'),
    q('DELETE FROM anomaly_mutes WHERE telegram_id = ?'),
    q('DELETE FROM public_profiles WHERE telegram_id = ?'),
    d.prepare('DELETE FROM follows WHERE follower = ? OR target = ?').bind(tid, tid),
    q('DELETE FROM watchlist WHERE telegram_id = ?'),
    q('DELETE FROM steam_inventory WHERE telegram_id = ?'),
    q('DELETE FROM steam_login WHERE telegram_id = ?'),
    q('DELETE FROM outbox WHERE telegram_id = ?'),
    q('DELETE FROM feedback WHERE telegram_id = ?'),
    q('DELETE FROM sell_alerts WHERE telegram_id = ?'),
    q('DELETE FROM rally_trades WHERE telegram_id = ?'),
    q("DELETE FROM cards WHERE id = (SELECT json_extract(value, '$.id') FROM user_settings WHERE telegram_id = ? AND key = 'share_card')"),
    q('UPDATE donations SET name = NULL WHERE telegram_id = ?'),
    q('DELETE FROM hidden_signals WHERE telegram_id = ?'),
    q('DELETE FROM notification_log WHERE telegram_id = ?'),
    q('DELETE FROM user_state WHERE telegram_id = ?'),
    q('DELETE FROM user_settings WHERE telegram_id = ?'),
    q('DELETE FROM users WHERE telegram_id = ?'),
  ];
}
