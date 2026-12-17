import { navigationRef } from "../navigation/navigationRef";
import type { AppRole } from "../auth/roles";

function toId(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
}

/** Тап по push-уведомлению → нужный экран.
 *  Поля data приходят из backend push_data (см. notification_service/websocket). */
export function navigateFromPush(
  data: Record<string, unknown> | undefined,
  role: AppRole,
): void {
  if (!data || !navigationRef.isReady()) return;

  const chatId = toId(data.chatId);
  if (chatId) {
    navigationRef.navigate("ChatThread", {
      chatId,
      title: typeof data.title === "string" ? data.title : undefined,
    });
    return;
  }

  const inspectionId = toId(data.inspectionId);
  if (inspectionId) {
    if (data.type === "autoservice_inspection_client" || role === "client") {
      navigationRef.navigate("Main", { screen: "ClientBookings" });
    } else {
      navigationRef.navigate("BookingDetail", { id: inspectionId });
    }
    return;
  }

  const orderId = toId(data.orderId);
  if (orderId) {
    if (role === "client") {
      navigationRef.navigate("ClientOrder", { orderId });
    } else {
      navigationRef.navigate("OrderDetail", { id: orderId });
    }
    return;
  }

  if (data.type === "autoservice_planner" && role !== "client") {
    navigationRef.navigate("Main", { screen: "Planner" });
    return;
  }

  if (mapWebUrl(typeof data.url === "string" ? data.url : "", role)) return;

  navigationRef.navigate("Notifications");
}

/** Fallback: веб-путь из push_data.url → мобильный экран.
 *  Покрывает события без явных id-полей в data. */
function mapWebUrl(url: string, role: AppRole): boolean {
  if (!url || !navigationRef.isReady()) return false;

  const chatId = toId(url.match(/[?&]chatId=(\d+)/)?.[1]);
  if (chatId) {
    navigationRef.navigate("ChatThread", { chatId });
    return true;
  }
  const booking = toId(url.match(/[?&]booking=(\d+)/)?.[1]);
  if (booking && url.includes("/autoservice/inspections")) {
    navigationRef.navigate("BookingDetail", { id: booking });
    return true;
  }
  const order = toId(url.match(/[?&]order=(\d+)/)?.[1]);
  if (order && url.includes("/autoservice/orders")) {
    navigationRef.navigate("OrderDetail", { id: order });
    return true;
  }
  if (order && url.includes("/garage/repairs")) {
    navigationRef.navigate("ClientOrder", { orderId: order });
    return true;
  }
  if (url.startsWith("/autoservice/planner")) {
    navigationRef.navigate("Main", { screen: "Planner" });
    return true;
  }
  if (url.startsWith("/settings")) {
    navigationRef.navigate("Settings");
    return true;
  }
  return false;
}
