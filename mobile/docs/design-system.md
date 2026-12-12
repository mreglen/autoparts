# Дизайн-система мобильных приложений «Свой Гараж»

Источник правды — Penpot «Свой Гараж — Mobile Redesign» (extraction: `mobile/docs/penpot-extract/`) и код: `mobile/app/shared/theme/tokens.ts`. Мобильная тема самостоятельная — больше **не** генерируется из веб tailwind-конфига. Общий UI-kit — `mobile/app/shared/` (резолвится как `@sg/shared` в обоих приложениях).

Тема только **светлая** (`useTheme().isDark === false`, заглушка для совместимости).

## 1. Роли и навигация

| Приложение / роль | Табы | Навигатор |
|---|---|---|
| `mobile/app`, сотрудник | Сегодня · Записи · Заказы · План · Чаты · Ещё | `src/navigation/RootNavigator.tsx` |
| `mobile/app`, клиент | Гараж · Записи · Чаты · Поиск · Корзина · Ещё | `src/navigation/ClientTabs.tsx` |
| `mobile/seller`, продавец | Склад · Заказы · Запчасти · Чаты · Ещё | `mobile/seller/src/navigation/` |

- Таб-бар — общий `shared/components/AppTabBar.tsx`: белая полоса, активный таб — синий pill-индикатор за иконкой, иконки lucide 20px, лейбл 10–11px.
- Вложенные экраны — нативные header'ы (`headerStyle: colors.surface`, `headerTintColor: colors.ink`) либо `DetailHeader` (back-chevron + 21/800).
- Корневые таб-экраны — `ScreenHeader` (title 26/800 + subtitle 13/400 + right-icons).

## 2. Цвет (`palette` в `shared/theme/tokens.ts`)

| Токен | Light | Применение |
|---|---|---|
| `brand` `#2563eb` | brand-500 | Кнопки primary/cta, активный чип, pill-индикатор таба |
| `brandSoft` `#eff6ff` | brand-50 | Подложки выделения, бейджи, икон-баббл `#eaf3ff` |
| `accent` `#f97316` | accent-500 | Цены, «в корзину», офферы |
| `surface` `#ffffff` | — | Карточки, листы, поля |
| `background` `#f4f7fa` | surface.background | Фон экрана |
| `surfaceSubtle` `#f1f5f9` | — | Внутренние заливки, скелетоны, степперы |
| `ink` `#0f172a` | — | Основной текст |
| `inkSoft` `#334155` / `inkMuted` `#64748b` / `inkFaint` `#94a3b8` | — | Вторичный текст / метаданные / плейсхолдеры |
| `line` `#dce4ec` / `lineSoft` `#eef2f7` | — | Бордеры карточек / разделители |
| `success` `#059669` + `successSoft` `#ecfdf5` | — | Оплачено, готово |
| `warning` `#d97706` + `warningSoft` `#fffbeb` | — | Ожидание, stale-данные, офлайн |
| `danger` `#dc2626` + `dangerSoft` `#fef2f2` | — | Ошибки, удаление, бейджи-счётчики |
| Hero-градиент | `#0b4fb3` → `#3b93f7` (вертикально) | `HeroCard`, логин |

## 3. Типографика

Шрифт — **Golos Text** (`expo-font`, ассеты в `mobile/app/assets/fonts/` + `mobile/seller/assets/fonts/`, загрузка в `App.tsx`). Весь текст — только через `AppText` / `AppTextInput` из `shared/components/ui` (подставляют fontFamily + вес), никаких голых `Text`/`TextInput` в экранах.

| Стиль (`typography.*`) | px / lineHeight | Вес | Где |
|---|---|---|---|
| `display` | 26 / 32.5 | 800 | Заголовок корневого экрана (ScreenHeader) |
| `hero` | 22 / 27.5 | 800 | Hero-карточки, крупные суммы |
| `title` | 18 / 22.5 | 800 | Карточки, ключевые значения |
| `section` | 17 / 21.25 | 800 | Заголовки секций |
| `body` | 14 / 17.5 | 500 | Основной текст, строки |
| `caption` | 12 / 15 | 400 | Метки, даты, метаданные |

