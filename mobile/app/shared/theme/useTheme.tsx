import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useColorScheme } from "react-native";

import { readJson, writeJson } from "../storage/kv";
import { palette } from "./tokens";

// Тема приложения. Семантическая структура токенов — из Penpot «Final direction»;
// тёмная палитра собрана на той же шкале slate/blue (значения в комментариях).
// Режим: "system" (следует за темой телефона) | "light" | "dark".

export type ThemeMode = "system" | "light" | "dark";

const MODE_KEY = "sg:theme-mode";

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
  successStrong: string;
  /** Статус «Выполнен» — sky-500 как на сайте (bg-sky-500). */
  sky: string;
  skySoft: string;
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
  successStrong: palette.success[700],
  sky: "#0ea5e9",
  skySoft: "#e0f2fe",
  warning: palette.warning[600],
  warningSoft: palette.warning[50],
  danger: palette.danger[600],
  dangerSoft: palette.danger[50],
};

// Тёмная тема: фоны по шкале slate (950→800), текст инвертирован,
// статусные цвета подняты на 400-уровень для читаемости на тёмном,
// brand оставлен #2563eb — он используется как заливка с белым текстом.
const dark: ThemeColors = {
  brand: palette.brand[500],
  brandStrong: palette.brand[400],
  brandSoft: palette.brand[900],
  accent: palette.accent[500],
  accentSoft: "#431407",
  background: "#020617",
  surface: palette.surface.inverse,
  surfaceMuted: "#182234",
  surfaceSubtle: "#1e293b",
  ink: "#f1f5f9",
  inkSoft: "#cbd5e1",
  inkMuted: "#94a3b8",
  inkFaint: "#64748b",
  line: "#1f2a3d",
  lineStrong: "#334155",
  lineSoft: "#141d2c",
  success: "#34d399",
  successSoft: "#052e22",
  successStrong: "#059669",
  sky: "#38bdf8",
  skySoft: "#0c4a6e",
  warning: "#fbbf24",
  warningSoft: "#3b2506",
  danger: "#f87171",
  dangerSoft: "#3d0d0d",
};

interface ThemeValue {
  colors: ThemeColors;
  isDark: boolean;
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
}

const fallback: ThemeValue = {
  colors: light,
  isDark: false,
  mode: "system",
  setMode: () => {},
};

const ThemeContext = createContext<ThemeValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>("system");

  useEffect(() => {
    void readJson<string>(MODE_KEY, "system").then((saved) => {
      if (saved === "light" || saved === "dark") setModeState(saved);
    });
  }, []);

  const isDark =
    mode === "dark" || (mode === "system" && system === "dark");

  const value = useMemo<ThemeValue>(
    () => ({
      colors: isDark ? dark : light,
      isDark,
      mode,
      setMode: (next) => {
        setModeState(next);
        void writeJson(MODE_KEY, next);
      },
    }),
    [isDark, mode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  return useContext(ThemeContext) ?? fallback;
}

export type Theme = ReturnType<typeof useTheme>;
