# Penpot extraction — Foundations (извлечено из файла «Свой Гараж — Mobile Redesign»)

Источник: страница `01 Foundations`, борд `Final direction · Foundations`.

## Final direction

**Выбрано: Concept A + авторизация B · сине-оранжевая палитра · Golos Text**

## Цвета (swatches, точные hex)

| Токен | Hex |
|---|---|
| Brand / primary | `#1366d6` |
| Brand strong | `#0b4fb3` |
| Accent / money CTA | `#f97316` |
| Background | `#f4f7fa` |
| Surface | `#ffffff` |
| Border | `#dce4ec` |
| Success | `#059669` |
| Warning | `#d97706` |
| Danger | `#dc2626` |

Дополнительные цвета из компонентов:
- Ink/основной текст: `#0f172a` (из secondary button)
- Muted текст chip: `#64748b`
- Chip inactive fill: `#f8fafc`

## Типографика — Golos Text

| Стиль | Размер | Weight | Line-height |
|---|---|---|---|
| Заголовок экрана | 26 | 800 | 1.25 |
| Секционный заголовок | 17 | 800 | 1.25 |
| Карточка / ключевое значение | 18 | 800 | 1.25 |
| Основной текст | 14 | 500 | 1.25 |
| Вторичный текст и подписи | 12 | 400 | 1.25 |
| Текст-комментарий (мелкий) | 12 | 500 | 1.4 |

Примечание: в борде компонентов текстовые ноды помечены fontFamily "Inter Tight" —
вероятно, борд не обновлён после выбора Golos Text. Приоритет — Golos Text (явно указан в Final direction).
Проверить по Ops v2 экранам при детальном извлечении.

## Радиусы

| Элемент | Radius |
|---|---|
| inputs | 12 |
| rows | 16 |
| cards | 20 |
| hero | 24 |
| sheets | 28 |
| buttons (pill) | 24 (при высоте 48 — полный скруглённый) |
| chips | 15 (при высоте 30 — pill) |

## Сетка и отступы

- 20px по краям экрана
- 12–16px внутри карточек
- 8px базовый шаг

## Компоненты (борд `Final direction · Components`)

### Buttons (h=48, radius=24, текст 15/700 белый, padding-x ~10-20)
- Primary: fill `#1366d6`, текст `#ffffff`
- Оплата / CTA: fill `#f97316`, текст `#ffffff`
- Secondary: fill белый/прозрачный, border 1px `#dce4ec`, текст `#0f172a`

### Chips (h=30, radius=15)
- Active: fill `#1366d6`, текст `#ffffff` 12/700
- Inactive: fill `#f8fafc`, border 1px `#dce4ec`, текст `#64748b` 12/500

### Badges (h=24) — готов / запчасти / долг / новый — детали извлекаются

### Input поиска: h=48, w=512 — детали извлекаются

### Menu row: h=64 — детали извлекаются

### Part row (товар/запчасть): 350x74 — детали извлекаются

### Navigation preview: 512x110 — детали извлекаются

## Принципы (из борда компонентов)

«Принцип: одна основная кнопка на экран, статусы pills, деньги…» (текст обрезан — дочитать)

## Компоненты — детальные спецификации (extracted)

### Badges (h=24, radius=12, текст 10.5/700, padding-x 7)
| Вариант | Фон | Текст |
|---|---|---|
| готов / success | `#ecfdf5` | `#059669` |
| запчасти / warning | `#fffbeb` | `#d97706` |
| долг / danger | `#fef2f2` | `#dc2626` |
| новый / brand | `#eaf3ff` | `#1366d6` |

Важно: фирменный soft-blue — `#eaf3ff` (brandSoft).

### Input (поиск): h=48, radius=14, fill #fff, border 1px `#dce4ec`, placeholder 14/400 `#64748b`, padding-x 14

### Menu row: h=64, radius=17, fill #fff, border 1px `#dce4ec`
- icon bubble: ellipse 40×40 fill `#eaf3ff`, внутри 24px brand-иконка (stroke 2)
- title: 14.5/700 `#0f172a` Golos Text, x=64
- subtitle: 11.5/400 `#64748b`
- chevron-right 24px `#64748b` справа

### Part row: 350×74, radius=18, fill #fff, border 1px
- part icon ellipse 42×42 `#eaf3ff`, box-иконка brand
- title 14/800 `#0f172a`, subtitle 11/400 `#64748b`
- qty badge success-style, цена 13/800 `#0f172a` справа

### Навигация (preview в борде компонентов — СТАРЫЙ состав табов)
- Иконки 24px, stroke 2, round — стиль Lucide; active `#1366d6`, inactive `#64748b`
- Active indicator: полоска 56×4 radius 2 brand над активной иконкой
- Авторитетный макет навигации — фрейм `System · Единая навигация · Ops v2` (извлекается отдельно)

### Примечание по шрифтам в борде
Кнопки/чипсы/бейджи в борде помечены Inter Tight (legacy), но menu/part rows — Golos Text.
Final direction однозначно: Golos Text везде.

## Корректировка brand-цвета (2026-12-12, статистика v2)

Все Ops v2 экраны используют **#2563eb** (Tailwind blue-600) вместо #1366d6 из старого
борда Foundations: 21 экран проверен, #1366d6 не встречается ни разу.
Принято: **brand primary = #2563eb, brandSoft = #eff6ff** (blue-50), brandStrong = #1d4ed8 (blue-700).
Решение пользователя: «по редизайну» — фактическое состояние v2-экранов и есть актуальный редизайн.
