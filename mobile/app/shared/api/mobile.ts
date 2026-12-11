import { apiGet } from "./client";
import { APP_ID } from "../app/appIdentity";

export interface LatestApkInfo {
  version?: string | null;
  url?: string | null;
  notes?: string | null;
}

export interface MobileMeta {
  server_time: string;
  timezone: string;
  utc_offset_minutes: number;
  public_base_url: string;
  min_supported_app_version?: string | null;
  latest_apk?: LatestApkInfo | null;
}

export function fetchMobileMeta(): Promise<MobileMeta> {
  // Backend принимает ?app=seller|autoservice; slug приложения — sg-seller / sg-autoservice.
  const app = APP_ID.replace(/^sg-/, "");
  return apiGet<MobileMeta>(`/mobile/meta?app=${encodeURIComponent(app)}`);
}
