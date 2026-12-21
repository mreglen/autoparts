import Constants from "expo-constants";
import * as Device from "expo-device";
import { Platform } from "react-native";

import { API_BASE_URL } from "../config/env";
import { appleModelName } from "./deviceModelNames";

export { appleModelName };

export const APP_VERSION: string = Constants.expoConfig?.version ?? "0.0.0";

// Номер сборки: CFBundleVersion на iOS, versionCode на Android. В dev может быть null.
export const APP_BUILD: string | null = Constants.nativeBuildVersion ?? null;

/** Slug приложения из app.json («sg-autoservice» / «sg-seller») — идентификатор
 *  приложения для backend'а и для выбора meta/лейаутов. */
export const APP_ID: string = Constants.expoConfig?.slug ?? "unknown";

export const USER_AGENT: string = `${APP_ID}-mobile`;

const PLATFORMS = new Set(["ios", "android", "web"]);

export const APP_PLATFORM: string = PLATFORMS.has(Platform.OS)
  ? Platform.OS
  : "unknown";

export const APP_HEADERS: Record<string, string> = {
  "X-App-Version": APP_VERSION,
  "X-App-Platform": APP_PLATFORM,
  "X-App-Id": APP_ID,
};

export function deviceModelName(): string {
  const modelId = (Device.modelId || "").trim();
  return appleModelName(modelId) ?? Device.modelName ?? (modelId || "unknown");
}

export function deviceInfo(): string {
  const model = deviceModelName();
  const os = `${Platform.OS} ${String(Platform.Version)}`;
  return `${model} · ${os} · app ${APP_VERSION} · ${API_BASE_URL}`;
}