## 4. Сетка и радиусы

- Поля экрана — **20px** (`spacing.screenX`), внутри карточек 12–16, базовый шаг 8.
- `radius`: `input 14` (поля, строки r14/17), `card 20`, `hero 24`, `sheet 28`, `pill 999` (кнопки и чипы — полностью скруглённые).
- Карточка по умолчанию: `backgroundColor: surface` + `borderWidth: 1` + `borderColor: line` + `borderRadius: 20` — **без теней** на заливках `surfaceSubtle` как карточки (subtle — только внутренние элементы: степперы, чипсы-фоны, скелетоны).

## 5. Иконки

Только **lucide-react-native** (`@expo/vector-icons` удалён из обоих приложений). Размеры: 18–20px в строках/кнопках, 22–24 в hero. Стандартный приём — `IconBubble` (квадрат 40–42, r14, фон `#eaf3ff`, иконка brand/inkSoft 18–20px).

## 6. Компоненты (`shared/components/ui/`)

**Building blocks экранов:**

| Компонент | Назначение |
|---|---|
| `ScreenHeader` | Шапка таб-экрана: title 26/800 + subtitle + `right`/`actionIcon` |
| `DetailHeader` | Шапка вложенного экрана: back-chevron + title 21/800 + subtitle + `right` |
| `SectionHeader` | Заголовок секции + опциональная ссылка-действие |
| `StatCard` | Метрика: value 20/800 (tone) + label 10.5/500, r17 |
| `HeroCard` | Градиентная карточка (`expo-linear-gradient`, #0b4fb3→#3b93f7) |
| `ProgressBar` | h6 r3 полоса прогресса |
| `DatePill` | 46×58 r17, дата+день недели (планировщик) |
| `MenuRow` | Строка меню «Ещё»: IconBubble + title + subtitle + chevron |

**Базовые:**

| Компонент | API / правила |
|---|---|
| `Button` | `title`, `variant: primary \| secondary \| danger \| ghost \| cta`, `loading`, `icon` — pill, h48 |
| `Chip` | `title` + `active` (НЕ `label`), pill |
| `Badge` | `title` + `variant: success \| warning \| danger \| brand \| neutral` — пилюли статусов `*Soft`/`*` |
| `ListRow` | `title`/`subtitle`/`right`/`trailing`/`icon`/`onPress`/`destructive` — **нет** prop `badge`; строка кликабельная целиком, действия в sheet |
| `SearchField` | `value`/`onChangeText`/`placeholder` |
| `TextField` | `label`/`error`, белое поле + бордер `line`, r14, h48 |
| `MoneyField` | как TextField, **без** prop `label` |
| `DateField`, `DatePickerField` | поле + нативный пикер |
| `Sheet` | bottom-sheet r28, grabber |
| `ConfirmDialog` | скрим + карточка; деструктив — danger справа |
| `Toast` | плашка сверху, автоскрытие — все уведомления об операциях |
| `Skeleton` | блоки surfaceSubtle, пульс |
| `EmptyState` | `icon`/`title`/`subtitle`/`actionTitle`/`onAction` |
| `StaleDataBadge` | warningSoft-плашка «Данные от …» — обязательна на устаревших кэшах |

## 7. Принципы

1. **Только семантические токены** — `colors.*` из `useTheme()`, никаких сырых hex в экранах (искл.: hero-градиент и `#eaf3ff` баббл — в токенах/блоках).
2. **Офлайн-first**: чтение работает из кэша, stale-данные маркируются `StaleDataBadge`, `OfflineBanner` глобально.
3. **Одно действие — один жест**: строки кликабельны целиком, действия — в sheet/диалоге.
4. **Всё состояние видно**: загрузка → skeleton, пусто → `EmptyState`, офлайн → badge, ошибка → toast + retry.
5. **Консистентность**: ряды — белая карточка r14/17 + бордер `line` + IconBubble + title 14.5/700 + sub 11.5/400 muted + Badge/ChevronRight справа.
