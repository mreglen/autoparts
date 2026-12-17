import {
  registerWidgetTaskHandler,
  requestWidgetUpdate,
  type WidgetTaskHandlerProps,
} from "react-native-android-widget";

import { reduceViewState, resolveViewState } from "../model";
import {
  dropViewState,
  readSnapshot,
  readViewState,
  writeViewState,
} from "../store";
import { ANDROID_WIDGET_NAMES, renderAndroidWidget } from "./widgets";

async function renderFor(name: string, widgetId: number) {
  const now = new Date();
  const [snap, saved] = await Promise.all([
    readSnapshot(),
    readViewState(widgetId),
  ]);
  return renderAndroidWidget(name, snap, resolveViewState(saved, now), now);
}

async function handle({
  widgetInfo,
  widgetAction,
  clickAction,
  clickActionData,
  renderWidget,
}: WidgetTaskHandlerProps) {
  const { widgetName, widgetId } = widgetInfo;
  if (widgetAction === "WIDGET_DELETED") {
    await dropViewState(widgetId);
    return;
  }
  if (widgetAction === "WIDGET_CLICK") {
    const now = new Date();
    const current = resolveViewState(await readViewState(widgetId), now);
    await writeViewState(
      widgetId,
      reduceViewState(current, clickAction, clickActionData, now),
    );
  }
  renderWidget(await renderFor(widgetName, widgetId));
}

export function registerAndroidWidgets(): void {
  registerWidgetTaskHandler(handle);
}

/** Перерисовать все добавленные на экран виджеты (после обновления снимка). */
export async function refreshAndroidWidgets(): Promise<void> {
  await Promise.all(
    ANDROID_WIDGET_NAMES.map((widgetName) =>
      requestWidgetUpdate({
        widgetName,
        renderWidget: ({ widgetId }) => renderFor(widgetName, widgetId),
      }).catch(() => {}),
    ),
  );
}
