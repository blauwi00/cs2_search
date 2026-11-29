# Сборщик

Канонический код перенесён из .github/scripts. Старые пути служат совместимости. [collect.mjs](collect.mjs) — основной сценарий.

- [caseev.mjs](caseev.mjs)
- [catalogtokens.mjs](catalogtokens.mjs)
- [collect.mjs](collect.mjs)
- [collections.mjs](collections.mjs)
- [extranews.mjs](extranews.mjs)
- [inspect.mjs](inspect.mjs)
- [marketweek.mjs](marketweek.mjs)
- [newsscore.mjs](newsscore.mjs)
- [patchnotes.mjs](patchnotes.mjs)
- [reellog.mjs](reellog.mjs)
- [runames.mjs](runames.mjs)
- [snapshot.mjs](snapshot.mjs)

[Расписание](../.github/workflows/collect.yml) · [Приём данных](../src/ingest.ts) · [Домашний агент](../home/update.mjs)

Алгоритм сбора пока не изменён. Выделение адаптеров поставщиков, валидации и отказ от домашнего агента — следующий этап.
