# Navigation extraction — «System · Единая навигация · Ops v2»

Авторитетный фрейм финальной навигации staff-приложения (новее первых Ops-экранов).
**Решение пользователя: делаем строго по редизайну → этот вариант табов.**

## Состав табов staff (6)

1. Сегодня — icon home — dashboard
2. Записи — icon calendar — inspections
3. Заказы — icon clipboard — orders
4. План — icon planner — planner
5. Чаты — icon chat — chat
6. Ещё — icon more — secondary

Склад, финансы, отчёты, клиенты и настройки доступны через «Ещё» и быстрые переходы.

## Дизайн таб-бара

- Белый фон, верхняя обводка 1px #e2e8f0, высота 80 (с safe-area)
- Active: pill-индикатор 48×4 radius 2 над иконкой, цвет #2563eb (в макете; конфликт с brand #1366d6 — уточняется по v2-экранам)
- Иконки 20px stroke-стиля, активная brand-цвета, неактивная #64748b
- Лейблы 8.6px Golos Text: active 800 brand, inactive 500 #64748b
- Лейбл центрирован в слоте 63px

## Меню «Ещё» (строки разделов)

Строка 350×56, radius 16, white, border 1px #e2e8f0:
- icon bubble ellipse 40×40 fill #eff6ff (ещё один вариант brandSoft!), иконка 22px
- title 14/800 #0f172a, x=64
- subtitle 11.7/400 #64748b
- chevronRight 18px справа

## Заголовок экрана (паттерн из этого фрейма)

- Title 25/800 #0f172a Golos Text, x=20 y≈56 — крупный заголовок внутри экрана
- Subtitle 12.5/400 #64748b под ним
- Секционные заголовки 17/800

## Примечание о фонах

Фон экрана в этом фрейме: #f5f7fb (≈ #f4f7fa из foundations — расхождение в 1 бит, берём #f4f7fa как canonical).
BrandSoft встречается в двух вариантах: #eaf3ff (components) и #eff6ff (nav menu). Берём #eaf3ff из Components-борда как canonical? Либо #eff6ff… — проверить по v2 экранам.
