// Набор приёмов для роликов со СВОИМ каркасом (у каждого ролика своя сцена). Общее — только качество монтажа, как у эталона inv:
// фон ember (свет, узор, пылинки, виньетка), зерно, хлыст на склейках (рывок, размытие, вспышка), удар камеры под бит, стеклянные плашки,
// мини-баннер, запись бота на наклонной пластине и «крупная кнопка» (POP). Сцену ролик рисует сам в cfg.scene(t, K).
// cfg.holds [[с сцены, +с]]: пауза для чтения — сцена стоит, а фон, камера и зерно живут дальше (ролик становится длиннее).
// cfg: base, dur, beat, pulse, whip{dist,blur,flash}, cuts[], punches[[t,сила]], mb[], stars{t0}, segs[], pops[], init(K), scene(t,K)
(function () {
  var $ = function (id) { return document.getElementById(id); };
  // Темы (cfg.look.theme). ember — исходная, один в один; acc — акцент (рамки, знак, выделение).
  var THEMES = {
    ember: { bg: '#0A0A0C', hi: '255,170,90', mid: '60,45,35', deep: '18,16,16', edge: '255,200,150', glow: '200,90,20', glow2: '50,28,12', topo: '160,120,90', def: [255, 140, 40], acc: '#FFD23F' },
    ice: { bg: '#06101A', hi: '110,190,255', mid: '24,48,72', deep: '8,16,26', edge: '160,220,255', glow: '0,150,255', glow2: '6,30,60', topo: '80,140,200', def: [63, 208, 255], acc: '#3FD0FF' },
    neon: { bg: '#0D0716', hi: '200,110,255', mid: '52,26,72', deep: '18,8,28', edge: '240,170,255', glow: '170,50,255', glow2: '44,12,70', topo: '150,90,210', def: [255, 79, 216], acc: '#FF4FD8' },
    crimson: { bg: '#120607', hi: '255,110,100', mid: '70,24,24', deep: '24,8,8', edge: '255,170,160', glow: '220,40,40', glow2: '60,10,10', topo: '190,80,80', def: [255, 90, 79], acc: '#FF5A4F' },
    night: { bg: '#070A1C', hi: '140,140,255', mid: '34,34,80', deep: '10,10,28', edge: '190,190,255', glow: '70,60,220', glow2: '16,16,60', topo: '110,110,210', def: [255, 176, 32], acc: '#FFB020' },
    sunset: { bg: '#120814', hi: '255,140,150', mid: '70,30,50', deep: '24,10,18', edge: '255,190,190', glow: '255,80,120', glow2: '60,16,36', topo: '200,100,130', def: [255, 138, 61], acc: '#FF8A3D' }
  };
  var T = THEMES.ember;
  var clamp = function (x, a, b) { return Math.max(a, Math.min(b, x)); };
  var ease = function (x) { x = clamp(x, 0, 1); return 1 - Math.pow(1 - x, 3); };
  var inout = function (x) { x = clamp(x, 0, 1); return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
  var back = function (x) { x = clamp(x, 0, 1); var c = 1.7; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
  var usd = function (c) { return '$' + (c / 100).toFixed(2); };
  var rgba = function (c, a) { return 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + a + ')'; };
  var STAR = '<svg viewBox="0 0 24 24" class="star"><path d="M12 1.8l3.1 6.4 7 1-5.1 4.9 1.2 7L12 17.8 5.8 21.1 7 14.1 1.9 9.2l7-1z" fill="#FFD23F"/></svg>';
  function vivid(c) {
    if (!c) return T.def; var mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]);
    if (mx - mn < 25) return T.def;
    return c.map(function (v) { return 255 * Math.pow((v - mn) / (mx - mn), 1.4) * 0.85 + 30; });
  }

  function run(cfg) {
    var LOOK = cfg.look || {}, ST = window.STYLE, NUM = function (v) { return typeof v === 'number'; };
    T = NUM(LOOK.pal) && ST ? ST.pal[LOOK.pal] : THEMES[LOOK.theme || 'ember'] || THEMES.ember;
    document.body.innerHTML = '<canvas id="bg" width="1080" height="1920"></canvas><div id="fx"><div id="fxi"><div id="sc"></div>' +
      '<div id="slabw"><div id="slab"><img id="slabimg"></div></div><canvas id="pc" width="1080" height="1920"></canvas><div id="pops"></div></div></div>' +
      '<div id="tr"></div><div id="flash"></div><div class="mb" id="mb"><img src="assets/avatar.png"><div><div class="t">Ценолов</div><div class="u">@cenolow_bot</div></div><div class="sh" id="mbsh"></div></div>' +
      '<canvas id="grain" width="540" height="960" style="width:1080px;height:1920px"></canvas>';
    ['bg', 'hi', 'mid', 'deep', 'edge', 'glow', 'acc'].forEach(function (k) { document.documentElement.style.setProperty('--' + k, T[k]); });
    document.body.className = 'pl-' + (NUM(LOOK.plate) ? 'gen' : LOOK.plate || 'glass') + ' ft-' + (NUM(LOOK.font) ? 'gen' : LOOK.font || 'display');
    // Сгенерированные плашка/шрифт: CSS вставляется в страницу; шрифты Google — из work/fonts/fonts.css.
    var FONT = null, LAY = NUM(LOOK.layout) && ST ? ST.layout[LOOK.layout] : null, BGV = NUM(LOOK.bg) && ST ? ST.bg[LOOK.bg] : null;
    if (ST && (NUM(LOOK.plate) || NUM(LOOK.font))) {
      var css = '';
      if (NUM(LOOK.plate)) css += ST.plateCss(ST.plate[LOOK.plate], T, ST.grad[NUM(LOOK.grad) ? LOOK.grad : LOOK.plate]);
      if (NUM(LOOK.font)) { FONT = ST.font[LOOK.font]; css += '.gl3,.pop{font-family:' + FONT.fam + ',\'Inter Display\',sans-serif;letter-spacing:' + FONT.sp + 'px;' + (FONT.upper ? 'text-transform:uppercase;' : '') + '}.gl3 .in{font-size:' + (FONT.scale * 100).toFixed(0) + '%}'; }
      var stl = document.createElement('style'); stl.textContent = css; document.head.appendChild(stl);
      if (NUM(LOOK.font)) { var lk = document.createElement('link'); lk.rel = 'stylesheet'; lk.href = 'work/fonts/fonts.css'; document.head.appendChild(lk); }
    }
    var B = cfg.base || 'work/', BEAT = cfg.beat || 0.48, PULSE = cfg.pulse == null ? 0.018 : cfg.pulse;
    var WH = 0.16, WD = (cfg.whip && cfg.whip.dist) || 620, WB = (cfg.whip && cfg.whip.blur) || 26, WF = (cfg.whip && cfg.whip.flash) || 0.45;

    // Фон — как в эталоне.
    var bg = $('bg').getContext('2d'), centers = [[180, 380, 1.3], [900, 860, 2.1], [300, 1500, 0.7], [960, 1750, 2.9], [560, 1100, 4.2]];
    function starPath(c, x, y, r, rot) {
      c.beginPath();
      for (var i = 0; i < 10; i++) { var a = rot + i * Math.PI / 5 - Math.PI / 2, rr = i % 2 ? r * 0.45 : r; if (i) c.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a)); else c.moveTo(x + rr * Math.cos(a), y + rr * Math.sin(a)); }
      c.closePath();
    }
    function drawBg(t) {
      bg.fillStyle = T.bg; bg.fillRect(0, 0, 1080, 1920);
      var lx = 540 + 220 * Math.sin(t * 0.5), ly = 900 + 180 * Math.cos(t * 0.37);
      var g = bg.createRadialGradient(lx, ly, 0, lx, ly, 1100); g.addColorStop(0, 'rgba(' + T.glow + ',.55)'); g.addColorStop(.5, 'rgba(' + T.glow2 + ',.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      bg.fillStyle = g; bg.fillRect(0, 0, 1080, 1920);
      var gen = BGV ? ST.drawBg(bg, t, BGV, T) : false;
      bg.strokeStyle = 'rgba(' + T.topo + ',.13)'; bg.lineWidth = 2;
      var dy = (t * 15) % 1920;
      for (var c = 0; c < (gen ? 0 : centers.length); c++) for (var pass = 0; pass < 2; pass++) {
        var cx = centers[c][0], cy = centers[c][1] - dy + pass * 1920, ph = centers[c][2];
        for (var k = 1; k <= 14; k++) {
          bg.beginPath();
          for (var a = 0; a <= 64; a++) { var th = a / 64 * Math.PI * 2, r = k * 34 + 14 * Math.sin(3 * th + ph + k * 0.35 + t * 0.4) + 9 * Math.sin(5 * th - ph * 1.7 + k * 0.2); var x = cx + r * Math.cos(th) * 1.15, y = cy + r * Math.sin(th); if (a === 0) bg.moveTo(x, y); else bg.lineTo(x, y); }
          bg.stroke();
        }
      }
      for (var q = 0; q < 26; q++) {
        var px = (q * 397 % 1080) + Math.sin(t * 0.6 + q) * 30, py = ((q * 733 % 1920) - t * (20 + q % 5 * 8) + 1920 * 4) % 1920, pr = 6 + q % 4 * 7;
        var pg = bg.createRadialGradient(px, py, 0, px, py, pr * 3); pg.addColorStop(0, 'rgba(' + T.edge + ',.22)'); pg.addColorStop(1, 'rgba(0,0,0,0)');
        bg.fillStyle = pg; bg.fillRect(px - pr * 3, py - pr * 3, pr * 6, pr * 6);
      }
      if (cfg.stars && t >= cfg.stars.t0) {
        var s = t - cfg.stars.t0, fade = clamp(s / 0.8, 0, 1);
        for (var q2 = 0; q2 < 34; q2++) {
          var rr = 10 + (q2 * 7 % 5) * 6, sp = 70 + (q2 * 13 % 7) * 22, sx = (q2 * 211 % 1080) + Math.sin(s * 1.1 + q2) * 40, sy = ((q2 * 389 % 1920) - 300 + s * sp) % 2200 - 120;
          bg.save(); bg.globalAlpha = fade * (0.3 + (q2 % 3) * 0.18); bg.shadowColor = 'rgba(255,210,63,.8)'; bg.shadowBlur = 18; bg.fillStyle = '#FFD23F';
          starPath(bg, sx, sy, rr, s * (q2 % 2 ? 1.2 : -0.9) + q2); bg.fill(); bg.restore();
        }
      }
      var v = bg.createRadialGradient(540, 960, 500, 540, 960, 1250); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.7)');
      bg.fillStyle = v; bg.fillRect(0, 0, 1080, 1920);
    }
    var gr = $('grain').getContext('2d'), gimg = gr.createImageData(540, 960);
    function drawGrain(t) {
      var s = (Math.floor(t * 30) * 2654435761) >>> 0, d = gimg.data;
      for (var i = 0; i < d.length; i += 4) { s = (s * 1664525 + 1013904223) >>> 0; var v = s >>> 24; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
      gr.putImageData(gimg, 0, 0);
    }

    // Мини-баннер: [с, 'l'|'r'|'c'|x, y, угол, масштаб] или [с, 'off'].
    var MB = cfg.mb || [];
    // Водяной знак (cfg.wm): баннер полупрозрачный, каждые every с исчезает и появляется в другом углу/краю — как знак TikTok.
    var WM = cfg.wm ? { every: cfg.wm.every || 2.6, op: cfg.wm.op || 0.5, s: cfg.wm.s || 0.85, start: cfg.wm.start || 0,
      pos: cfg.wm.pos || [[70, 446], [620, 446]] } : null;
    function drawWm(tr) {
      var el = $('mb'), i = Math.floor(tr / WM.every), ph = tr - i * WM.every, p = WM.pos[(i + WM.start) % WM.pos.length];
      var a = Math.min(1, ph / 0.3, (WM.every - ph) / 0.3);
      el.style.opacity = (WM.op * Math.max(0, a)).toFixed(3); el.style.transformOrigin = '0 0';
      el.style.transform = 'translate(' + p[0] + 'px,' + p[1] + 'px) scale(' + WM.s + ')';
      $('mbsh').style.left = (-200 + (ph % 1.6) / 0.6 * 600) + 'px';
    }
    function drawMb(t) {
      if (WM) return drawWm(K.tr);
      var el = $('mb'), cur = -1;
      for (var i = 0; i < MB.length; i++) if (t >= MB[i][0]) cur = i;
      if (cur < 0 || MB[cur][1] === 'off') {
        var pv = cur > 0 && MB[cur][1] === 'off' ? MB[cur - 1] : null;
        if (!pv || t > MB[cur][0] + 0.25) { el.style.opacity = 0; return; }
        cur--;
      }
      var m = MB[cur], nxt = cur + 1 < MB.length ? MB[cur + 1][0] : 1e9, W = 280 * m[4];
      var x = m[1] === 'c' ? 540 - W / 2 : m[1] === 'r' ? 880 - W : m[1] === 'l' ? 70 : m[1];
      var off = m[1] === 'r' ? 1080 - x + 40 : m[1] === 'l' ? -(x + W + 40) : 0;
      var inP = back((t - m[0]) / 0.3), outP = ease((t - (nxt - 0.2)) / 0.2);
      var dx = off * (1 - inP) + off * clamp(outP, 0, 1), sc = off ? m[4] : m[4] * clamp(inP, 0, 1.2) * (1 - clamp(outP, 0, 1));
      el.style.opacity = 1; el.style.transformOrigin = '50% 50%';
      el.style.transform = 'translate(' + (x + dx).toFixed(1) + 'px,' + m[2] + 'px) rotate(' + (m[3] + Math.sin(t * 2.4) * 0.8).toFixed(2) + 'deg) scale(' + sc.toFixed(3) + ')';
      $('mbsh').style.left = (-200 + ((t - m[0] - 0.3) % 1.6) / 0.6 * 600) + 'px';
    }

    // Запись бота на пластине: {t0,t1,clip,c0,n,k:[[с,x,y,зум]…],rect:[x,y,w,h],tilt:[ry0,ry1]}.
    var SEGS = cfg.segs || [], slab = null;
    function keyAt(k, x) {
      if (x <= k[0][0]) return k[0]; for (var i = 1; i < k.length; i++) if (x <= k[i][0]) { var a = k[i - 1], b = k[i], u = inout((x - a[0]) / (b[0] - a[0])); return [x, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u]; }
      return k[k.length - 1];
    }
    function drawSlab(t) {
      var sg = null; for (var i = 0; i < SEGS.length; i++) if (t >= SEGS[i].t0 && t < SEGS[i].t1) sg = SEGS[i];
      $('slabw').style.display = sg ? 'block' : 'none'; slab = null; if (!sg) return null;
      var x = t - sg.t0, f = Math.round((sg.c0 + x) * 30) + 1;
      if (f > sg.n) throw new Error('не хватает кадров записи ' + sg.clip + ': ' + f + ' > ' + sg.n);
      var R = sg.rect, src = (sg.base || B) + 'frames/' + sg.clip + '/' + ('0000' + Math.max(1, f)).slice(-5) + '.jpg', im = $('slabimg');
      var c = keyAt(sg.k, x), s = R[2] * c[3] / 1080;
      var L = clamp(R[2] / 2 - c[1] * s, R[2] - 1080 * s, 0), Tp = clamp(R[3] / 2 - c[2] * s, R[3] - 2338 * s, 0);
      im.style.transform = 'translate(' + L.toFixed(1) + 'px,' + Tp.toFixed(1) + 'px) scale(' + s.toFixed(4) + ')';
      var el = $('slab'), e = back(x / 0.35), tl = sg.tilt || [12, 0], ry = tl[0] + (tl[1] - tl[0]) * ease(x / 0.8);
      el.style.left = R[0] + 'px'; el.style.top = R[1] + 'px'; el.style.width = R[2] + 'px'; el.style.height = R[3] + 'px';
      el.style.transform = 'rotateY(' + ry.toFixed(2) + 'deg) scale(' + (0.9 + 0.1 * e).toFixed(3) + ')';
      slab = { x: R[0], y: R[1], L: L, T: Tp, s: s };
      if (im.getAttribute('src') !== src) { im.src = src; return im.decode().catch(function () {}); }
      return null;
    }
    // Крупная кнопка поверх пластины: {at, box:[x,y,w,h] CSS 390×844, text, size, to:[cx,cy]}.
    var POPS = (cfg.pops || []).map(function (p) {
      var d = document.createElement('div'); d.className = 'pop'; d.innerHTML = '<span>' + p.text + '</span><div class="sh"></div>';
      d.style.fontSize = (p.size || 96) + 'px'; $('pops').appendChild(d); return { cfg: p, el: d };
    });
    var popFlash = 0;
    function drawPops(t) {
      popFlash = 0;
      POPS.forEach(function (P) {
        var p = P.cfg, el = P.el, dt = t - p.at;
        if (dt < -0.55 || dt > 0.25 || !slab) { el.style.display = 'none'; return; }
        el.style.display = 'flex';
        var W = Math.min(820, el.scrollWidth), H = el.offsetHeight; el.style.width = W + 'px';
        var k = 1080 / 390, bx = slab.x + slab.L + (p.box[0] + p.box[2] / 2) * k * slab.s, by = slab.y + slab.T + (p.box[1] + p.box[3] / 2) * k * slab.s;
        var to = p.to || [480, 1000], s0 = Math.max(0.15, p.box[2] * k * slab.s / W), S1 = Math.min(1.25, 820 / W);
        var g = back((dt + 0.55) / 0.4), cx = bx + (to[0] - bx) * g, cy = by + (to[1] - by) * g, sc = s0 + (S1 - s0) * g, bl = 0, op = 1;
        if (dt > -0.15 && dt <= 0) sc *= 1 - 0.06 * Math.sin(clamp((dt + 0.15) / 0.15, 0, 1) * Math.PI);
        if (dt > 0) { var u = ease(dt / 0.25); sc *= 1 + 0.8 * u; bl = 12 * u; op = 1 - u; popFlash = Math.max(popFlash, 1 - u); }
        el.style.left = (cx - W / 2).toFixed(1) + 'px'; el.style.top = (cy - H / 2).toFixed(1) + 'px';
        el.style.transform = 'scale(' + sc.toFixed(3) + ')'; el.style.opacity = op; el.style.filter = bl > 0.3 ? 'blur(' + bl.toFixed(1) + 'px)' : 'none';
        el.querySelector('.sh').style.left = (-300 + ease((dt + 0.3) / 0.5) * (W + 600)) + 'px';
      });
    }

    // Камера: хлыст на склейках, удар на долю, удары-«акценты» (punches), лёгкое плавание.
    // Склейки: число (переход cfg.trans || 'whip') или [время, переход]. Переходы: whip (рывок+размытие+вспышка), glitch (скачки,
    // цветное расслоение, полосы), zoom (пролёт сквозь), burn (засвет плёнки), iris (диафрагма), shutter (шторки), jump (жёсткая склейка с наездом).
    // Всё зависит только от времени — кадры повторяемы.
    var TDEF = cfg.trans == null ? 'whip' : cfg.trans;
    var CUTS = (cfg.cuts || []).map(function (c) {
      var tt = typeof c === 'number' ? TDEF : c[1], tv = 0;
      if (typeof tt === 'number' && ST) { tv = ST.trans[tt].v; tt = ST.trans[tt].type; }
      return [typeof c === 'number' ? c : c[0], tt, tv];
    }), PUN = cfg.punches || [];
    var trEl = $('tr'), IRIS = cfg.irisAt || [540, 960];
    function hash(n) { return ((n * 2654435761) >>> 0) / 4294967296; }
    function drawCam(t, tr) {
      var x = 0, y = 0, sc = 1, bl = 0, fl = 0, kick = 0, extra = '', clip = 'none', trHTML = '', trOp = 0, br = 1;
      for (var i = 0; i < CUTS.length; i++) {
        var dt = t - CUTS[i][0], ty = CUTS[i][1], tv = CUTS[i][2], fr = Math.floor(tr * 30), sg = tv % 2 ? -1 : 1;
        if (ty === 'whip') {
          // 5 вариантов: вправо / влево / по диагонали / вверх / вниз.
          var DX = [1, -1, 0.7, 0, 0][tv], DY = [0, 0, 0.7, -1, 1][tv];
          if (dt > -WH && dt < 0) { var a = ease((dt + WH) / WH); x = -a * WD * DX; y = -a * WD * DY; bl = a * WB; }
          if (dt >= 0 && dt < WH) { var b = 1 - ease(dt / WH); x = b * WD * DX; y = b * WD * DY; bl = b * WB; fl = Math.max(fl, b); }
        } else if (ty === 'push' && Math.abs(dt) < 0.2) {
          // 5 вариантов: экран уезжает вправо / влево / вниз / вверх / по диагонали.
          var pu = dt < 0 ? -ease((dt + 0.2) / 0.2) : 1 - ease(dt / 0.2);
          x = pu * 1080 * [1, -1, 0, 0, 0.8][tv]; y = pu * 1920 * [0, 0, 1, -1, 0.6][tv];
          bl = (1 - Math.abs(dt) / 0.2) * 10;
        } else if (ty === 'spin' && Math.abs(dt) < [0.22, 0.22, 0.3, 0.35, 0.25][tv]) {
          // 5 вариантов: доворот 28° / в другую сторону / полоборота / полный оборот с уменьшением / «бочка» по оси.
          var SW = [0.22, 0.22, 0.3, 0.35, 0.25][tv], sp = 1 - Math.abs(dt) / SW, ang = [28, -28, 90, 180, 0][tv];
          sc = tv === 3 ? 1 - 0.5 * sp : 1 + 0.3 * sp; bl = 14 * sp; fl = Math.max(fl, sp * 0.5);
          $('fxi').style.rotate = tv === 4 ? '0deg' : ((dt < 0 ? 1 : -1) * ang * sp).toFixed(2) + 'deg';
          if (tv === 4) { $('fxi').style.rotate = 'y ' + ((dt < 0 ? 1 : -1) * 80 * sp).toFixed(1) + 'deg'; }
        } else if (ty === 'split' && Math.abs(dt) < 0.28) {
          // 5 вариантов: створки сбоку / сверху-снизу / по диагонали / 4 угла / 3 полосы.
          var cv = dt < 0 ? ease((dt + 0.28) / 0.28) : 1 - ease(dt / 0.28);
          var fillS = 'background:linear-gradient(135deg,rgb(' + T.deep + '),rgb(' + T.mid + '));box-shadow:0 0 40px ' + T.acc + ';';
          var parts = tv === 0 ? ['left:0;top:0;bottom:0;width:' + 540 * cv + 'px', 'right:0;top:0;bottom:0;width:' + 540 * cv + 'px']
            : tv === 1 ? ['left:0;right:0;top:0;height:' + 960 * cv + 'px', 'left:0;right:0;bottom:0;height:' + 960 * cv + 'px']
            : tv === 2 ? ['left:-500px;top:-500px;width:2100px;height:' + 1200 * cv + 'px;transform:rotate(-30deg);transform-origin:0 0', 'right:-500px;bottom:-500px;width:2100px;height:' + 1200 * cv + 'px;transform:rotate(-30deg);transform-origin:100% 100%']
            : tv === 3 ? ['left:0;top:0;width:' + 540 * cv + 'px;height:' + 960 * cv + 'px', 'right:0;top:0;width:' + 540 * cv + 'px;height:' + 960 * cv + 'px', 'left:0;bottom:0;width:' + 540 * cv + 'px;height:' + 960 * cv + 'px', 'right:0;bottom:0;width:' + 540 * cv + 'px;height:' + 960 * cv + 'px']
            : ['left:0;top:0;width:' + 1080 * cv + 'px;height:640px', 'right:0;top:640px;width:' + 1080 * cv + 'px;height:640px', 'left:0;top:1280px;width:' + 1080 * cv + 'px;height:640px'];
          parts.forEach(function (st) { trHTML += '<div style="position:absolute;' + st + ';' + fillS + '"></div>'; }); trOp = 1;
        } else if (ty === 'glitch' && Math.abs(dt) < 0.14 + tv * 0.03) {
          // 5 вариантов: полосы / RGB-сдвиг / пиксели-блоки / вертикальные разрывы / «битый» кадр с инверсией.
          var W2 = 0.14 + tv * 0.03, k2 = 1 - Math.abs(dt) / W2;
          x = (hash(fr + i * 7) - 0.5) * 120 * k2; y = (hash(fr + 3) - 0.5) * 30 * k2;
          extra = ' drop-shadow(' + (8 * k2).toFixed(1) + 'px 0 0 rgba(255,0,80,.8)) drop-shadow(' + (-8 * k2).toFixed(1) + 'px 0 0 rgba(0,220,255,.8))';
          for (var q = 0; q < 10; q++) {
            var hy = hash(fr * 13 + q), hh = 10 + hash(fr * 7 + q) * 70, hx = hash(fr * 3 + q * 11), op = (0.5 + 0.5 * hash(fr + q * 5)).toFixed(2);
            if (tv === 0) trHTML += '<div style="position:absolute;left:0;right:0;top:' + (hy * 1920).toFixed(0) + 'px;height:' + hh.toFixed(0) + 'px;background:' + T.acc + ';mix-blend-mode:difference;opacity:' + op + '"></div>';
            else if (tv === 2) trHTML += '<div style="position:absolute;left:' + (hx * 1000).toFixed(0) + 'px;top:' + (hy * 1840).toFixed(0) + 'px;width:' + (60 + hh * 2).toFixed(0) + 'px;height:' + (40 + hh).toFixed(0) + 'px;background:' + (q % 2 ? T.acc : '#fff') + ';mix-blend-mode:difference"></div>';
            else if (tv === 3) trHTML += '<div style="position:absolute;top:0;bottom:0;left:' + (hx * 1080).toFixed(0) + 'px;width:' + (6 + hh / 3).toFixed(0) + 'px;background:' + T.acc + ';mix-blend-mode:difference;opacity:' + op + '"></div>';
          }
          if (tv === 1) { extra = ' drop-shadow(' + (30 * k2).toFixed(1) + 'px 0 0 rgba(255,0,60,.9)) drop-shadow(' + (-30 * k2).toFixed(1) + 'px 0 0 rgba(0,240,255,.9))'; x *= 0.3; }
          if (tv === 4) { extra += fr % 2 ? ' invert(1) hue-rotate(180deg)' : ''; sc = 1 + 0.08 * k2 * (fr % 3); }
          trOp = 1;
        } else if (ty === 'zoom' && Math.abs(dt) < 0.22) {
          // 5 вариантов: влёт / вылет / влёт с поворотом / сквозь с тоннелем / «удар» наружу.
          var zin = tv === 1 || tv === 4 ? -1 : 1, zu = dt < 0 ? ease((dt + 0.22) / 0.22) : 1 - ease(dt / 0.22);
          sc = dt < 0 ? (zin > 0 ? 1 + 1.6 * zu : 1 - 0.7 * zu) : (zin > 0 ? 1 - 0.45 * zu : 1 + 1.2 * zu);
          bl = (tv === 4 ? 6 : 18) * zu; fl = Math.max(fl, zu * 0.6);
          if (tv === 2) $('fxi').style.rotate = ((dt < 0 ? 1 : -1) * 20 * zu).toFixed(2) + 'deg';
          if (tv === 3) { for (var rI = 1; rI < 8; rI++) { var rad = ((rI * 160 + zu * 700) % 1300); trHTML += '<div style="position:absolute;left:' + (540 - rad) + 'px;top:' + (960 - rad) + 'px;width:' + 2 * rad + 'px;height:' + 2 * rad + 'px;border-radius:50%;border:4px solid ' + T.acc + ';opacity:' + (zu * 0.7).toFixed(2) + '"></div>'; } trOp = 1; }
        } else if (ty === 'burn' && dt > -0.15 && dt < 0.3) {
          // 5 вариантов: оранжевый засвет сбоку / белая вспышка / фиолетовая утечка света / чёрная «склейка плёнки» / пятна прожога.
          var k3 = dt < 0 ? (dt + 0.15) / 0.15 : 1 - dt / 0.3, side = ['right', 'center', 'left', 'top', 'bottom'][tv];
          var cols = [['255,200,120', '255,80,20', '120,10,0'], ['255,255,255', '255,240,220', '200,200,200'], ['255,120,255', '120,60,255', '40,0,90'], ['0,0,0', '0,0,0', '0,0,0'], ['255,220,140', '255,120,40', '90,20,0']][tv];
          br = tv === 3 ? 1 - 0.7 * k3 : 1 + 0.8 * k3; y = (fr % 2 ? 8 : 0) * k3;
          if (tv === 4) for (var bI = 0; bI < 6; bI++) trHTML += '<div style="position:absolute;left:' + (hash(i * 9 + bI) * 900) + 'px;top:' + (hash(i * 5 + bI) * 1700) + 'px;width:' + (160 + 240 * k3) + 'px;height:' + (160 + 240 * k3) + 'px;border-radius:50%;background:radial-gradient(rgba(255,240,200,' + k3 + '),rgba(255,90,0,' + (0.7 * k3) + ') 40%,transparent 70%);mix-blend-mode:screen"></div>';
          else trHTML = '<div style="position:absolute;inset:0;background:radial-gradient(ellipse at ' + side + ' 40%,rgba(' + cols[0] + ',' + (0.95 * k3).toFixed(2) + '),rgba(' + cols[1] + ',' + (0.7 * k3).toFixed(2) + ') 35%,rgba(' + cols[2] + ',' + (0.4 * k3).toFixed(2) + ') 60%,transparent 80%);mix-blend-mode:' + (tv === 3 ? 'normal' : 'screen') + '"></div>';
          if (Math.abs(dt) < 0.035) trHTML += '<div style="position:absolute;inset:0;background:#000;opacity:.85"></div>';
          trOp = 1;
        } else if (ty === 'iris' && Math.abs(dt) < 0.25) {
          // 5 вариантов формы: круг / ромб / квадрат / звезда / круг из угла.
          var rr = dt < 0 ? 1300 * (1 - ease((dt + 0.25) / 0.25)) : 1300 * ease(dt / 0.25), cx0 = tv === 4 ? 0 : IRIS[0], cy0 = tv === 4 ? 1920 : IRIS[1];
          if (tv === 4) rr *= 1.7;
          var R2 = Math.max(0, rr);
          if (tv === 1) clip = 'polygon(' + cx0 + 'px ' + (cy0 - R2) + 'px,' + (cx0 + R2) + 'px ' + cy0 + 'px,' + cx0 + 'px ' + (cy0 + R2) + 'px,' + (cx0 - R2) + 'px ' + cy0 + 'px)';
          else if (tv === 2) clip = 'inset(' + Math.max(0, cy0 - R2) + 'px ' + Math.max(0, 1080 - cx0 - R2) + 'px ' + Math.max(0, 1920 - cy0 - R2) + 'px ' + Math.max(0, cx0 - R2) + 'px)';
          else if (tv === 3) { var pts = []; for (var st = 0; st < 10; st++) { var an2 = st * Math.PI / 5 - Math.PI / 2, rs = st % 2 ? R2 * 0.5 : R2 * 1.2; pts.push((cx0 + rs * Math.cos(an2)).toFixed(0) + 'px ' + (cy0 + rs * Math.sin(an2)).toFixed(0) + 'px'); } clip = 'polygon(' + pts.join(',') + ')'; }
          else clip = 'circle(' + R2.toFixed(0) + 'px at ' + cx0 + 'px ' + cy0 + 'px)';
          if (tv === 0 || tv === 4) { trHTML = '<div style="position:absolute;left:' + (cx0 - rr).toFixed(0) + 'px;top:' + (cy0 - rr).toFixed(0) + 'px;width:' + (2 * rr).toFixed(0) + 'px;height:' + (2 * rr).toFixed(0) + 'px;border-radius:50%;border:10px solid ' + T.acc + ';box-shadow:0 0 40px ' + T.acc + '"></div>'; trOp = 1; }
        } else if (ty === 'shutter' && dt > -0.3 && dt < 0.3) {
          // 5 вариантов: горизонтальные шторки / вертикальные / наискосок / шахматка / жалюзи из центра.
          var NS = [6, 5, 8, 24, 10][tv];
          for (var sI = 0; sI < NS; sI++) {
            var dl = (tv === 4 ? Math.abs(sI - NS / 2) : sI % 8) * 0.025, cov = dt < 0 ? ease((dt + 0.3 - dl) / 0.15) : 1 - ease((dt - dl) / 0.15);
            cov = clamp(cov, 0, 1); var fill = 'background:rgb(' + T.deep + ');';
            if (tv === 0) trHTML += '<div style="position:absolute;left:0;right:0;top:' + (sI * 320) + 'px;height:' + (320 * cov + 1).toFixed(0) + 'px;' + fill + 'border-bottom:3px solid ' + T.acc + '"></div>';
            else if (tv === 1) trHTML += '<div style="position:absolute;top:0;bottom:0;left:' + (sI * 216) + 'px;width:' + (216 * cov + 1).toFixed(0) + 'px;' + fill + 'border-right:3px solid ' + T.acc + '"></div>';
            else if (tv === 2) trHTML += '<div style="position:absolute;left:-600px;width:2400px;top:' + (sI * 300 - 300) + 'px;height:' + (300 * cov + 1).toFixed(0) + 'px;' + fill + 'transform:rotate(-20deg);border-bottom:3px solid ' + T.acc + '"></div>';
            else if (tv === 3) { var cxI = sI % 4, cyI = Math.floor(sI / 4); trHTML += '<div style="position:absolute;left:' + (cxI * 270 + 135 - 135 * cov) + 'px;top:' + (cyI * 320 + 160 - 160 * cov) + 'px;width:' + (270 * cov) + 'px;height:' + (320 * cov) + 'px;' + fill + 'outline:2px solid ' + T.acc + '"></div>'; }
            else trHTML += '<div style="position:absolute;left:0;right:0;top:' + (sI * 192 + 96 - 96 * cov) + 'px;height:' + (192 * cov + 1).toFixed(0) + 'px;' + fill + '"></div>';
          }
          trOp = 1;
        } else if (ty === 'jump' && dt >= 0 && dt < 0.4) {
          // 5 вариантов: наезд / наезд+белая вспышка / отъезд / чёрный кадр / наезд с тряской.
          var ju = dt < 0.07 ? 1 : 1 - ease((dt - 0.07) / 0.33);
          sc = tv === 2 ? 1 - 0.1 * ju : 1 + 0.12 * ju;
          if (tv === 1 && dt < 0.1) fl = Math.max(fl, 1);
          if (tv === 3 && dt < 0.07) { trHTML = '<div style="position:absolute;inset:0;background:#000"></div>'; trOp = 1; }
          if (tv === 4) { x = (hash(fr) - 0.5) * 50 * ju; y = (hash(fr + 1) - 0.5) * 50 * ju; }
        }
      }
      for (var j = 0; j < PUN.length; j++) { var d = t - PUN[j][0]; if (d >= 0 && d < 0.5) { var e = Math.exp(-d * 9); kick = Math.max(kick, PUN[j][1] * e); fl = Math.max(fl, PUN[j][1] * 4 * e); } }
      var bt = tr % BEAT, pulse = 1 + PULSE * Math.exp(-bt * 9) + kick;
      var dr = Math.sin(tr * 0.7) * 6;
      if (!CUTS.some(function (c) { return (c[1] === 'spin' || (c[1] === 'zoom' && c[2] === 2)) && Math.abs(t - c[0]) < 0.36; })) $('fxi').style.rotate = '0deg';
      var simple = y === 0 && sc === 1;
      $('fxi').style.transform = simple ? 'translate(' + (x + dr).toFixed(1) + 'px,0) scale(' + pulse.toFixed(4) + ')' : 'translate(' + (x + dr).toFixed(1) + 'px,' + y.toFixed(1) + 'px) scale(' + (pulse * sc).toFixed(4) + ')';
      var f = (bl > 0.3 ? 'blur(' + bl.toFixed(1) + 'px)' : '') + (br !== 1 ? ' brightness(' + br.toFixed(2) + ') contrast(1.2)' : '') + extra;
      $('fxi').style.filter = f ? f : 'none';
      $('fx').style.clipPath = clip;
      trEl.innerHTML = trHTML; trEl.style.opacity = trOp;
      $('flash').style.opacity = clamp(Math.max(fl * WF, popFlash * 0.35), 0, 0.6).toFixed(3);
    }

    // Помощники для сцены.
    var pc = $('pc').getContext('2d');
    var K = {
      B: B, T: T, pc: pc, star: starPath, vivid: vivid, rgba: rgba, usd: usd, clamp: clamp, ease: ease, inout: inout, back: back, STAR: STAR,
      el: function (html, cls, parent) { var d = document.createElement('div'); d.className = cls || ''; d.innerHTML = html || ''; (parent || $('sc')).appendChild(d); return d; },
      img: function (src, cls) { var i = document.createElement('img'); i.src = src; i.className = cls || ''; i.style.position = 'absolute'; $('sc').appendChild(i); return i; },
      plate: function (html, rect, fs) { var d = K.el('<div class="in">' + html + '</div><div class="sh"></div><i class="c1"></i><i class="c2"></i>', 'gl3'); K.box(d, rect); if (fs) d.style.fontSize = fs + 'px'; return d; },
      // Плашка-крючок по выбранному расположению (cfg.look.layout): выравнивание, ширина, наклон.
      top: function (html, y, h, fs) { var r = LAY ? ST.topRect(LAY, y, h) : [70, y, 940, h], d = K.plate(html, r, fs); if (LAY) d.dataset.tilt = LAY.tilt; return d; },
      box: function (el, r) { el.style.left = r[0] + 'px'; el.style.top = r[1] + 'px'; el.style.width = r[2] + 'px'; el.style.height = r[3] + 'px'; },
      // Вход/выход с пружиной, размытием и наклоном. from: 'r','l','b','t','z' (из глубины). out — время ухода (необязательно).
      slam: function (el, t, at, from, out, outTo) {
        var p = (t - at) / 0.4, e = back(p), q = out != null ? ease((t - out) / 0.25) : 0;
        if (p <= 0 || q >= 1) { el.style.opacity = 0; el.style.visibility = 'hidden'; return 0; }
        el.style.visibility = 'visible'; el.style.opacity = 1 - q;
        var D = { r: [1100, 0], l: [-1100, 0], b: [0, 900], t: [0, -900], z: [0, 0] }[from || 'r'], O = { r: [1100, 0], l: [-1100, 0], b: [0, 900], t: [0, -900], z: [0, 0] }[outTo || 'l'];
        var tx = D[0] * (1 - e) + O[0] * q, ty = D[1] * (1 - e) + O[1] * q, sc = from === 'z' ? 0.6 + 0.4 * e : 1;
        el.style.transform = 'translate(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px) rotate(' + ((1 - ease(p)) * -4 + (+el.dataset.tilt || 0)).toFixed(2) + 'deg) scale(' + sc.toFixed(3) + ')';
        var bl = (1 - ease(p)) * 10 + q * 12; el.style.filter = bl > 0.3 ? 'blur(' + bl.toFixed(1) + 'px)' : 'none';
        var sh = el.querySelector(':scope > .sh'); if (sh) sh.style.left = (-300 + ease((p - 0.6) / 1.4) * 1500) + 'px';
        return ease(p);
      },
      // Объёмная пушка: n слоёв картинки по глубине (толщина), поворот в 3D, блик по форме скина, тень на полу. pose(t, {rz, ry, rx, s, blur, op, tx, ty}).
      gun3d: function (src, r, n, depth) {
        n = n || 14; depth = depth || 2.2;
        var w = K.el('<div class="shd"></div><div class="obj"></div>', 'g3'); K.box(w, r);
        var o = w.querySelector('.obj'), html = '';
        for (var i = n; i >= 1; i--) html += '<img src="' + src + '" style="transform:translateZ(' + (-i * depth).toFixed(1) + 'px);filter:brightness(' + (0.22 + 0.35 * (1 - i / n)).toFixed(2) + ') saturate(1.2)">';
        html += '<img src="' + src + '" style="transform:translateZ(0)"><div class="gls" style="-webkit-mask-image:url(\'' + src + '\')"></div>';
        o.innerHTML = html;
        var g = o.querySelector('.gls'), shd = w.querySelector('.shd');
        return { el: w, pose: function (t, p) {
          p = p || {}; var ry = p.ry || 0, rx = p.rx || 0;
          o.style.transform = 'translate(' + (p.tx || 0) + 'px,' + (p.ty || 0) + 'px) rotateZ(' + (p.rz || 0) + 'deg) rotateY(' + ry.toFixed(2) + 'deg) rotateX(' + rx.toFixed(2) + 'deg) scale(' + (p.s || 1).toFixed(3) + ')';
          g.style.backgroundPosition = (100 - ((ry + 30) / 60) * 100 + Math.sin(t * 0.7) * 20).toFixed(1) + '% 0';
          shd.style.transform = 'scaleX(' + (1 - Math.abs(ry) / 90).toFixed(3) + ')';
          w.style.display = p.op === 0 ? 'none' : 'block'; // невидимые слои не рисуем — рендер быстрее
          w.style.opacity = p.op == null ? 1 : p.op; w.style.filter = p.blur > 0.3 ? 'blur(' + p.blur.toFixed(1) + 'px)' : 'none';
        } };
      },
      // Печать по буквам с мигающим курсором (cps — букв в секунду). Возвращает долю готовности 0..1.
      type: function (el, text, t, t0, cps) {
        var n = K.clamp(Math.floor((t - t0) * (cps || 12)), 0, text.length), cur = (Math.floor(K.tr * 2.2) % 2 === 0 || n < text.length) && t >= t0 ? '<span class="cur">|</span>' : '';
        el.innerHTML = text.slice(0, n).replace(/</g, '&lt;') + cur; return text.length ? n / text.length : 1;
      },
      // «Перевод» строки: буквы по очереди мелькают случайными (кириллица+латиница) и встают в нужные. Случайность — от номера кадра.
      scramble: function (el, from, to, t, t0, dur) {
        var u = K.clamp((t - t0) / dur, 0, 1), L = Math.max(from.length, to.length), f = Math.floor(K.tr * 30), out = '';
        var ABC = 'АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЭЮЯABCDEFGHKLMNPRSTUVWXYZ0123456789';
        for (var i = 0; i < L; i++) {
          var done = u * (L + 6) - i;
          if (done >= 6) out += to.charAt(i);
          else if (done > 0) { var h = ((f * 2654435761 + i * 40503) >>> 0) % ABC.length; out += to.charAt(i) === ' ' ? ' ' : ABC.charAt(h); }
          else out += from.charAt(i);
        }
        el.textContent = out; return u;
      },
      // Счётчик между a и b с вертикальным размытием, пока катится.
      roll: function (a, b, t, t0, dur) { var u = inout((t - t0) / dur); return { v: a + (b - a) * u, blur: u > 0 && u < 1 ? Math.sin(u * Math.PI) * 6 : 0 }; }
    };
    if (cfg.init) cfg.init(K);

    var HOLDS = (cfg.holds || []).slice().sort(function (a, b) { return a[0] - b[0]; });
    function sceneT(t) { var acc = 0; for (var i = 0; i < HOLDS.length; i++) { var st = HOLDS[i][0] + acc; if (t < st) break; if (t < st + HOLDS[i][1]) return HOLDS[i][0]; acc += HOLDS[i][1]; } return t - acc; }
    window.frameAt = function (tr) {
      var t = sceneT(tr), wait = drawSlab(t);
      pc.clearRect(0, 0, 1080, 1920);
      drawBg(tr); K.tr = tr; cfg.scene(t, K); drawPops(t); drawCam(t, tr); drawMb(t); drawGrain(tr);
      return wait;
    };
    window.frameAt(0);
  }
  window.KIT = { run: run };
})();
