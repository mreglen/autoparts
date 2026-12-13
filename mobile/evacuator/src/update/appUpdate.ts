import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import * as SecureStore from 'expo-secure-store';

import { apiBaseUrl } from '../api/client';

export const APP_VERSION: string = Constants.expoConfig?.version || '1.0.0';

export type UpdateKind = 'optional' | 'force';

export interface UpdateInfo {
  kind: UpdateKind;
  version: string;
  url: string;
  notes?: string | null;
}

interface LatestApkInfo {
  version?: string | null;
  url?: string | null;
  notes?: string | null;
}

interface MobileMeta {
  public_base_url?: string;
  min_supported_app_version?: string | null;
  latest_apk?: LatestApkInfo | null;
}

const DISMISSED_KEY = 'evak:apk-dismissed-version';

const parseVersion = (version: string): number[] =>
  version.split(/[.-]/).map((part) => {
    const n = parseInt(part, 10);
    return Number.isFinite(n) ? n : 0;
  });

export const compareVersions = (a: string, b: string): number => {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
};

const resolveApkUrl = (meta: MobileMeta, url: string): string => {
  if (/^https?:\/\//i.test(url)) return url;
  const base = (meta.public_base_url || '').replace(/\/+$/, '');
  return base ? `${base}${url.startsWith('/') ? url : `/${url}`}` : url;
};

export async function checkForUpdate(options: { ignoreDismissed?: boolean } = {}): Promise<UpdateInfo | null> {
  let meta: MobileMeta;
  try {
    const resp = await fetch(`${apiBaseUrl()}/mobile/meta?app=evacuator`);
    if (!resp.ok) return null;
    meta = (await resp.json()) as MobileMeta;
  } catch {
    return null;
  }

  const apk = meta.latest_apk;
  const minVersion = (meta.min_supported_app_version || '').trim();
  if (minVersion && compareVersions(APP_VERSION, minVersion) < 0) {
    if (!apk?.url) return null;
    return { kind: 'force', version: apk.version || minVersion, url: resolveApkUrl(meta, apk.url), notes: apk.notes };
  }

  if (!apk?.version || !apk.url) return null;
  if (compareVersions(APP_VERSION, apk.version) >= 0) return null;
  if (!options.ignoreDismissed) {
    try {
      const dismissed = await SecureStore.getItemAsync(DISMISSED_KEY);
      if (dismissed === apk.version) return null;
    } catch {
      // ignore
    }
  }
  return { kind: 'optional', version: apk.version, url: resolveApkUrl(meta, apk.url), notes: apk.notes };
}

export async function dismissUpdate(version: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(DISMISSED_KEY, version);
  } catch {
    // ignore
  }
}

const APK_MAGIC_BASE64 = 'UEsDBA=='; // "PK\x03\x04"
const MIN_APK_BYTES = 1024 * 1024;

async function validateApkFile(uri: string, httpStatus?: number): Promise<void> {
  if (httpStatus !== undefined && httpStatus !== 200) {
    throw new Error(`download failed: HTTP ${httpStatus}`);
  }
  const info = await FileSystem.getInfoAsync(uri);
  const size = info.exists ? info.size : 0;
  if (size < MIN_APK_BYTES) {
    throw new Error('Сервер вернул не APK-файл (файл слишком маленький)');
  }
  const head = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
    position: 0,
    length: 4,
  });
  if (head !== APK_MAGIC_BASE64) {
    throw new Error('Скачанный файл не является APK');
  }
}

export async function downloadApk(url: string, version: string, onProgress?: (p: number) => void): Promise<string> {
  const target = `${FileSystem.cacheDirectory ?? ''}evak-${version}.apk`;
  await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => {});
  const download = FileSystem.createDownloadResumable(url, target, {}, (progress) => {
    const total = progress.totalBytesExpectedToWrite;
    if (total > 0 && onProgress) onProgress(progress.totalBytesWritten / total);
  });
  try {
    const result = await download.downloadAsync();
    if (!result?.uri) throw new Error('download failed');
    await validateApkFile(result.uri, result.status);
    return result.uri;
  } catch (e) {
    await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => {});
    throw e;
  }
}

const INTENT_FLAG_GRANT_READ_URI_PERMISSION = 0x00000001;
const INTENT_FLAG_ACTIVITY_NEW_TASK = 0x10000000;

export async function installApk(uri: string): Promise<void> {
  const contentUri = await FileSystem.getContentUriAsync(uri);
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: contentUri,
    type: 'application/vnd.android.package-archive',
    flags: INTENT_FLAG_GRANT_READ_URI_PERMISSION | INTENT_FLAG_ACTIVITY_NEW_TASK,
  });
}
