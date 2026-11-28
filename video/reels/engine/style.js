// Библиотека стилей для kit.js: по 50 вариантов — цветовые схемы, градиенты, плашки, шрифты, фоны, расположения, переходы.
// Варианты собираются из частей детерминированно по номеру (0–49), так их можно перебирать и повторять. ES5.
// В ролике: cfg.look = { pal, grad, plate, font, bg, layout } — номера; cfg.trans — номер перехода (или имя, как раньше).
(function () {
  var S = {};
  function hsl(h, s, l) { // → 'r,g,b'
    s /= 100; l /= 100; var k = function (n) { return (n + h / 30) % 12; }, a = s * Math.min(l, 1 - l);
    var f = function (n) { return Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))))); };
    return f(0) + ',' + f(8) + ',' + f(4);
  }
  var hex = function (rgb) { return '#' + rgb.split(',').map(function (v) { return ('0' + (+v).toString(16)).slice(-2); }).join(''); };

  // ── Цветовые схемы. Тёмный фон всегда; зелёные оттенки (85–165°) пропускаем — владелец их не хочет.
  var HUES = []; for (var h = 0; HUES.length < 50; h += 137.508) { var hh = h % 360; if (hh < 50 || hh > 175) HUES.push(Math.round(hh)); }
  S.pal = HUES.map(function (H, n) {
    var mode = n % 5, accH = mode === 0 ? H : mode === 1 ? (H + 180) % 360 : mode === 2 ? (H + 30) % 360 : mode === 3 ? 45 : (H + 320) % 360; if (mode === 0 && H > 30 && H < 62) accH = 45;
    if (accH > 62 && accH < 175) accH = 45;
    var sat = 55 + (n * 7) % 35, dark = 3 + (n % 4);
    return { bg: hex(hsl(H, 40, dark)), hi: hsl(H, sat, 68), mid: hsl(H, 40, 20), deep: hsl(H, 45, 7), edge: hsl(H, 70, 80), glow: hsl(H, 85, 45), glow2: hsl(H, 60, 14),
      topo: hsl(H, 45, 55), def: hsl(H, 90, 60).split(',').map(Number), acc: hex(hsl(accH, 95, 60)), H: H };
  });

  // ── Градиенты: 10 форм × 5 вариантов углов/стопов. Возвращают CSS-фон для плашки по схеме.
  S.grad = []; for (var g = 0; g < 50; g++) S.grad.push({ kind: g % 10, ang: (g * 37) % 360, k: Math.floor(g / 10) });
  S.gradCss = function (G, P, a) {
    a = a || 1; var hi = 'rgba(' + P.hi + ',' + (.32 * a) + ')', md = 'rgba(' + P.mid + ',' + (.66 * a) + ')', dp = 'rgba(' + P.deep + ',' + (.93 * a) + ')', ac = P.acc;
    switch (G.kind) {
      case 0: return 'linear-gradient(' + G.ang + 'deg,' + hi + ',' + md + ' 45%,' + dp + ')';
      case 1: return 'linear-gradient(' + G.ang + 'deg,' + dp + ',' + md + ' 60%,' + hi + ')';
      case 2: return 'radial-gradient(circle at ' + (20 + G.k * 15) + '% 0%,' + hi + ',' + md + ' 50%,' + dp + ')';
      case 3: return 'linear-gradient(' + G.ang + 'deg,' + dp + ' 0 70%,' + ac + '55 70% 72%,' + dp + ' 72%)';
      case 4: return 'conic-gradient(from ' + G.ang + 'deg at 80% 20%,' + hi + ',' + dp + ' 30%,' + md + ' 70%,' + hi + ')';
      case 5: return 'linear-gradient(' + G.ang + 'deg,' + ac + '33,' + dp + ' 40%,' + dp + ')';
      case 6: return 'repeating-linear-gradient(' + G.ang + 'deg,' + dp + ' 0 14px,rgba(' + P.mid + ',.75) 14px 16px)';
      case 7: return 'radial-gradient(120% 140% at 100% 100%,' + ac + '40,' + dp + ' 55%)';
      case 8: return 'linear-gradient(180deg,' + hi + ' 0 2px,' + md + ' 2px 48%,' + dp + ' 52%)';
      default: return 'linear-gradient(' + G.ang + 'deg,' + dp + ',' + dp + '),radial-gradient(circle,' + hi + ' 1px,transparent 1.5px) 0 0/12px 12px';
    }
  };

  // ── Плашки: форма (6) × рамка (9) — 50 сочетаний. Цвет фона берётся из градиента.
  var SHAPES = ['round', 'sharp', 'pill', 'cut', 'skew', 'ticket'], BORDERS = ['glass', 'thin', 'thick', 'double', 'glow', 'brackets', 'leftbar', 'underline', 'none'];
  S.plate = []; for (var p = 0; p < 50; p++) S.plate.push({ shape: SHAPES[p % 6], border: BORDERS[(p + Math.floor(p / 6)) % 9] });
  S.plateCss = function (Pl, P, G) {
    var r = { round: '32px', sharp: '6px', pill: '120px', cut: '0', skew: '18px', ticket: '22px' }[Pl.shape], css = '.gl3{border-radius:' + r + ';background:' + S.gradCss(G, P) + ';';
    if (Pl.shape === 'cut') css += 'clip-path:polygon(28px 0,100% 0,100% calc(100% - 28px),calc(100% - 28px) 100%,0 100%,0 28px);';
    if (Pl.shape === 'ticket') css += '-webkit-mask:radial-gradient(circle 18px at 0 50%,transparent 17px,#000 18px) left/51% 100% no-repeat,radial-gradient(circle 18px at 100% 50%,transparent 17px,#000 18px) right/51% 100% no-repeat;';
    var b = { glass: 'border:2px solid rgba(' + P.edge + ',.38);box-shadow:0 30px 60px rgba(0,0,0,.5),inset 0 2px 0 rgba(255,255,255,.25);',
      thin: 'border:2px solid ' + P.acc + ';box-shadow:0 24px 50px rgba(0,0,0,.55);',
      thick: 'border:6px solid ' + P.acc + ';box-shadow:0 24px 50px rgba(0,0,0,.55);',
      double: 'border:6px double ' + P.acc + ';box-shadow:0 24px 50px rgba(0,0,0,.55);',
      glow: 'border:2px solid ' + P.acc + ';box-shadow:0 0 30px ' + P.acc + '99,inset 0 0 24px ' + P.acc + '44;',
      brackets: 'border:0;box-shadow:0 24px 50px rgba(0,0,0,.55);',
      leftbar: 'border:0;border-left:12px solid ' + P.acc + ';box-shadow:0 24px 50px rgba(0,0,0,.55);',
      underline: 'border:0;border-bottom:8px solid ' + P.acc + ';box-shadow:0 24px 50px rgba(0,0,0,.55);',
      none: 'border:0;box-shadow:0 30px 70px rgba(0,0,0,.65);' }[Pl.border];
    css += b + '}';
    if (Pl.shape === 'skew') css += '.gl3 .in{display:inline-block;transform:skewX(-8deg)}';
    if (Pl.border === 'brackets') css += '.gl3 i{display:block;position:absolute;width:40px;height:40px;border:7px solid ' + P.acc + '}.gl3 .c1{left:0;top:0;border-right:0;border-bottom:0}.gl3 .c2{right:0;bottom:0;border-left:0;border-top:0}';
    return css;
  };
  S.plateSkew = function (Pl) { return Pl.shape === 'skew' ? -6 : 0; };

  // ── Шрифты: 50 (Google Fonts из work/fonts/fonts.css + установленные). Начертание/регистр/разрядка — часть варианта.
  var GF = ['Unbounded', 'RussoOne', 'Rubik', 'RubikMonoOne', 'Oswald', 'Montserrat', 'MontserratAlternates', 'Exo2', 'Comfortaa', 'Play', 'PTSansNarrow', 'FiraSansCondensed',
    'RobotoCondensed', 'YanoneKaffeesatz', 'Ubuntu', 'Jura', 'Philosopher', 'PressStart2P', 'Lobster', 'RuslanDisplay', 'StalinistOne', 'BadScript', 'Caveat', 'Neucha',
    'MarckScript', 'AmaticSC', 'KellySlab', 'SeymourOne', 'TenorSans', 'Prata', 'PlayfairDisplay', 'Cormorant', 'RubikGlitch', 'RubikWetPaint', 'Manrope', 'Onest',
    'GolosText', 'Raleway', 'Nunito', 'DelaGothicOne', 'RubikDirt', 'RubikBurned', 'RubikMicrobe', 'Tektur', 'TrainOne', 'YesevaOne', 'Kurale', 'Pangolin'];
  S.font = GF.map(function (f) { return "'G_" + f + "'"; }).concat(["'Inter Display'", "'JetBrains Mono'"]).slice(0, 50).map(function (fam, n) {
    return { fam: fam, upper: n % 4 === 1, sp: [-1.5, 0, 1, -2.5][n % 4], scale: /PressStart|Stalinist|RubikMono|Seymour|Unbounded|Ruslan|Climate|DelaGothic/.test(fam) ? 0.72 : /Amatic|Yanone|PTSansNarrow|Oswald|Condensed|Caveat|BadScript|Marck/.test(fam) ? 1.15 : 1 };
  });

  // ── Фоны: 10 узоров × 5 вариантов (плотность, скорость, прозрачность, направление). Рисуются на холсте под всем.
  S.bg = []; for (var b2 = 0; b2 < 50; b2++) S.bg.push({ kind: b2 % 10, v: Math.floor(b2 / 10) });
  S.drawBg = function (c, t, B, P) {
    var a = 0.10 + B.v * 0.025, sp = 8 + B.v * 6, dens = [60, 80, 100, 130, 160][B.v];
    c.strokeStyle = 'rgba(' + P.topo + ',' + a + ')'; c.fillStyle = 'rgba(' + P.topo + ',' + (a * 1.4) + ')'; c.lineWidth = 2;
    var i, j, x, y;
    switch (B.kind) {
      case 0: return false; // исходная «топография» — рисует kit
      case 1: for (i = -1; i < 1080 / dens + 1; i++) { x = i * dens + (t * sp) % dens; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 1920); c.stroke(); } for (j = -1; j < 1920 / dens + 1; j++) { y = j * dens + (t * sp * 0.6) % dens; c.beginPath(); c.moveTo(0, y); c.lineTo(1080, y); c.stroke(); } return true;
      case 2: for (i = 0; i < 1080 / dens * 2; i++) for (j = 0; j < 1920 / dens * 2; j++) { x = i * dens / 2; y = (j * dens / 2 + t * sp) % 1980 - 30; c.beginPath(); c.arc(x, y, 2.5 + Math.sin(t + i * .7 + j) * 1.5, 0, 7); c.fill(); } return true;
      case 3: c.save(); c.translate(540, 900); c.rotate(t * 0.05 * (B.v % 2 ? 1 : -1)); for (i = 0; i < 24 + B.v * 6; i++) { c.rotate(Math.PI * 2 / (24 + B.v * 6)); c.beginPath(); c.moveTo(0, 0); c.lineTo(1600, -40); c.lineTo(1600, 40); c.closePath(); c.fillStyle = 'rgba(' + P.topo + ',' + (a * .5) + ')'; c.fill(); } c.restore(); return true;
      case 4: for (i = 1; i < 30; i++) { c.beginPath(); c.arc(540, 900, ((i * dens * .6 + t * sp * 3) % 1800), 0, 7); c.stroke(); } return true;
      case 5: for (j = 0; j < 1920 / dens * 1.5; j++) { c.beginPath(); for (x = 0; x <= 1080; x += 20) { y = j * dens / 1.5 + Math.sin(x / (120 + B.v * 30) + t * (0.6 + B.v * .2) + j) * 24; if (x) c.lineTo(x, y); else c.moveTo(x, y); } c.stroke(); } return true;
      case 6: var R = dens * .55, hw = R * Math.sqrt(3); for (j = -1; j < 1920 / (R * 1.5) + 1; j++) for (i = -1; i < 1080 / hw + 1; i++) { x = i * hw + (j % 2) * hw / 2; y = j * R * 1.5 + (t * sp) % (R * 3); c.beginPath(); for (var q = 0; q < 6; q++) { var an = Math.PI / 3 * q + Math.PI / 6; if (q) c.lineTo(x + R * Math.cos(an), y + R * Math.sin(an)); else c.moveTo(x + R * Math.cos(an), y + R * Math.sin(an)); } c.closePath(); c.stroke(); } return true;
      case 7: c.save(); c.translate(540, 960); c.rotate((25 + B.v * 15) * Math.PI / 180); for (i = -40; i < 40; i++) { x = i * dens * .5 + (t * sp) % (dens * .5); c.fillStyle = 'rgba(' + P.topo + ',' + (i % 2 ? a * .5 : 0) + ')'; c.fillRect(x, -1500, dens * .25, 3000); } c.restore(); return true;
      case 8: for (i = 0; i < 120 + B.v * 30; i++) { x = (i * 397.1) % 1080; y = ((i * 733.7) % 1920 + t * (10 + (i % 5) * sp)) % 1920; var tw = .4 + .6 * Math.abs(Math.sin(t * 2 + i)); c.fillStyle = 'rgba(' + P.edge + ',' + (a * 2.5 * tw) + ')'; c.fillRect(x, y, 2 + i % 3, 2 + i % 3); } return true;
      default: for (y = (t * sp * 4) % 6; y < 1920; y += 6) { c.fillStyle = 'rgba(0,0,0,' + (0.18 + B.v * .03) + ')'; c.fillRect(0, y, 1080, 2); } c.fillStyle = 'rgba(' + P.topo + ',' + a * .6 + ')'; c.fillRect(0, (t * 400) % 2200 - 140, 1080, 120); return true;
    }
  };

  // ── Расположения: крючок/подписи — по высоте, выравниванию, ширине и наклону. 50 сочетаний внутри безопасных полос.
  S.layout = []; for (var l = 0; l < 50; l++) S.layout.push({ align: ['c', 'l', 'r', 'c', 'l'][l % 5], w: [940, 860, 780, 900, 820][Math.floor(l / 5) % 5], tilt: [0, -2, 2, -3, 1.5, 0, -1, 3, 0, -2.5][Math.floor(l / 5) % 10], dy: [0, -10, 12, 0, 6][l % 5] + (l % 3) * 4 });
  S.topRect = function (L, y, h) { var x = L.align === 'l' ? 70 : L.align === 'r' ? 1010 - L.w : 540 - L.w / 2; if (x + L.w > 1010) x = 1010 - L.w; return [x, y + L.dy, L.w, h]; };

  // ── Переходы: 10 видов × 5 вариантов (направление, длительность, цвет). Имена прежних переходов — тоже работают.
  var TK = ['whip', 'glitch', 'zoom', 'burn', 'iris', 'shutter', 'jump', 'push', 'spin', 'split'];
  S.trans = []; for (var k = 0; k < 50; k++) S.trans.push({ type: TK[k % 10], v: Math.floor(k / 10) });

  window.STYLE = S;
})();

