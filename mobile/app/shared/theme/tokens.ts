// Дизайн-токены мобильных приложений «Свой Гараж».
// Источник истины: Penpot «Свой Гараж — Mobile Redesign», страница 01 Foundations,
// борд «Final direction · Foundations» + фактические Ops v2 экрана (brand #2563eb — доказано статистикой v2, Golos Text).
// Файл больше НЕ генерируется из веб tailwind-конфига — мобильная тема самостоятельная.
// Точные значения сверены с extraction: mobile/docs/penpot-extract/foundations.md

export const palette = {
  brand: {
    "50": "#eff6ff",
    "100": "#dbeafe",
    "200": "#bfdbfe",
    "300": "#93c5fd",
    "400": "#60a5fa",
    "500": "#2563eb",
    "600": "#1d4ed8",
    "700": "#1e40af",
    "800": "#1e3a8a",
    "900": "#172f6b",
    DEFAULT: "#2563eb",
  },
  accent: {
    "50": "#fff7ed",
    "100": "#ffedd5",
    "200": "#fed7aa",
    "300": "#fdba74",
    "400": "#fb923c",
    "500": "#f97316",
    "600": "#ea580c",
    "700": "#c2410c",
    DEFAULT: "#f97316",
  },
  surface: {
    DEFAULT: "#ffffff",
    muted: "#f8fafc",
    subtle: "#f1f5f9",
    background: "#f4f7fa",
    inverse: "#0f172a",
  },
  ink: {
    DEFAULT: "#0f172a",
    soft: "#334155",
    muted: "#64748b",
    faint: "#94a3b8",
  },
  line: {
    DEFAULT: "#dce4ec",
    strong: "#c3cfdb",
    soft: "#eef2f7",
  },
  success: {
    "50": "#ecfdf5",
    "100": "#d1fae5",
    "600": "#059669",
    "700": "#047857",
    DEFAULT: "#059669",
  },
  warning: {
    "50": "#fffbeb",
    "100": "#fef3c7",
    "600": "#d97706",
    "700": "#b45309",
    DEFAULT: "#d97706",
  },
  danger: {
    "50": "#fef2f2",
    "100": "#fee2e2",
    "600": "#dc2626",
    "700": "#b91c1c",
    DEFAULT: "#dc2626",
  },
} as const;

/** Типографика Golos Text из Foundations: размеры в px, lineHeight — множитель 1.25. */
export const fontSizePx = {
  display: 26,
  hero: 22,
  title: 18,
  section: 17,
  body: 14,
  caption: 12,
} as const;

export const typography = {
  /** Заголовок экрана: 26/800. */
  display: {
    fontSize: 26,
    lineHeight: 32.5,
    fontWeight: "800",
  },
  /** Крупное значение в hero/сводках. */
  hero: {
    fontSize: 22,
    lineHeight: 27.5,
    fontWeight: "800",
  },
  /** Карточка / ключевое значение: 18/800. */
  title: {
    fontSize: 18,
    lineHeight: 22.5,
    fontWeight: "800",
  },
  /** Секционный заголовок: 17/800. */
  section: {
    fontSize: 17,
    lineHeight: 21.25,
    fontWeight: "800",
  },
  /** Основной текст интерфейса: 14/500. */
  body: {
    fontSize: 14,
    lineHeight: 17.5,
    fontWeight: "500",
  },
  /** Вторичный текст и подписи: 12/400. */
  caption: {
    fontSize: 12,
    lineHeight: 15,
    fontWeight: "400",
  },
} as const;

/** Радиусы из Foundations: 12 inputs, 16 rows, 20 cards, 24 hero, 28 sheets. */
export const radius = {
  input: 14,
  row: 17,
  card: 20,
  hero: 24,
  sheet: 28,
  /** Кнопки и чипсы — полностью скруглённые (pill). */
  pill: 999,
} as const;

/** Сетка: 20px края экрана, 12–16px внутри карточек, базовый шаг 8. */
export const spacing = {
  screenX: 20,
  cardInner: 16,
  cardInnerSm: 12,
  base: 8,
} as const;
