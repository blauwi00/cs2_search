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

// Картинки-постеры (декабрь 2026, переделано с нуля): квадрат 1080×1080, у каждой рубрики свой цвет,
// крупный предмет и большие цифры. Никаких «кнопок» и плашек — это не экран приложения, а обложка поста.
const THEME = {
  pulse: ['#0d2a7a', '#040a24', '#8cc8ff'], marketday: ['#0d2a7a', '#040a24', '#8cc8ff'], weekly: ['#12206b', '#05081c', '#a5b4ff'],
  radar: ['#6b0f22', '#14030a', '#ff7a7a'], trends: ['#6b0f22', '#14030a', '#ff7a7a'],
  majorsites: ['#3a2a06', '#0b0803', '#ffcf3f'], spread: ['#05514c', '#021615', '#4ff0cc'], collection: ['#3c0f63', '#0c0418', '#df9bff'],
  ideas: ['#07502e', '#02130a', '#46e89a'], rally: ['#07502e', '#02130a', '#46e89a'], cases: ['#4d3505', '#120c02', '#ffd43b'],
  caseev: ['#5c2a04', '#160901', '#ffa94d'], story: ['#46280f', '#120a04', '#f2b872'], news: ['#1d2b44', '#070b14', '#ffcf6b'],
  guide: ['#f4ecdc', '#e7dcc6', '#d9480f'],
};
const LIGHT = new Set(['guide']);
const KICK = { pulse: 'Пульс рынка', marketday: 'Рынок за сутки', weekly: 'Итоги недели', radar: 'Радар', trends: 'Тренды', majorsites: 'Мейджор', spread: 'Одна вещь — разные цены',
  collection: 'Коллекция дня', ideas: 'Идея дня', rally: 'Симуляция', cases: 'Кейсы', caseev: 'Окупается ли кейс', story: 'История CS2', news: 'Новое в боте', guide: 'Справочник' };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// Картинки Steam: если основной адрес не отдал — пробуем зеркало, если и оно молчит — прячем, без «битой» иконки.
const ALT = "if(!this.dataset.r){this.dataset.r=1;this.src=this.src.replace(/^https:\\/\\/[^/]+\\/economy/,'https://community.fastly.steamstatic.com/economy')}else{this.remove()}";
const pic = (u, cls = '') => (u ? `<img class="${cls}" src="${esc(u)}" onerror="${ALT}">` : '');
const sign = (s) => (/^[−-]/.test(s ?? '') ? 'dn' : /^\+/.test(s ?? '') ? 'up' : '');
const num = (s) => { const m = String(s ?? '').replace(/\s/g, '').replace('−', '-').replace(',', '.').match(/-?\d+(\.\d+)?/); return m ? Number(m[0]) : 0; };
// «AK-47 | Fire Serpent (Field-Tested)» → крупно «Fire Serpent», мелко «AK-47 · Field-Tested».
function split(name) {
  const n = String(name ?? '').replace(/^★ /, '');
  const m = n.match(/^(.*?) \| (.*?)(?: \(([^)]*)\))?$/);
  if (!m) return { main: n, pre: '' };
  return { main: m[2], pre: [m[1], m[3]].filter(Boolean).join(' · ') };
}

function table(items, { imgs = false, rank = false } = {}) {
  return `<div class="tbl">${items.map((x, i) => `<div class="tr">
    ${rank ? `<div class="rk">${String(i + 1).padStart(2, '0')}</div>` : ''}${imgs ? `<div class="ti">${pic(x.img)}</div>` : ''}
    <div class="tn"><div class="t1">${esc(x.name)}</div>${x.sub ? `<div class="t2">${esc(x.sub)}</div>` : ''}</div>
    <div class="tv ${x.upward === true ? 'up' : x.upward === false ? 'dn' : ''}">${esc(x.pill ?? '')}</div></div>`).join('')}</div>`;
}

// Пульс / рынок за сутки / итоги недели: огромная цифра и столбики категорий от нуля в обе стороны.
function numbers(c) {
  const items = (c.items ?? []).slice(0, 6);
  const max = Math.max(0.5, ...items.map((x) => Math.abs(num(x.pill))));
  const bars = items.map((x) => {
    const v = num(x.pill), w = v === 0 ? 0 : Math.max(6, Math.round((Math.abs(v) / max) * 230));
    return `<div class="br"><div class="bn">${esc(x.name)}</div><div class="bz"><div class="b0"></div><div class="bb ${v < 0 ? 'dn' : 'up'}" style="width:${w}px;${v < 0 ? `right:50%` : 'left:50%'}"></div></div><div class="bv ${v < 0 ? 'dn' : v > 0 ? 'up' : ''}">${esc(x.pill)}</div></div>`;
  }).join('');
  return `<div class="huge ${sign(c.big)}" data-fit="w">${esc(c.big ?? '')}</div><div class="hl">${esc(c.bigLabel ?? '')}</div><div class="bars">${bars}</div>`;
}

