import { navigationRef } from "../navigation/navigationRef";
import type { AppRole } from "../auth/roles";

/** Контекст навигации по пушу: текущая роль + возможность её переключить.
 *  Тип пуша определяет целевой режим (staff/client), поэтому при несовпадении
 *  режима переключаем его автоматически — тап по уведомлению и есть интент. */
export interface PushNavContext {
  role: AppRole;
  canUseStaff: boolean;
  canUseClient: boolean;
  setActiveRole: (role: AppRole) => void;
}

function toId(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
}

/** Тап по push-уведомлению → нужный экран.
 *  Поля data приходят из backend push_data (см. notification_service/websocket). */
export function navigateFromPush(
  data: Record<string, unknown> | undefined,
  ctx: PushNavContext,
): void {
  if (!data || !navigationRef.isReady()) return;

  // Режим переключаем по типу пуша, а не по текущей роли: права в JWT общие,
  // staff-экраны технически доступны и в клиентском режиме, но табы/контекст
  // должны соответствовать экрану — иначе «записи» выглядят чужими.
  const ensureRole = (target: AppRole) => {
    const can = target === "staff" ? ctx.canUseStaff : ctx.canUseClient;
    if (ctx.role !== target && can) ctx.setActiveRole(target);
  };
  const go = (fn: () => void) => {
    // После setActiveRole дерево табов меняется — вложенную навигацию
    // (Main {screen}) даём на следующий тик, когда нужный навигатор смонтирован.
    setTimeout(fn, 0);
  };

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
    if (data.type === "autoservice_inspection_client") {
      ensureRole("client");
      navigationRef.navigate("ClientBookingDetail", {
        bookingId: inspectionId,
      });
    } else {
      ensureRole("staff");
      navigationRef.navigate("BookingDetail", { id: inspectionId });
    }
    return;
  }

  const orderId = toId(data.orderId);
  if (orderId) {
    // autoservice_order_status уходит и staff, и клиенту — различаем по url.
    const url = typeof data.url === "string" ? data.url : "";
    if (url.startsWith("/garage/")) {
      ensureRole("client");
      navigationRef.navigate("ClientOrder", { orderId });
    } else {
      ensureRole("staff");
      navigationRef.navigate("OrderDetail", { id: orderId });
    }
    return;
  }

  if (data.type === "autoservice_planner") {
    if (ctx.canUseStaff || ctx.role === "staff") {
      ensureRole("staff");
      go(() => navigationRef.navigate("Main", { screen: "Planner" }));
    } else {
      navigationRef.navigate("Notifications");
    }
    return;
  }

  if (mapWebUrl(typeof data.url === "string" ? data.url : "", ensureRole, go))
    return;

  navigationRef.navigate("Notifications");
}

/** Fallback: веб-путь из push_data.url → мобильный экран.
 *  Покрывает события без явных id-полей в data. */
function mapWebUrl(
  url: string,
  ensureRole: (target: AppRole) => void,
  go: (fn: () => void) => void,
): boolean {
  if (!url || !navigationRef.isReady()) return false;

  const chatId = toId(url.match(/[?&]chatId=(\d+)/)?.[1]);
  if (chatId) {
    navigationRef.navigate("ChatThread", { chatId });
    return true;
  }
  const booking = toId(url.match(/[?&]booking=(\d+)/)?.[1]);
  if (booking && url.includes("/autoservice/inspections")) {
    ensureRole("staff");
    navigationRef.navigate("BookingDetail", { id: booking });
    return true;
  }
  const order = toId(url.match(/[?&]order=(\d+)/)?.[1]);
  if (order && url.includes("/autoservice/orders")) {
    ensureRole("staff");
    navigationRef.navigate("OrderDetail", { id: order });
    return true;
  }
  if (order && url.includes("/garage/repairs")) {
    ensureRole("client");
    navigationRef.navigate("ClientOrder", { orderId: order });
    return true;
  }
  if (url.startsWith("/autoservice/planner")) {
    ensureRole("staff");
    go(() => navigationRef.navigate("Main", { screen: "Planner" }));
    return true;
  }
  if (url.startsWith("/settings")) {
    ensureRole("staff");
    navigationRef.navigate("Settings");
    return true;
  }
  return false;
}
