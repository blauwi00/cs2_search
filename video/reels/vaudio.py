# Звук ролика «инвентарь» (20 с, 125 BPM): бит, «хлыст» на склейках, щелчки карточек и касаний, подъём на итоге, звон цели.
# Всё синтезом (numpy), без чужих записей. Запуск: python3 vaudio.py out.wav (звук inv) или python3 vaudio.py <ролик>.audio.json out.wav
# В json: cuts, wordClicks, cardClicks, taps, riser, drop, ding, pops, chimes, finClicks, ticks, impacts (секунды), rattle [[t0,t1,в_сек]],
# bpm (125), dur (20), kick (0.9 — громкость бочки). Чего нет — берётся как у inv.
import sys, wave, json, numpy as np
C = {'cuts': [1.5, 3.9, 6.0, 8.0, 11.5, 14.5, 17.5], 'wordClicks': [0, 2.7, 12.5], 'cardClicks': [8.0 + k * 0.48 + 0.28 for k in range(6)],
     'taps': [3.26, 6.39, 16.2], 'riser': 11.6, 'drop': 12.35, 'ding': 16.3, 'pops': [], 'chimes': [], 'finClicks': [17.8, 18.1, 18.4]}
if len(sys.argv) > 2: C.update(json.load(open(sys.argv[1]))); sys.argv = [sys.argv[0], sys.argv[2]]
SR, DUR, BEAT = 44100, float(C.get('dur', 20.0)), 60 / C.get('bpm', 125)
N = int(SR * DUR); t = np.arange(N) / SR; out = np.zeros(N)
rng = np.random.default_rng(7)
def add(at, sig, gain=1.0):
    i = int(at * SR); j = min(N, i + len(sig))
    if 0 <= i < N: out[i:j] += sig[: j - i] * gain
def env(d, a=0.003, r=None):
    n = int(SR * d); x = np.arange(n) / SR; e = np.minimum(1, x / a)
    return e * np.exp(-x / (r or d / 4))
def kick():
    d = 0.35; x = np.arange(int(SR * d)) / SR; f = 48 + 110 * np.exp(-x * 30)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-x * 7.5)
def hat(): return rng.standard_normal(int(SR * 0.05)) * env(0.05, 0.001, 0.012)
def click(f=2400): d = 0.04; x = np.arange(int(SR * d)) / SR; return np.sin(2 * np.pi * f * x) * np.exp(-x * 120)
def whoosh(d=0.32):
    n = int(SR * d); x = np.arange(n) / SR; w = rng.standard_normal(n)
    k = np.exp(-((x - d * 0.75) / (d * 0.3)) ** 2)   # нарастает к склейке
    sm = np.convolve(w, np.ones(12) / 12, 'same'); return (w - sm) * k * 0.6 + sm * k * 0.9
def impact(): d = 0.6; x = np.arange(int(SR * d)) / SR; return (np.sin(2 * np.pi * 42 * x) * 0.9 + rng.standard_normal(len(x)) * 0.15 * np.exp(-x * 25)) * np.exp(-x * 5)
def riser(d):
    x = np.arange(int(SR * d)) / SR; f = 300 + 900 * (x / d) ** 2
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * (x / d) ** 1.5 * 0.35
def ding(f=1318.5): d = 1.2; x = np.arange(int(SR * d)) / SR; return (np.sin(2 * np.pi * f * x) + 0.4 * np.sin(2 * np.pi * f * 2.01 * x)) * np.exp(-x * 3.5) * 0.5
def drop(): d = 0.5; x = np.arange(int(SR * d)) / SR; f = 520 * np.exp(-x * 4); return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-x * 5) * 0.5
# бит: бочка на долю, хэт на слабую долю, саб под бочкой; в финале затихает
MUSIC = C.get('music', True)   # False — без бита и баса: музыку владелец ставит сам из трендов TikTok
b = 0.0
while MUSIC and b < DUR - 0.3:
    g = 1.0 if b < DUR - 1.0 else 0.4
    add(b, kick(), C.get('kick', 0.9) * g); add(b + BEAT / 2, hat(), 0.25 * g); b += BEAT
