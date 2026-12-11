import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const html = readFileSync(new URL('../src/webapp/app.html', import.meta.url), 'utf8');
const clip = (a: string, b: string) => html.slice(html.indexOf('function ' + a + '('), html.indexOf('function ' + b + '('));
const flush = () => new Promise(resolve => setImmediate(resolve));
function harness() {
  const calls = new Map<string, { resolve: (value: any) => void; reject: (error: Error) => void }>();
  const timers: (() => void)[] = [];
  const node = () => ({ innerHTML: '', querySelectorAll: () => [] });
  const stack = { active: node() as ReturnType<typeof node> | null };
  const ctx = { stack, clearTimeout() {}, setTimeout: (f: () => void) => timers.push(f),
    $, esc: (x: string) => x, pic: () => '', guessCat: () => '', ICON: {}, BASIS: { listing: 'listing' },
    api: (url: string) => new Promise((resolve, reject) => calls.set(url, {resolve, reject})),
    siteMoney: (n: number) => String(n), ago: () => '', errText: (x: Error) => x.message,
    sheetRevision: 1, sheetStack: 1 };
  function $(sel: string) { return sel === '#pricebox' ? stack.active : null; }
  const hw = html.includes('function sheetResponse(') ? clip('sheetResponse', 'pairButtons') : '';
  runInNewContext(hw + '\n' + clip('bindSearch', 'skinTop') + '\n' + clip('loadPrices', 'sellBoxHtml'), ctx);
  return { calls, timers, stack, ctx, node };
}
test('search renders only the newest response and ignores an error from a cancelled query', async () => {
  const { calls, timers, node, ctx } = harness();
  const out = node(), input = { value: '', oninput() {} };
  const vars = Object.assign(ctx, { input, out });
  runInNewContext('bindSearch(input,out,()=>{}, " ");', vars);
  input.value = 'ak'; input.oninput(); timers.shift()!();
  input.value = 'redline'; input.oninput(); timers.shift()!();
  calls.get('search?q=redline')!.resolve({ results: ['AK-47 | Redline'], catalog: {count: 1} }); await flush();
  calls.get('search?q=ak')!.resolve({ results: ['Old results'], catalog: {count: 1} }); await flush();
  assert.match(out.innerHTML, /AK-47 \| Redline/);
  assert.doesNotMatch(out.innerHTML, /Old results/);
  input.value = 'revolution'; input.oninput(); timers.shift()!();
  input.value = ''; input.oninput(); calls.get('search?q=revolution')!.reject(new Error('Old failure')); await flush();
  assert.equal(out.innerHTML, '');
});
test('a later response for an old card cannot change a different card or a closed one', async () => {
  const { calls, stack, node, ctx } = harness();
  const quote = (kop: number) => ({sites: [], steam: {basis:'listing',kop,url:'https://example.test',prices:{}}});
  runInNewContext('loadPrices("Revolution Case")',ctx);
  stack.active = node(); ctx.sheetRevision++;
  runInNewContext('loadPrices("Dreams & Nightmares Case")',ctx);
  calls.get('prices?name=Dreams%20%26%20Nightmares%20Case')!.resolve(quote(3430)); await flush();
  calls.get('prices?name=Revolution%20Case')!.resolve(quote(585)); await flush();
  assert.match(stack.active.innerHTML,/3430/);
  assert.doesNotMatch(stack.active.innerHTML,/585/);
  runInNewContext('loadPrices("Revolution Case")',ctx);
  ctx.sheetRevision++; ctx.sheetStack=0;
  calls.get('prices?name=Revolution%20Case')!.resolve(quote(100)); await flush();
  assert.match(stack.active.innerHTML,/3430/);
});
