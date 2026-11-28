# Звуковые события ролика в «времени сцены» → реальное время с учётом пауз holds → <ролик>.audio.json.
# python3 vaudio_map.py <ролик>.audio.json '<holds json>' '<events json>' '<extra json>'
import json, sys
out, holds, ev, extra = sys.argv[1], json.loads(sys.argv[2]), json.loads(sys.argv[3]), json.loads(sys.argv[4] if len(sys.argv) > 4 else '{}')
R = lambda x: round(x + sum(h[1] for h in holds if h[0] < x), 3)
a = {k: ([[R(v[0]), R(v[1]), v[2]] if isinstance(v, list) else R(v) for v in vals] if isinstance(vals, list) else (R(vals) if isinstance(vals, (int, float)) else vals)) for k, vals in ev.items()}
a.update(extra); json.dump(a, open(out, 'w')); print(out, a.get('dur'))
