import { palette } from "./tokens";

// Тема приложения. По решению владельца продукта сейчас поддерживается только
// светлая тема — строго как в Penpot «Final direction». Тёмные варианты в макете
// есть, но отложены: семантическая структура токенов сохранена, поэтому dark
// можно будет вернуть без переписывания экранов.

export interface ThemeColors {
  brand: string;
  brandStrong: string;
  brandSoft: string;
  accent: string;
  accentSoft: string;
  background: string;
  surface: string;
  surfaceMuted: string;
  surfaceSubtle: string;
  ink: string;
  inkSoft: string;
  inkMuted: string;
  inkFaint: string;
  line: string;
  lineStrong: string;
  lineSoft: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
}

const light: ThemeColors = {
  brand: palette.brand[500],
  brandStrong: palette.brand[600],
  brandSoft: palette.brand[50],
  accent: palette.accent[500],
  accentSoft: palette.accent[50],
  background: palette.surface.background,
  surface: palette.surface.DEFAULT,
  surfaceMuted: palette.surface.muted,
  surfaceSubtle: palette.surface.subtle,
  ink: palette.ink.DEFAULT,
  inkSoft: palette.ink.soft,
  inkMuted: palette.ink.muted,
  inkFaint: palette.ink.faint,
  line: palette.line.DEFAULT,
  lineStrong: palette.line.strong,
  lineSoft: palette.line.soft,
  success: palette.success[600],
  successSoft: palette.success[50],
  warning: palette.warning[600],
  warningSoft: palette.warning[50],
  danger: palette.danger[600],
  dangerSoft: palette.danger[50],
};

const colors = light;

export function useTheme() {
  return {
    colors,
    isDark: false,
  };
}

export type Theme = ReturnType<typeof useTheme>;