// Один главный предмет: огромная картинка в луче света, имя крупно.
function heroItem(x, big, label) {
  const nm = split(x.name);
  return `<div class="stage">${x.img ? `<div class="spot"></div>${pic(x.img, 'hero')}` : ''}</div>
    <div class="hname" data-fit="w">${esc(nm.main)}</div>${nm.pre ? `<div class="hpre">${esc(nm.pre)}</div>` : ''}
    ${big ? `<div class="stamp ${sign(big)}"><span data-fit="w">${esc(big)}</span>${label ? `<small>${esc(label)}</small>` : ''}</div>` : ''}`;
}

function stack(first, rest, big, label) {
  const nm = split(first.name);
  return `<div class="duo"><div class="stage">${first.img ? `<div class="spot"></div>${pic(first.img, 'hero')}` : ''}</div>
    <div class="info"><div class="hname" data-fit="w">${esc(nm.main)}</div>${nm.pre ? `<div class="hpre">${esc(nm.pre)}</div>` : ''}
    ${big ? `<div class="stamp ${sign(big)}"><span data-fit="w">${esc(big)}</span>${label ? `<small>${esc(label)}</small>` : ''}</div>` : ''}</div></div>
    ${rest.length ? table(rest.slice(0, 4), { imgs: true }) : ''}`;
}

function body(c) {
  const s = c.slot;
  const items = c.items ?? [];
  if (['pulse', 'marketday', 'weekly'].includes(s) && c.big) return numbers(c);
  if (s === 'spread') {
    return `<div class="split"><div class="left">${heroItem({ name: c.subtitle, img: c.img }, c.big, c.bigLabel)}</div><div class="right">${table(items)}</div></div>`;
  }
  if (s === 'collection') {
    const [first, ...rest] = items;
    return `<h1 data-fit="w">${esc(c.subtitle)}</h1>${first ? stack(first, rest, first.pill, first.sub) : ''}`;
  }
  if (s === 'majorsites') {
    return `<h1 data-fit="w">Singapore 2026</h1><div class="hl" style="margin-top:0">${esc(c.subtitle?.replace(/^Singapore 2026 · /, '') ?? '')}</div><div class="tall">${table(items, { rank: true, imgs: items.some((x) => x.img) })}</div>`;
  }
  if (items.length && (s === 'radar' || items.some((x) => x.img))) {
    const [first, ...rest] = items;
    return stack(first, rest, first.pill, first.sub);
  }
  if (c.deals?.length) {
    const [d, ...rest] = c.deals;
    const nm = split(d.name);
    return `<div class="duo"><div class="stage">${d.img ? `<div class="spot"></div>${pic(d.img, 'hero')}` : ''}</div>
      <div class="info"><div class="hname" data-fit="w">${esc(nm.main)}</div>${nm.pre ? `<div class="hpre">${esc(nm.pre)}</div>` : ''}
      <div class="stamp up"><span data-fit="w">${esc(d.profit)}</span><small>чистыми, после всех комиссий</small></div></div></div>
      <div class="flow row"><div><small>купить · ${esc(d.buy)}</small><b>${esc(d.buyPrice)}</b></div><div class="ar">→</div><div><small>продать · ${esc(d.sell)}</small><b>${esc(d.sellPrice)}</b></div><div><small>доходность</small><b class="up">${esc(d.roi)}</b></div></div>
      ${rest.length ? table(rest.slice(0, 2).map((x) => ({ name: x.name, img: x.img, sub: `${x.buy} ${x.buyPrice} → ${x.sell} ${x.sellPrice}`, pill: x.profit, upward: true })), { imgs: true }) : ''}`;
  }
  if (c.up?.length || c.down?.length) {
    const list = [...(c.up ?? []).map((x) => ({ ...x, pill: x.pct, sub: x.price, upward: true })), ...(c.down ?? []).map((x) => ({ ...x, pill: x.pct, sub: x.price, upward: false }))].slice(0, 6);
    const [first, ...rest] = list;
    return stack(first, rest, first.pill, first.sub);
  }
  if (s === 'caseev') {
    const col = (c.backPct ?? 0) < 70 ? 'dn' : (c.backPct ?? 0) < 100 ? '' : 'up';
    return `<div class="duo"><div class="stage">${c.img ? `<div class="spot"></div>${pic(c.img, 'hero')}` : ''}</div>
      <div class="info"><div class="hname" data-fit="w">${esc(c.subtitle)}</div><div class="stamp ${col}"><span data-fit="w">${esc(c.big)}</span><small>в среднем возвращается от потраченного</small></div></div></div>
      <div class="flow">${(c.lines ?? []).map((l) => `<div><small>${esc(l.k)}</small><b class="mid">${esc(l.v)}</b></div>`).join('')}</div>`;
  }
  if (c.bullets?.length) {
    return `<h1 class="wrapit">${esc(c.title)}</h1><div class="pts">${c.bullets.map((b, i) => `<div><span>${String(i + 1).padStart(2, '0')}</span>${esc(b)}</div>`).join('')}</div>`;
  }
  // Цитата: справочник и история.
  return `${c.img ? `<div class="stage small"><div class="spot"></div>${pic(c.img, 'hero')}</div>` : '<div class="qm">“</div>'}
    <div class="quote" data-fit="h">${esc(c.quote ?? c.title)}</div><div class="qsrc">${esc(s === 'guide' ? c.subtitle : c.title)}</div>`;
}

