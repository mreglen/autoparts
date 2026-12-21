import { Platform } from "react-native";
import type { ExtensionStorage as ExtensionStorageType } from "@bacons/apple-targets";

import { dropKey, readJson, writeJson } from "@sg/shared/storage/kv";
import {
  emptySnapshot,
  IOS_APP_GROUP,
  SNAPSHOT_VERSION,
  WIDGET_SNAPSHOT_KEY,
  WIDGET_STATE_KEY,
  type WidgetSnapshot,
  type WidgetViewState,
} from "./model";

type IosExt = typeof ExtensionStorageType;
let iosExt: { cls: IosExt; storage: ExtensionStorageType } | null = null;

function ios() {
  if (!iosExt) {
    // Нативный модуль нужен только на iOS — на Android (headless JS виджетов) не трогаем.
    const cls = (require("@bacons/apple-targets") as { ExtensionStorage: IosExt })
      .ExtensionStorage;
    iosExt = { cls, storage: new cls(IOS_APP_GROUP) };
  }
  return iosExt;
}

export async function readSnapshot(): Promise<WidgetSnapshot> {
  const snap = await readJson<WidgetSnapshot | null>(WIDGET_SNAPSHOT_KEY, null);
  if (!snap || snap.v !== SNAPSHOT_VERSION) {
    return emptySnapshot("signedOut", new Date().toISOString());
  }
  return snap;
}

/** Сохранить снимок для виджетов: AsyncStorage (Android, headless JS)
 *  и App Group UserDefaults (iOS WidgetKit). Токены в снимок не попадают. */
export async function writeSnapshot(snapshot: WidgetSnapshot): Promise<void> {
  await writeJson(WIDGET_SNAPSHOT_KEY, snapshot);
  if (Platform.OS === "ios") {
    const { cls, storage } = ios();
    storage.set(WIDGET_SNAPSHOT_KEY, JSON.stringify(snapshot));
    cls.reloadWidget();
  }
}

export async function clearSnapshot(): Promise<void> {
  await dropKey(WIDGET_SNAPSHOT_KEY);
  if (Platform.OS === "ios") {
    const { cls, storage } = ios();
    storage.remove(WIDGET_SNAPSHOT_KEY);
    storage.remove(WIDGET_STATE_KEY);
    cls.reloadWidget();
  }
}

const viewKey = (widgetId: number) => `${WIDGET_STATE_KEY}:${widgetId}`;

export function readViewState(
  widgetId: number,
): Promise<WidgetViewState | null> {
  return readJson<WidgetViewState | null>(viewKey(widgetId), null);
}

export function writeViewState(
  widgetId: number,
  state: WidgetViewState,
): Promise<void> {
  return writeJson(viewKey(widgetId), state);
}

export function dropViewState(widgetId: number): Promise<void> {
  return dropKey(viewKey(widgetId));
}
