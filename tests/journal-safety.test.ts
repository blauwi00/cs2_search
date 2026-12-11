import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { migratedDb, testEnv } from './helpers.ts';
import { signInitData } from '../src/webapp/auth.ts';
import { handleAppApi } from '../src/webapp/api.ts';
import { handleIngest } from '../src/ingest.ts';
import * as db from '../src/storage/db.ts';

const now = Date.parse('2026-12-11T12:00:00Z') / 1000;
const uid = 436721;
async function setup() {
  const d = migratedDb();
  const env = testEnv(d,{ INGEST_SECRET:'test_ingest_key',COLLECTOR:'github' });
  await db.storeFx(env.DB,[{ base:'USD', rateMicro:40000000, rateDate:'2026-12-11', source:'nbu' }],now);
  const init = await signInitData({auth_date:String(now),query_id:'regression',user:JSON.stringify({id:uid})},'TEST_TOKEN');
  const app = async (path: string, body?: unknown) => handleAppApi(new Request('https://x.test/app/api/'+path,{method:body===undefined?'GET':'POST',
    headers:{'X-Init-Data':init,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),env,now);
  const ingest = async (body: object) => handleIngest(new Request('https://x.test/ingest',{method:'POST',
    headers:{'X-Ingest-Secret':'test_ingest_key'},body:JSON.stringify(body)}),env,now);
  return {d,env,app,ingest};
}
const lot = { name:'Revolution Case', qty:1, priceKop:400, feeKop:0, platform:'steam',date:'2026-12-11' };

test('retry of purchase records exactly one transaction, distinct request IDs still permit separate purchases', async () => {
  const {app,d}=await setup();
  const body={...lot,requestId:'a'.repeat(32)};
  // Seed the same signed-in profile first so this exercises the purchase retry, not concurrent first login.
  await app('terms');
  const [a,b]=await Promise.all([app('inventory',body).then(x=>x.json()),app('inventory',body).then(x=>x.json())]) as any[];
  assert.ok(a.ok && b.ok);
  assert.equal(a.id,b.id);
  const c=await app('inventory',{...lot,requestId:'b'.repeat(32)}).then(x=>x.json()) as any;
  assert.ok(c.ok && c.id!==a.id);
  assert.equal(d.db.prepare('SELECT COUNT(*) AS n FROM trades WHERE telegram_id=?').get(uid)?.n,2);
  assert.equal((await app('inventory',{...lot,priceKop:null})).status,400);
  assert.equal((await app('inventory',{...lot,priceKop:'400'})).status,400);
});

test('recorded purchases see the same Steam ask, while cash-only fallback is not Steam proceeds', async () => {
  const {app,ingest}=await setup();
  const cashName='Kilowatt Case';
  await app('inventory',lot); await app('inventory',{...lot,name:cashName});
  const quote=(ask:number)=>({ask,currency:'USD',updated_at:new Date((now-180)*1000).toISOString()});
  const res=await ingest({kind:'open_prices',items:[{name:lot.name,prices:{steam:quote(.18)}},{name:cashName,prices:{csfloat:quote(.12)}}]});
  assert.equal(res.status,200);
  const j=await app('inventory').then(x=>x.json()) as any;
  const steam=j.lots.find((x:any)=>x.name===lot.name), cash=j.lots.find((x:any)=>x.name===cashName);
  assert.equal(steam.marketUnitKop,720);
  assert.equal(steam.steamProvider,'OpenSkin');
  assert.equal(cash.cashQuoteKop,480);
  assert.equal(cash.steamUnitKop,null);
  assert.equal(cash.valueKop,null);
});

test('disappeared inventory requires an explicit confirmed amount before recording an actual sale', async () => {
  const {app,d}=await setup();
  await app('inventory',lot);
  const item=d.db.prepare('SELECT id FROM items WHERE market_hash_name=?').get(lot.name)!.id;
  d.db.prepare("INSERT INTO inv_gone (telegram_id,item_id,qty,gone_at,status) VALUES (?,?,?,?, 'new')").run(uid,item,1,now);
  const id=d.db.prepare('SELECT id FROM inv_gone WHERE telegram_id=?').get(uid)!.id;
  const go=(row:object)=>app('inventory/gone/save',{rows:[{id,qty:1,platform:'steam',...row}]}).then(x=>x.json()) as Promise<any>;
  for(const payload of [{action:'review'},{action:'sold',receivedKop:450},{action:'sold',confirmed:true},{action:'listed',receivedKop:450}]) {
    const j=await go(payload);
    assert.equal(j.sold,0);
    assert.equal(d.db.prepare('SELECT status FROM inv_gone WHERE id=?').get(id)?.status,'new');
  }
  assert.equal((await go({action:'sold',receivedKop:450,confirmed:true})).sold,1);
  assert.equal((await go({action:'sold',receivedKop:450,confirmed:true})).sold,0);
});

const html=readFileSync(new URL('../src/webapp/app.html',import.meta.url),'utf8');
const clip = (a: string,b: string) => html.slice(html.indexOf('function '+a+'('),html.indexOf('function '+b+'('));
test('amount parser accepts ordinary Polish, Russian and English decimal formats, but not ambiguous signs or letters', () => {
  const parse = new Function(clip('parseAmt','toKopIn')+'return parseAmt')();
  for (const [s,n] of [['1 234,56',1234.56],['1.234,56',1234.56],['1,234.56',1234.56],['1.200',1200],['0',0],['12,5',12.5],['1\u00a0234',1234]] as const) assert.equal(parse(s),n,s);
  for (const s of ['-50','−50','1к','25x2','1 2','2,30,','12,34,567','1..200','4 USD','-']) assert.ok(Number.isNaN(parse(s)),s);
  assert.equal(parse('  '),null);
});

test('cash quote ranking states its scope and the item chart is below comparison and action buttons', () => {
  assert.match(clip('loadPrices','sellBoxHtml'), /дешевле на внешних/);
  const top = clip('skinTop','skinRun');
  assert.ok(top.indexOf('pricesBoxHtml()') < top.indexOf('График'));
  assert.ok(top.indexOf('actions ||') < top.indexOf('График'));
  assert.match(clip('goneSheet','soldFromSteam'), /data-v="review" class="on"/);
  assert.match(clip('howOften','bindSearch'), /раз в 6 часов/);
});
