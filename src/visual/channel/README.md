# Визуал Telegram-канала

[render-card.mjs](render-card.mjs) — генератор изображений для постов. [src/core/channel.ts](../../core/channel.ts) — содержание; [src/core/postfmt.ts](../../core/postfmt.ts) — формат; [src/core/pipeline.ts](../../core/pipeline.ts) — публикация. Новое ТЗ: [Telegram](../../../docs/architecture/telegram/README.md).

## Новый дизайн (в разработке)

[templates.mjs](templates.mjs) содержит разметку и стили. render-card.mjs только рендерит и отправляет JPG. Фокус: крупные цифры, один главный предмет, фактические котировки, отсутствие выдуманных графиков. Если изображения нет, оно не подменяется случайным кейсом. Проверка переполнения предотвращает обрезанные карточки. Короткие подписи: src/core/insights.ts и marketweek.ts. Персональные подписки и остальные посты — отдельная задача.
