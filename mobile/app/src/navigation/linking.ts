import {
  getStateFromPath,
  type LinkingOptions,
} from "@react-navigation/native";

import { navigationRef } from "./navigationRef";
import type { RootStackParamList } from "./types";

type LinkingConfig = NonNullable<LinkingOptions<RootStackParamList>["config"]>;

/** Deep links вида sgautoservice://order/5.
 *  Host-сегмент для custom-схемы считается частью пути (конвенция RN Navigation).
 *  Схема объявлена в app.json → expo.scheme. */
export const LINKING_PREFIX = "sgautoservice://";

const toId = (raw: string) => {
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
};

const linkingConfig: LinkingConfig = {
  screens: {
    Main: {
      screens: {
        // staff-табы
        Today: "today",
        Bookings: "bookings",
        Orders: "orders",
        Planner: "planner",
        Chats: "chats",
        More: "more",
        // client-табы
        ClientGarage: "garage",
        ClientBookings: "my-bookings",
        ClientSearch: "shop",
        ClientCart: "cart",
        ClientMore: "client-more",
      },
    },
    OrderDetail: { path: "order/:id", parse: { id: toId } },
    OrderForm: "order-new",
    BookingDetail: { path: "booking/:id", parse: { id: toId } },
    ChatThread: { path: "chat/:chatId", parse: { chatId: toId } },
    NewClientChat: "chat-new",
    Notifications: "notifications",
    Search: "search",
    Warehouse: "warehouse",
    Finance: "finance",
    Reports: "reports",
    Clients: "clients",
    Employees: "employees",
    MyPayroll: "my-payroll",
    Contractors: "contractors",
    ExpenseArticles: "expense-articles",
    Settings: "settings",
    ClientOrder: {
      path: "client-order/:orderId",
      parse: { orderId: toId },
    },
    ClientBookingDetail: {
      path: "client-booking/:bookingId",
      parse: { bookingId: toId },
    },
    ClientPurchases: "purchases",
    ClientHistory: "repair-history",
    ClientOrgsList: "orgs",
    ClientOrgDetail: { path: "org/:orgId" },
    ClientVin: { path: "vin/:vin" },
  },
};

export const linking: LinkingOptions<RootStackParamList> = {
  prefixes: [LINKING_PREFIX],
  config: linkingConfig,
};

// Deep link, прилетевший до входа в аккаунт: стек без сессии содержит только
// Login/ChangePassword — linking-конфиг применить URL не может. Запоминаем
// и применяем после входа, когда дерево экранов появится.
let pendingDeepLink: string | null = null;

export function stashPendingDeepLink(url: string): void {
  if (url.startsWith(LINKING_PREFIX)) pendingDeepLink = url;
}

export function applyPendingDeepLink(): void {
  const url = pendingDeepLink;
  if (!url || !navigationRef.isReady()) return;
  const path = url.slice(LINKING_PREFIX.length);
  pendingDeepLink = null;
  try {
    const state = getStateFromPath(path, linkingConfig);
    if (state) navigationRef.reset(state);
  } catch {
    // Битая ссылка — просто игнорируем.
  }
}
