import Constants from "expo-constants";

import { appleModelName, deviceModelName } from "../app/appIdentity";

// Ленивая загрузка: без нативного модуля (Expo Go/jest) или без DSN — тихий no-op.
// Квота free-тарифа Sentry: при исчерпании сервер отвечает 429 и SDK молча
// дропает события — приложение не ломается. tracesSampleRate: 0 не тратит
// transaction-квоту вообще.
type SentryModule = typeof import("@sentry/react-native");

let module_: SentryModule | null | undefined;

function loadModule(): SentryModule | null {
  if (module_ !== undefined) return module_;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    module_ = require("@sentry/react-native") as SentryModule;
  } catch {
    module_ = null;
  }
  return module_;
}

export function initSentry(): void {
  const dsn =
    (Constants.expoConfig?.extra?.sentryDsn as string | undefined) ?? "";
  if (!dsn) return;
  const sentry = loadModule();
  if (!sentry) return;
  try {
    sentry.init({
      dsn,
      enabled: true,
      environment: __DEV__ ? "development" : "production",
      release: Constants.expoConfig?.version,
      tracesSampleRate: 0,
      enableNativeCrashHandling: true,
      beforeSend: (event) => {
        // sentry-cocoa отдаёт contexts.device.model сырым machine-id («iPhone18,3»),
        // который читается как модель на поколение выше — подменяем на имя.
        const device = event.contexts?.device;
        const resolved = device?.model ? appleModelName(device.model) : undefined;
        if (device && resolved) device.model = resolved;
        return event;
      },
    });
    // Тег доезжает и в нативные краш-репорты (scope синкается в sentry-cocoa).
    sentry.setTag("device_model", deviceModelName());
  } catch {
    // Невалидный DSN / странная окружность — приложение работает без репортинга.
  }
}
