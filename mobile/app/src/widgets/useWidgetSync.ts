import { useEffect } from "react";
import { AppState } from "react-native";
import * as Notifications from "expo-notifications";

import { onBeforeSignOut } from "../auth/session";
import { resetWidgets, syncWidgets } from "./sync";

/** Держит снимок календаря для виджетов свежим: вход, возврат в приложение,
 *  уход в фон (после правок записей), входящий push. На выходе — чистка. */
export function useWidgetSync(userId: number | undefined): void {
  useEffect(() => {
    if (!userId) return undefined;
    void syncWidgets(true);
    const appState = AppState.addEventListener("change", (state) => {
      void syncWidgets(state !== "active");
    });
    const push = Notifications.addNotificationReceivedListener(() => {
      void syncWidgets(true);
    });
    return () => {
      appState.remove();
      push.remove();
    };
  }, [userId]);

  useEffect(() => onBeforeSignOut(resetWidgets), []);
}
