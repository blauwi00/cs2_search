# 50 шрифтов с кириллицей из Google Fonts (лицензия OFL) → work/fonts/*.ttf + work/fonts/fonts.css. Запуск: python3 vfonts.py
import os, re, subprocess
FAM = [('Unbounded', 900), ('Russo One', 400), ('Rubik', 900), ('Rubik Mono One', 400), ('Oswald', 700), ('Montserrat', 900), ('Montserrat Alternates', 800),
       ('Exo 2', 900), ('Comfortaa', 700), ('Play', 700), ('PT Sans Narrow', 700), ('Fira Sans Condensed', 900), ('Roboto Condensed', 900), ('Yanone Kaffeesatz', 700),
       ('Ubuntu', 700), ('Jura', 700), ('Philosopher', 700), ('Press Start 2P', 400), ('Lobster', 400), ('Ruslan Display', 400), ('Stalinist One', 400),
       ('Bad Script', 400), ('Caveat', 700), ('Neucha', 400), ('Marck Script', 400), ('Amatic SC', 700), ('Kelly Slab', 400), ('Seymour One', 400),
       ('Tenor Sans', 400), ('Prata', 400), ('Playfair Display', 900), ('Cormorant', 700), ('Rubik Glitch', 400), ('Rubik Wet Paint', 400), ('Manrope', 800),
       ('Onest', 900), ('Golos Text', 900), ('Raleway', 900), ('Nunito', 900), ('Dela Gothic One', 400), ('Rubik Dirt', 400), ('Rubik Burned', 400),
       ('Rubik Microbe', 400), ('Tektur', 900), ('Train One', 400), ('Yeseva One', 400), ('Kurale', 400), ('Russo One', 400), ('Pangolin', 400), ('Sofia Sans Extra Condensed', 900),
       ('Rubik Puddles', 400), ('Climate Crisis', 400), ('Podkova', 800), ('Days One', 400)]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'work', 'fonts'); os.makedirs(OUT, exist_ok=True)
seen, css = set(), []
for fam, w in FAM:
    if fam in seen: continue
    seen.add(fam)
    q = 'https://fonts.googleapis.com/css2?family=' + fam.replace(' ', '+') + ':wght@' + str(w) + '&subset=cyrillic'
    r = subprocess.run(['curl', '-sS', '-m', '30', q], capture_output=True, text=True).stdout
    urls = re.findall(r'https://fonts\.gstatic\.com[^)]*\.ttf', r)
    if not urls: print('нет', fam); continue
    fn = re.sub(r'[^A-Za-z0-9]', '', fam) + '.ttf'
    subprocess.run(['curl', '-sS', '-m', '60', '-o', os.path.join(OUT, fn), urls[0]])
    css.append("@font-face{font-family:'%s';src:url('%s');font-weight:%d}" % ('G_' + re.sub(r'[^A-Za-z0-9]', '', fam), fn, w))
    print('ok', fam)
open(os.path.join(OUT, 'fonts.css'), 'w').write('\n'.join(css) + '\n')
print(len(css), 'шрифтов')
