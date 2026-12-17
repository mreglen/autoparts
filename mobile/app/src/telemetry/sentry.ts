import Constants from "expo-constants";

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
    });
  } catch {
    // Невалидный DSN / странная окружность — приложение работает без репортинга.
  }
}
