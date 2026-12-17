import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import { Platform } from "react-native";

import { apiSend } from "../api/client";
import { readJson, writeJson } from "@sg/shared/storage/kv";

const PUSH_TOKEN_KEY = "push.expo_token";
const APP_KIND = "autoservice";

// Баннер поверх приложения даже в foreground — событие не должно теряться.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

function easProjectId(): string | null {
  return (
    (Constants.expoConfig?.extra?.eas?.projectId as string | undefined) ?? null
  );
}

async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync("default", {
    name: "Основные",
    importance: AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: "#2563eb",
  });
}

/** Запросить разрешение и зарегистрировать Expo push-токен на backend.
 *  Тихий no-op в Expo Go/симуляторе/без сети — push не должен блокировать вход. */
export async function registerPushToken(): Promise<void> {
  if (!Device.isDevice) return;
  const projectId = easProjectId();
  if (!projectId) return;
  try {
    const current = await Notifications.getPermissionsAsync();
    let status = current.status;
    if (status !== Notifications.PermissionStatus.GRANTED) {
      status = (await Notifications.requestPermissionsAsync()).status;
    }
    if (status !== Notifications.PermissionStatus.GRANTED) return;

    await ensureAndroidChannel();
    const { data: token } = await Notifications.getExpoPushTokenAsync({
      projectId,
    });
    const prev = await readJson<string>(PUSH_TOKEN_KEY, "");
    if (prev === token) return;
    await apiSend("POST", "/notifications/expo-push/register", {
      body: { token, platform: Platform.OS, app_kind: APP_KIND },
    });
    await writeJson(PUSH_TOKEN_KEY, token);
  } catch {
    // Expo Go не поддерживает remote push (SDK 53+) и прочие сбои — игнорируем.
  }
}

/** Деактивировать токен на backend при выходе из аккаунта. */
export async function unregisterPushToken(): Promise<void> {
  const token = await readJson<string>(PUSH_TOKEN_KEY, "");
  if (!token) return;
  try {
    await apiSend("POST", "/notifications/expo-push/unregister", {
      body: { token },
    });
  } catch {
    // Сеть недоступна — токен деактивируется по DeviceNotRegistered при отправке.
  } finally {
    await writeJson(PUSH_TOKEN_KEY, "");
  }
}

/** Тап по push-уведомлению → переход в соответствующий экран.
 *  data payload формируется backend-диспетчером уведомлений:
 *  type=message (chatId), autoservice_order_status (orderId),
 *  autoservice_inspection (inspectionId). */
export function subscribePushTaps(
  navigate: (route: string, params?: Record<string, unknown>) => void,
): () => void {
  const handle = (data: Record<string, unknown> | undefined) => {
    if (!data) return;
    const type = data.type as string | undefined;
    const chatId = Number(data.chatId);
    const orderId = Number(data.orderId);
    const inspectionId = Number(data.inspectionId);
    if (type === "message" && Number.isFinite(chatId) && chatId > 0) {
      navigate("ChatThread", { chatId });
    } else if (type === "autoservice_order_status" && Number.isFinite(orderId) && orderId > 0) {
      navigate("OrderDetail", { id: orderId });
    } else if (type === "autoservice_inspection" && Number.isFinite(inspectionId) && inspectionId > 0) {
      navigate("BookingDetail", { id: inspectionId });
    }
  };

  // Тап при убитом приложении: response ждёт нас здесь.
  void Notifications.getLastNotificationResponseAsync().then((response) => {
    const data = response?.notification?.request?.content?.data as
      | Record<string, unknown>
      | undefined;
    if (data) handle(data);
  });

  // Тап при живом/фоновом приложении.
  const sub = Notifications.addNotificationResponseReceivedListener(
    (response) => {
      const data = response?.notification?.request?.content?.data as
        | Record<string, unknown>
        | undefined;
      handle(data);
    },
  );
  return () => sub.remove();
}
