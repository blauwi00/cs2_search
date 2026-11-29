# Ценолов — карта репозитория

**Начни здесь:** [Навигация по проекту](docs/architecture/README.md).

## Вкладки приложения

- [Главная](docs/architecture/home/README.md)
- [Мои скины и инвентарь](docs/architecture/inventory/README.md)
- [Идеи и сделки](docs/architecture/deals/README.md)
- [Цены и поиск](docs/architecture/market/README.md)
- [Карточка предмета](docs/architecture/item/README.md)
- [Ещё и настройки](docs/architecture/more/README.md)
- [Разгон баланса](docs/architecture/rally/README.md)
- [Владелец и люди](docs/architecture/owner/README.md)
- [Калькулятор](docs/architecture/calculator/README.md)
- [Поддержка](docs/architecture/support/README.md)
## Что за что отвечает

| Папка | Назначение |
|---|---|
| [src/visual](src/visual/README.md) | Экраны, оформление, анимации, картинки канала |
| [collector](collector/README.md) | Сбор рыночных данных |
| [src/webapp](src/webapp/README.md) | API приложения |
| [src/core](src/core/README.md) | Расчёты, сигналы, аналитика |
| [src/telegram](src/telegram/README.md) | Сообщения, меню, команды |
| [src/storage](src/storage/README.md) | База данных |
| [src/api](src/api/README.md) | Интеграции площадок |
| [migrations](migrations/README.md) | Миграции D1 |
| [tests](tests/README.md) | Тесты |
| [video](video/README.md) | Рекламные материалы |
| [docs/architecture/telegram](docs/architecture/telegram/README.md) | Новый дизайн постов и подписки |

[Старая подробная документация и инструкции](docs/architecture/legacy-readme.md) сохранены. [ТЗ Ценолов 2.0](docs/cenolov-v2/cenolov_v2_prompt.md).

Статус: первый этап структурного рефакторинга. Боевой деплой не выполнять до CI и ручной проверки.
