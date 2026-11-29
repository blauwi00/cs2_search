# Карта проекта

## Вкладки

- [Главная](home/README.md)
- [Мои скины и инвентарь](inventory/README.md)
- [Идеи и сделки](deals/README.md)
- [Цены и поиск](market/README.md)
- [Карточка предмета](item/README.md)
- [Ещё и настройки](more/README.md)
- [Разгон баланса](rally/README.md)
- [Владелец и люди](owner/README.md)
- [Калькулятор](calculator/README.md)
- [Поддержка](support/README.md)
- [Telegram: посты и уведомления](telegram/README.md)

## Системные модули

- [Визуал](../../src/visual/README.md)
- [Сборщик](../../collector/README.md)
- [Серверное API](../../src/webapp/README.md)
- [Бизнес-логика](../../src/core/README.md)
- [Telegram](../../src/telegram/README.md)
- [База](../../src/storage/README.md)
- [Площадки](../../src/api/README.md)
- [Тесты](../../tests/README.md)
- [Видео](../../video/README.md)
- [ТЗ 2.0](../cenolov-v2/cenolov_v2_prompt.md)

Поток: collector → ingest → D1 → core → API → visual. Физически разбиты исходники визуала, сборщик перенесён. API, pipeline и ingest ещё нуждаются в декомпозиции; не выдавать эту фазу за полный рефакторинг.