// ── Расположения текста (50 = 10 приёмов × 5 мест). Как делают в TikTok: крючок-плашка сверху, огромное слово по центру, нижняя треть,
// субтитры по одному слову с подсветкой, столбик слов сбоку, наклонный стикер у предмета, верх+низ, печать по буквам, слово-гигант с подписью, список-лесенка.
// Все места — внутри безопасных полос (сверху ниже 200, снизу выше 1470, справа до 900 на высоте 700–1600).
(function () {
  var S = window.STYLE;
  var MODES = ['card', 'huge', 'third', 'karaoke', 'column', 'sticker', 'sandwich', 'typer', 'giant', 'ladder'];
  var SPOTS = [[210, 'c'], [620, 'l'], [1050, 'c'], [430, 'r'], [820, 'c']];
  S.text = []; for (var n = 0; n < 50; n++) S.text.push({ mode: MODES[n % 10], spot: SPOTS[Math.floor(n / 10)] });
  // Рисует подпись words (массив слов) в контейнер box (div на весь кадр) в момент t (t0 — начало). Возвращает ничего; детерминированно.
  S.drawText = function (box, L, words, t, t0, K) {
    var u = t - t0, y = L.spot[0], al = L.spot[1], h = '', i, w, p;
    var X = function (wd) { return al === 'l' ? 70 : al === 'r' ? 880 - wd : 540 - wd / 2; };
    var pl = function (x, y2, wd, ht, inner, fs, extra) { return '<div class="gl3" style="left:' + x + 'px;top:' + y2 + 'px;width:' + wd + 'px;height:' + ht + 'px;font-size:' + fs + 'px;white-space:normal;line-height:1.05;padding:0 24px;' + (extra || '') + '"><div class="in">' + inner + '</div></div>'; };
    var pop = function (k) { var e = K.back(K.clamp(k, 0, 1)); return 'transform:scale(' + e.toFixed(3) + ');opacity:' + (k > 0 ? 1 : 0); };
    var txt = words.join(' '), last = words.length - 1;
    switch (L.mode) {
      case 'card': h = pl(X(900), y, 900, 210, words.slice(0, last).join(' ') + ' <span class="g">' + words[last] + '</span>', 76, pop(u / 0.35)); break;
      case 'huge': h = pl(X(940), y, 940, 300, '<span class="g">' + txt + '</span>', 120, pop(u / 0.3) + ';letter-spacing:-4px'); break;
      case 'third': h = pl(X(810), Math.max(y, 1180), 810, 160, txt, 64, 'transform:translateX(' + ((1 - K.ease(u / 0.4)) * -900).toFixed(0) + 'px)'); break;
      case 'karaoke': // субтитры: по одному слову, текущее — акцентом и крупнее
        var cur = Math.min(last, Math.floor(u / 0.45)), win = words.slice(Math.max(0, cur - 1), cur + 2);
        h = pl(X(900), y, 900, 170, win.map(function (ww) { return ww === words[cur] ? '<span class="g" style="font-size:1.25em">' + ww + '</span>' : '<span style="opacity:.75">' + ww + '</span>'; }).join(' '), 70); break;
      case 'column': for (i = 0; i <= last; i++) { p = K.clamp((u - i * 0.25) / 0.3, 0, 1); h += pl(al === 'r' ? 480 : 70, y + i * 120, 400, 105, i === last ? '<span class="g">' + words[i] + '</span>' : words[i], 60, 'transform:translateX(' + ((1 - K.ease(p)) * (al === 'r' ? 500 : -500)).toFixed(0) + 'px);opacity:' + (p > 0 ? 1 : 0)); } break;
      case 'sticker': h = pl(X(620), y, 620, 190, txt, 62, pop(u / 0.35) + ';rotate:' + (al === 'r' ? 6 : -6) + 'deg'); break;
      case 'sandwich': var half = Math.ceil(words.length / 2);
        h = pl(70, 230, 940, 170, words.slice(0, half).join(' '), 70, pop(u / 0.3)) + pl(70, 1290, 810, 160, '<span class="g">' + words.slice(half).join(' ') + '</span>', 70, pop((u - 0.4) / 0.3)); break;
      case 'typer': var nC = Math.min(txt.length, Math.floor(u * 16)); h = pl(X(900), y, 900, 170, txt.slice(0, nC) + '<span class="g">' + (Math.floor(u * 2.2) % 2 ? '|' : '&nbsp;') + '</span>', 64, 'justify-content:flex-start;padding-left:40px'); break;
      case 'giant': h = pl(X(940), y, 940, 230, '<span class="g" style="font-size:2em;letter-spacing:-6px">' + words[last] + '</span>', 90, pop(u / 0.3)) + pl(X(700), y + 240, 700, 90, words.slice(0, last).join(' '), 44, pop((u - 0.3) / 0.3)); break;
      default: for (i = 0; i <= last; i++) { p = K.clamp((u - i * 0.22) / 0.3, 0, 1); h += pl(70 + i * 70, y + i * 105, 560, 95, words[i], 54, pop(p)); }
    }
    box.innerHTML = h;
  };
})();