bass_notes = [55, 55, 65.4, 49]  # A1 A1 C2 G1 — по такту
for i, b in enumerate(np.arange(0, DUR - 0.8, BEAT * 4) if MUSIC else []):
    f = bass_notes[i % 4]; d = BEAT * 4; x = np.arange(int(SR * d)) / SR
    add(b, np.sin(2 * np.pi * f * x) * np.minimum(1, x / 0.02) * np.exp(-x * 0.6) * 0.28)
def pop(): d = 0.2; x = np.arange(int(SR * d)) / SR; w = rng.standard_normal(len(x)); return w * (x / d) ** 2 * 0.5
def chime():
    o = np.zeros(int(SR * 1.4))
    for i, f in enumerate([1318.5, 1568.0, 2093.0]):
        d = ding(f); j = int(SR * 0.09 * i); o[j:j + len(d)] += d[: len(o) - j] * 0.8
    return o
# Склейки: у каждого перехода свой звук (cuts — [время] или [[время, переход]]).
def boom(): d = 0.5; x = np.arange(int(SR * d)) / SR; return np.sin(2 * np.pi * (38 + 40 * np.exp(-x * 20)) * x) * np.exp(-x * 6)
def noise(d, k=30): return rng.standard_normal(int(SR * d)) * np.exp(-np.arange(int(SR * d)) / SR * k)
for c in C['cuts']:
    c, ty = (c, C.get('trans', 'whip')) if not isinstance(c, list) else c
    if ty == 'whip': add(c - 0.3, whoosh(), 0.55); add(c, impact(), 0.5)
    elif ty == 'glitch':
        for k in range(8): add(c - 0.12 + k * 0.03, click(900 + (k % 3) * 700), 0.4)
        add(c, noise(0.12, 20), 0.15)
    elif ty == 'zoom': add(c - 0.45, whoosh(0.5), 0.6); add(c, boom(), 0.6)
    elif ty == 'burn': add(c - 0.05, click(1500), 0.5); add(c, noise(0.35, 8), 0.12)
    elif ty == 'iris': add(c - 0.25, click(2400), 0.4); add(c, boom(), 0.45)
    elif ty == 'shutter':
        for k in range(6): add(c - 0.3 + k * 0.03, click(3000 - k * 200), 0.35)
    elif ty == 'jump': add(c, boom(), 0.75)
    elif ty == 'push': add(c - 0.2, whoosh(0.25), 0.5); add(c, click(1800), 0.4)
    elif ty == 'spin': add(c - 0.25, whoosh(0.3), 0.55); add(c, impact(), 0.35)
    elif ty == 'split': add(c - 0.28, click(2600), 0.35); add(c, boom(), 0.4)
for w in C['wordClicks']: add(w, click(1800), 0.35)          # смена слова без склейки
for k, c in enumerate(C['cardClicks']): add(c, click(2600 + k * 120), 0.5)   # карточки
for c in C['taps']: add(c, click(3200), 0.45)                # касания в приложении
for c in C['pops']: add(c - 0.2, pop(), 0.6); add(c, click(3200), 0.55)   # крупная кнопка вылетает
if C['riser'] is not None: add(C['riser'], riser(0.7), 1.0)
if C['drop'] is not None: add(C['drop'], drop(), 1.0)
if C['ding'] is not None: add(C['ding'], ding(), 1.0)
for c in C['chimes']: add(c, chime(), 0.9)
for c in C['finClicks']: add(c, click(2200), 0.45)
for c in C.get('ticks', []): add(c, click(3600), 0.18)
for c in C.get('impacts', []): add(c, impact(), 0.7)
for a, b, rate in C.get('rattle', []):
    k = 0; x = a
    while x < b: add(x, click(2800 + (k % 5) * 160), 0.22); k += 1; x += 1.0 / rate
out *= np.minimum(1, (DUR - t) / 0.4)
out = out / np.max(np.abs(out)) * 0.89
with wave.open(sys.argv[1], 'w') as f:
    f.setnchannels(1); f.setsampwidth(2); f.setframerate(SR); f.writeframes((out * 32767).astype('<i2').tobytes())
print('ok', sys.argv[1])
