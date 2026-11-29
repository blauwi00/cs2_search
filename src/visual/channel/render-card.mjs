// Рисует картинку для поста канала по заказу Worker (.cache/card.json) и отправляет её обратно (kind: 'card').
// Браузер — Chrome, который уже есть на раннере GitHub (playwright-core только управляет им).
// Локальная проверка: node render-card.mjs --file card.json --out card.jpg (без отправки).

import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const card = JSON.parse(readFileSync(opt('--file') ?? '.cache/card.json', 'utf8'));

function loadPlaywright() {
  for (const base of ['/tmp/pw/', process.cwd() + '/']) {
    try { return createRequire(base)('playwright-core'); } catch { /* дальше */ }
    try { return createRequire(base)('playwright'); } catch { /* дальше */ }
  }
  throw new Error('playwright-core не найден');
}

import { renderCardHtml } from './templates.mjs';

const { chromium } = loadPlaywright();
const exe = ['/usr/bin/google-chrome', '/usr/bin/chromium-browser'].find((p) => { try { readFileSync(p); return true; } catch { return false; } });
const browser = await chromium.launch(exe && !opt('--out') ? { executablePath: exe } : {});
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.setContent(renderCardHtml(card), { waitUntil: 'load', timeout: 30_000 });
await page.evaluate(() => { document.querySelectorAll('img').forEach(img => { if (!img.complete || !img.naturalWidth) img.parentElement?.remove(); }); });
const fits = await page.evaluate(() => { const main = document.querySelector('.wrap'); const content = document.querySelector('.content'); const foot = document.querySelector('.foot'); return main.scrollHeight <= 631 && content.scrollHeight <= content.clientHeight + 2 && foot.getBoundingClientRect().bottom <= 630; });
if (!fits) { await browser.close(); throw new Error('Card layout overflow; refuse clipped image'); }
await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => undefined);
const jpg = await page.screenshot({ type: 'jpeg', quality: 88 });
await browser.close();

if (opt('--out')) {
  writeFileSync(opt('--out'), jpg);
  console.log('Сохранено:', opt('--out'), jpg.length, 'байт');
} else {
  const res = await fetch(`${process.env.WORKER_URL}/ingest`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Ingest-Secret': process.env.INGEST_SECRET },
    body: JSON.stringify({ kind: 'card', fetchedAt: Math.floor(Date.now() / 1000), id: card.id, jpg: jpg.toString('base64') }),
  });
  console.log('Картинка поста:', card.id, res.status, await res.text());
}