function html(c) {
  const [bg1, bg2, a] = THEME[c.slot] ?? THEME.news;
  const light = LIGHT.has(c.slot);
  const ink = light ? '#1b1712' : '#ffffff';
  const dim = light ? 'rgba(27,23,18,.62)' : 'rgba(255,255,255,.62)';
  const line = light ? 'rgba(27,23,18,.16)' : 'rgba(255,255,255,.14)';
  const kick = c.slot === 'majorsites' ? 'Мейджор · цены наклеек' : (KICK[c.slot] ?? c.title);
  const noise = `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 .55 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>")`;
  return `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Unbounded:wght@600;800&family=Manrope:wght@500;700;800&display=block" rel="stylesheet">
<style>
*{box-sizing:border-box}html,body{margin:0}
body{width:1080px;height:1080px;overflow:hidden;font-family:Manrope,'DejaVu Sans',sans-serif;color:${ink};position:relative;
  background:radial-gradient(1100px 900px at 85% 0%, ${bg1}, transparent 70%),radial-gradient(900px 700px at 0% 100%, ${bg1}aa, transparent 70%),${bg2}}
body:after{content:'';position:absolute;inset:0;background:${noise};opacity:${light ? '.22' : '.14'};mix-blend-mode:${light ? 'multiply' : 'overlay'};pointer-events:none}
.wrap{position:relative;z-index:1;height:100%;padding:64px 72px 56px;display:flex;flex-direction:column}
.top{display:flex;justify-content:space-between;align-items:baseline;font-weight:800;font-size:22px;letter-spacing:5px;text-transform:uppercase}
.kick{color:${a}}.dt{color:${dim};letter-spacing:2px;font-weight:700}
.main{flex:1;display:flex;flex-direction:column;min-height:0;padding-top:26px}
h1{font-family:Unbounded;font-weight:800;font-size:76px;line-height:1.02;letter-spacing:-2px;margin:0 0 18px;white-space:nowrap}
.huge{font-family:Unbounded;font-weight:800;font-size:250px;line-height:.95;letter-spacing:-10px;white-space:nowrap;margin-top:10px}
.up{color:#46e89a}.dn{color:#ff6b6b}
.hl{font-size:34px;font-weight:700;color:${dim};margin:14px 0 0}
.bars{margin-top:auto;display:flex;flex-direction:column;gap:30px}
.br{display:grid;grid-template-columns:250px 1fr 170px;align-items:center;gap:18px;font-size:38px;font-weight:800}
.bz{position:relative;height:44px}.b0{position:absolute;left:50%;top:-10px;bottom:-10px;width:2px;background:${line}}
.bb{position:absolute;top:0;height:44px}.bb.up{background:#46e89a}.bb.dn{background:#ff6b6b}
.bv{font-family:Unbounded;font-weight:600;font-size:36px;text-align:right}
.split{flex:1;display:flex;gap:44px;min-height:0}.left{flex:1.15;display:flex;flex-direction:column;min-width:0}.right{flex:1;display:flex;flex-direction:column;justify-content:flex-end;min-width:0}
.stage{position:relative;flex:1;min-height:260px;display:flex;align-items:center;justify-content:center}
.stage.small{flex:none;height:330px;margin-bottom:10px}
.spot{position:absolute;width:88%;aspect-ratio:1;border-radius:50%;background:radial-gradient(circle, ${a}66 0%, ${a}22 38%, transparent 68%)}
img.hero{position:relative;max-width:112%;max-height:100%;object-fit:contain;filter:drop-shadow(0 30px 40px rgba(0,0,0,.55))}
.hname{font-family:Unbounded;font-weight:800;font-size:58px;line-height:1.05;letter-spacing:-1.5px;white-space:nowrap}
.hpre{font-size:26px;font-weight:700;color:${dim};margin-top:8px}
.stamp{margin-top:22px;font-family:Unbounded;font-weight:800;font-size:96px;line-height:1;letter-spacing:-3px;color:${a};white-space:nowrap}
.stamp.up{color:#46e89a}.stamp.dn{color:#ff6b6b}.stamp span{display:block}
.stamp small{display:block;white-space:normal;line-height:1.25;font-family:Manrope;font-size:26px;font-weight:700;letter-spacing:0;color:${dim};margin-top:10px}
.tbl{display:flex;flex-direction:column;margin-top:auto}
.duo{flex:1;display:flex;gap:30px;align-items:center;min-height:0}.duo .stage{flex:1.1;height:100%}.duo .info{flex:1;min-width:0}
.tr{display:flex;align-items:center;gap:18px;padding:16px 0;border-top:2px solid ${line}}
.tall{flex:1;display:flex;flex-direction:column}.tall .tbl{flex:1;margin-top:20px}.tall .tr{flex:1}.tall .t1{font-size:34px}.tall .tv{font-size:42px}
.tr:last-child{border-bottom:2px solid ${line}}
.rk{font-family:Unbounded;font-weight:800;font-size:44px;width:84px;color:${a};opacity:.9}
.ti{width:96px;height:72px;flex:none;display:flex;align-items:center;justify-content:center}.ti img{max-width:100%;max-height:100%;filter:drop-shadow(0 8px 12px rgba(0,0,0,.5))}
.tn{flex:1;min-width:0}.t1{font-size:28px;font-weight:800;line-height:1.15;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.t2{font-size:22px;font-weight:700;color:${dim};margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tv{font-family:Unbounded;font-weight:600;font-size:34px;white-space:nowrap}
.flow{display:flex;flex-direction:column;gap:18px;margin-top:18px}.flow.row{flex-direction:row;align-items:flex-end;justify-content:space-between;padding:22px 0;border-top:2px solid ${line}}.flow .ar{font-size:44px;color:${dim}}.flow b.mid{font-size:38px}
h1.wrapit{white-space:normal;font-size:70px}.flow small{display:block;font-size:22px;font-weight:700;color:${dim};text-transform:uppercase;letter-spacing:2px}.flow b{font-family:Unbounded;font-size:52px;font-weight:800}
.qm{font-family:Unbounded;font-weight:800;font-size:300px;line-height:.8;height:190px;color:${a}}
.quote{font-family:Unbounded;font-weight:600;font-size:66px;line-height:1.16;letter-spacing:-1.5px;flex:1;min-height:0;overflow:hidden}
.qsrc{margin-top:22px;padding-top:22px;border-top:3px solid ${a};font-size:30px;font-weight:800}
.pts{display:flex;flex-direction:column;gap:26px;margin-top:auto}.pts div{display:flex;gap:26px;font-size:36px;font-weight:700;line-height:1.25}.pts span{font-family:Unbounded;color:${a};font-size:36px;width:64px;flex:none}
.foot{display:flex;justify-content:space-between;align-items:flex-end;gap:30px;margin-top:30px;font-size:21px;font-weight:700;color:${dim}}
.logo{font-family:Unbounded;font-weight:800;font-size:28px;color:${ink};letter-spacing:-.5px;white-space:nowrap}.logo i{font-style:normal;color:${a}}
</style></head><body><div class="wrap">
<div class="top"><div class="kick">${esc(kick)}</div><div class="dt">${esc(c.date)}</div></div>
<div class="main">${body(c)}</div>
<div class="foot"><div>${esc(c.note ?? '')}</div><div class="logo">Ценолов<i>.</i></div></div>
</div>
<script>
// Длинные названия и цифры уменьшаем, пока не влезут: в ширину (data-fit="w") или в высоту блока (data-fit="h").
window.fit = () => { for (const el of document.querySelectorAll('[data-fit]')) {
  let fs = parseFloat(getComputedStyle(el).fontSize), box = el.parentElement;
  const over = () => el.dataset.fit === 'h' ? el.scrollHeight > el.clientHeight + 1 : el.scrollWidth > (box.clientWidth || el.clientWidth) + 1 || el.getBoundingClientRect().right > box.getBoundingClientRect().right + 1;
  if (el.dataset.fit === 'w') el.style.display = 'inline-block';
  while (over() && fs > 18) { fs -= 2; el.style.fontSize = fs + 'px'; }
  if (el.dataset.fit === 'w') el.style.display = '';
} };
</script></body></html>`;
}

const { chromium } = loadPlaywright();
const exe = ['/usr/bin/google-chrome', '/usr/bin/chromium-browser'].find((p) => { try { readFileSync(p); return true; } catch { return false; } });
const browser = await chromium.launch(exe && !opt('--out') ? { executablePath: exe } : {});
const page = await browser.newPage({ viewport: { width: 1080, height: 1080 }, deviceScaleFactor: 1 });
await page.setContent(html(card), { waitUntil: 'networkidle', timeout: 30_000 }).catch(() => undefined);
await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => undefined);
await page.evaluate(() => window.fit && window.fit()).catch(() => undefined);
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
