# Живые цены Steam ($ и ₴) и картинки 1024 px для ролика → папку данных.
# python3 vfetch.py                                   — набор ролика «инвентарь» в work/
# python3 vfetch.py --names names.txt --out work/wear — свой набор (по названию на строку)
import json, subprocess, urllib.parse, re, time, os, sys
NAMES = ["AK-47 | Redline (Field-Tested)", "AWP | Asiimov (Field-Tested)", "Desert Eagle | Printstream (Field-Tested)",
         "USP-S | Kill Confirmed (Field-Tested)", "M4A1-S | Printstream (Field-Tested)", "★ Gut Knife | Doppler (Factory New)"]
W = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'work')
a = sys.argv[1:]
if '--names' in a: NAMES = [l.strip() for l in open(a[a.index('--names') + 1], encoding='utf8') if l.strip()]
if '--out' in a: W = os.path.abspath(a[a.index('--out') + 1])
os.makedirs(W + '/img', exist_ok=True)
get = lambda url: subprocess.run(['curl', '-sS', '-m', '30', url], capture_output=True, text=True).stdout
def getj(url, tries=6):
    # Steam иногда отвечает пусто/429 — ждём и пробуем снова; без ответа — стоп (цифры не выдумываем).
    for k in range(tries):
        r = get(url)
        try: return json.loads(r)
        except ValueError: time.sleep(15 * (k + 1))
    raise SystemExit('Steam не отвечает: ' + url[:90])
if not os.environ.get('ONLY_TINTS'):
  rows_usd, rows_uah = [], []
  for n in NAMES:
      for cur, rows in ((1, rows_usd), (18, rows_uah)):
          j = getj('https://steamcommunity.com/market/priceoverview/?' + urllib.parse.urlencode({'appid': 730, 'currency': cur, 'market_hash_name': n}))
          if not j.get('success'): raise SystemExit('Steam не дал цену: ' + n)
          rows.append(n + '\t' + json.dumps(j, ensure_ascii=False)); time.sleep(3)
      if os.path.exists(W + '/img/' + re.sub(r'[^A-Za-z0-9]', '_', n) + '.png'): print('ok', n, '(картинка уже есть)'); continue
      # Картинка: сначала из локального каталога иконок work/icons.json (market_hash_name → хэш картинки Steam CDN), иначе поиск Steam.
      ICONS = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'work', 'icons.json'))) if os.path.exists(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'work', 'icons.json')) else {}
      if n in ICONS:
          subprocess.run(['curl', '-sS', '-m', '30', '-o', W + '/img/' + re.sub(r'[^A-Za-z0-9]', '_', n) + '.png', 'https://community.fastly.steamstatic.com/economy/image/' + ICONS[n] + '/1024fx768f'])
          print('ok', n, '(картинка из каталога)'); time.sleep(1); continue
      res = getj('https://steamcommunity.com/market/search/render/?' + urllib.parse.urlencode({'query': n, 'appid': 730, 'norender': 1, 'count': 10}))['results']
      hit = [x for x in res if x['hash_name'] == n]
      if not hit: raise SystemExit('нет картинки: ' + n)
      subprocess.run(['curl', '-sS', '-m', '30', '-o', W + '/img/' + re.sub(r'[^A-Za-z0-9]', '_', n) + '.png',
                      'https://community.fastly.steamstatic.com/economy/image/' + hit[0]['asset_description']['icon_url'] + '/1024fx768f'])
      print('ok', n); time.sleep(3)
  # Файлы цен пишем только когда собран весь набор — частичных данных не бывает.
  open(W + '/prices_usd.tsv', 'w').write('\n'.join(rows_usd) + '\n'); open(W + '/prices.tsv', 'w').write('\n'.join(rows_uah) + '\n')

# Цвет света для каждого скина: средний насыщенный цвет картинки (в браузере из file:// холст это не даёт).
from PIL import Image
tints = {}
for n in NAMES:
    f = re.sub(r'[^A-Za-z0-9]', '_', n) + '.png'
    im = Image.open(W + '/img/' + f).convert('RGBA').resize((64, 48))
    r = g = b = w = 0
    for (R, G, B, A) in im.getdata():
        if A < 200: continue
        s = (max(R, G, B) - min(R, G, B)) ** 2; r += R * s; g += G * s; b += B * s; w += s
    tints['img/' + f] = [round(r / w), round(g / w), round(b / w)] if w else [65, 224, 138]
json.dump(tints, open(W + '/tints.json', 'w'))

# Обрезать прозрачные поля, чтобы скин занимал всю картинку (крупнее в кадре).
for n in NAMES:
    f = W + '/img/' + re.sub(r'[^A-Za-z0-9]', '_', n) + '.png'
    im = Image.open(f).convert('RGBA'); bb = im.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox()
    if bb and bb != (0, 0) + im.size: im.crop(bb).save(f)
