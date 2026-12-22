import { Platform } from "react-native";

/**
 * OTA-обновления JS-бандла через expo-updates (EAS Update).
 *
 * В dev-режиме (Metro) и в Expo Go механизм отключён — модуль молча
 * возвращает 'none'. Боевой цикл: production-сборка при старте сама
 * проверяет обновление (checkAutomatically: ON_LOAD в app.json), этот
 * модуль добавляет возможность скачать и применить его сразу, не дожидаясь
 * следующего холодного запуска.
 *
 * expo-updates импортируется лениво и в try/catch: пакет нативный, и любая
 * проблема с ним не должна мешать запуску приложения.
 */

export type OtaCheckResult = "downloaded" | "none" | "error";

let cachedUpdates: typeof import("expo-updates") | null | undefined;

function getUpdates(): typeof import("expo-updates") | null {
  if (cachedUpdates !== undefined) return cachedUpdates;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("expo-updates") as typeof import("expo-updates");
    cachedUpdates = mod?.isEnabled ? mod : null;
  } catch {
    cachedUpdates = null;
  }
  return cachedUpdates;
}

/** OTA активен только в production-сборках с expo-updates внутри. */
export function isOtaAvailable(): boolean {
  if (__DEV__) return false;
  return getUpdates() !== null;
}

/** Версия запущенного OTA-бандла (для диагностики/экрана «О приложении»). */
export function otaUpdateId(): string | null {
  const updates = getUpdates();
  return updates?.updateId ?? null;
}

export interface OtaBuildInfo {
  /** UUID запущенного бандла — совпадает с update id в EAS Update. */
  updateId: string | null;
  /** Дата сборки запущенного бандла (ISO): по ней видно, какой OTA сейчас висит. */
  createdAt: string | null;
  /** true — работает бандл из IPA/APK (OTA не скачан или не применён). */
  isEmbeddedLaunch: boolean;
}

/** Диагностика запущенного бандла для экрана «О приложении». */
export function otaBuildInfo(): OtaBuildInfo | null {
  const updates = getUpdates();
  if (!updates) return null;
  return {
    updateId: updates.updateId ?? null,
    createdAt: updates.createdAt?.toISOString?.() ?? null,
    isEmbeddedLaunch: updates.isEmbeddedLaunch ?? false,
  };
}

/**
 * Проверяет наличие обновления и скачивает его в фоне.
 * Возвращает 'downloaded', если бандл готов к применению через reload.
 * Никогда не бросает исключений и не блокируется надолго.
 */
export async function checkAndFetchOta(): Promise<OtaCheckResult> {
  if (!isOtaAvailable()) return "none";
  const updates = getUpdates();
  if (!updates) return "none";
  try {
    const check = await updates.checkForUpdateAsync();
    if (!check.isAvailable) return "none";
    const fetched = await updates.fetchUpdateAsync();
    return fetched.isNew || fetched.isRollBackToEmbedded ? "downloaded" : "none";
  } catch {
    return "error";
  }
}

/** Применяет скачанное обновление перезапуском приложения. */
export async function applyOtaReload(): Promise<void> {
  const updates = getUpdates();
  if (!updates) return;
  try {
    await updates.reloadAsync();
  } catch {
    // Перезапуск не удался — обновление применится при следующем запуске.
  }
}

/** Признак платформы для логов/диагностики. */
export const OTA_PLATFORM = Platform.OS;
