import { Platform } from "react-native";

import { ApiError } from "../api/errors";
import { fetchPlannerMonth } from "../api/planner";
import {
  buildSnapshot,
  dateToIso,
  emptySnapshot,
  monthKeyOf,
  shiftMonth,
  type WidgetSnapshot,
} from "./model";
import { refreshAndroidWidgets } from "./android/taskHandler";
import { writeSnapshot } from "./store";

const MIN_INTERVAL_MS = 60_000;

let inFlight: Promise<void> | null = null;
let lastRunAt = 0;

async function publish(snapshot: WidgetSnapshot): Promise<void> {
  await writeSnapshot(snapshot);
  if (Platform.OS === "android") await refreshAndroidWidgets();
}

async function run(): Promise<void> {
  const now = new Date();
  const current = monthKeyOf(dateToIso(now));
  const keys = [shiftMonth(current, -1), current, shiftMonth(current, 1)];
  try {
    const months = await Promise.all(
      keys.map((key) => fetchPlannerMonth(`${key}-01`)),
    );
    await publish(buildSnapshot(months, now.toISOString()));
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) {
      await publish(emptySnapshot("noAccess", now.toISOString()));
    }
    // Сеть/5xx/401: оставляем прошлый снимок — виджет покажет последние данные.
  }
}

/** Обновить снимок календаря для виджетов (только для сотрудников с доступом к планировщику). */
export function syncWidgets(force = false): Promise<void> {
  if (inFlight) return inFlight;
  if (!force && Date.now() - lastRunAt < MIN_INTERVAL_MS) {
    return Promise.resolve();
  }
  lastRunAt = Date.now();
  inFlight = run().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

/** Выход из аккаунта: стереть данные клиентов из виджетов. */
export async function resetWidgets(): Promise<void> {
  lastRunAt = 0;
  try {
    await publish(emptySnapshot("signedOut", new Date().toISOString()));
  } catch {
    // Виджеты недоступны (Expo Go и т.п.) — нечего чистить.
  }
}
