import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../src/webapp/app.html', import.meta.url), 'utf8');
const api = readFileSync(new URL('../src/webapp/api.ts', import.meta.url), 'utf8');
const bt = (s: string, a: string, b: string) => s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a) + a.length));
const specs: Array<[string, boolean]> = [
  ['Screen requests have a per-load revision', /function screenResponse\(/.test(app) && /if \(!current\(\)\) return;/.test(bt(app,'function home()', 'function goldHome'))],
  ['Privacy response is scoped to its sheet', /sheetResponse\('#sc'\)/.test(bt(app,'function privacy()', 'function sitesSheet'))],
  ['Old inventory snapshots are labeled stale', /Сохранённая копия инвентаря/.test(bt(app,'function steamBlock','function bindSteamBlock'))],
  ['Recommendation methodology says seven days', /Через 7 дней смотрит/.test(bt(app,'function recStatsSheet','function dealSheet'))],
  ['Starting untracked sale creates no purchase', !bt(app,'function soldFromSteam','function sellForm').includes("method: 'POST'")],
  ['Named sales transmit and use selected sale date', /date: saleDate/.test(bt(app,'function sellForm','function saleRow')) && /parseDateInput\(r\.date/.test(api)],
  ['Named Steam sales send gross and use wallet fee calculation', /steamGrossKop: st\.pl === 'steam' \? p/.test(app) && /steamNetKop\(gross, wallet\)/.test(api)],
  ['Failed settings restore last confirmed value', /restoreSetting/.test(bt(app,'function settings()', 'function status()'))],
  ['Revised payment rejects blank and server requires a real amount', /k == null \|\| !Number\.isSafeInteger\(k\)/.test(bt(app,'function pendingSheet','function soldSheet')) && /Укажи фактически полученную сумму/.test(api)],
  ['Inventory-origin purchase targets appear in watch list', /x\.source !== 'inventory' \|\| x\.targetKop != null/.test(bt(app,'function market()', 'function addSheet'))],
  ['Pending and sold quantities are separate', /pendingQty/.test(bt(app,'function lotSheet','function refsSave')) && /sold: actualSold, pendingQty/.test(api)],
];
for (const [name, pass] of specs) test(name, () => assert.equal(pass, true));

test('The pending-payment form does not submit an empty override', async () => {
  const values: Record<string, { value?: string; onclick?: () => void }> = {
    '#pcv': { value: '' }, '#pcur': { value: 'UAH' }, '#pok': {}, '#pok2': {}, '#pno': {},
  };
  const writes: unknown[] = [];
  const ctx = {
    $: (q: string) => values[q], api: (_url: string, opt: { body: unknown }) => { writes.push(opt.body); return Promise.resolve({resultKop: 0}); },
    toKopIn: (v: string) => v === '' ? null : +v, sheet: () => {}, sheetResponse: () => () => true,
    skinRun: () => {}, skinTop: () => '', esc: String, uah: String, cls: () => '', ago: String,
    unitsIn: String, CUR: {code: 'UAH'}, curSelect: () => '', haptic: () => {}, closeSheet: () => {}, state: {}, go: () => {}, toast: () => {},
  };
  new Function(...Object.keys(ctx), bt(app, 'function pendingSheet', 'function soldSheet') + "\npendingSheet({id:42,name:'Test skin',receivedKop:12000});")(...Object.values(ctx));
  values['#pok2'].onclick!();
  assert.deepEqual(writes, []);
  values['#pok'].onclick!();
  assert.deepEqual(writes, [{receivedKop: 12000}]);
  await Promise.resolve();
});
