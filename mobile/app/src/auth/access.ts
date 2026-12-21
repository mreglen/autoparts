/** Зеркало `frontend/.../utils/autoservicePermissions.js` — те же коды и логика bypass.
 *  Права режет сервер; здесь только скрытие разделов и состояний «нет доступа». */

import type { SessionUser } from "./session";

export const PERM = {
  planner: "autoservice.planner",
  plannerView: "autoservice.planner.view",
  plannerEdit: "autoservice.planner.edit",
  plannerCaldav: "autoservice.planner.caldav",
  orders: "autoservice.orders",
  warehouse: "autoservice.warehouse",
  finance: "autoservice.finance",
  reports: "autoservice.reports",
  clients: "autoservice.clients",
  inspections: "autoservice.inspections",
  inspectionsConfirm: "autoservice.inspections.confirm",
  inspectionsOwn: "autoservice.inspections.own",
  inspectionsAssignZones: "autoservice.inspections.assign_zones",
  inspectionsCalendarCreate: "autoservice.inspections.calendar_create",
  chat: "autoservice.chat",
  settings: "autoservice.settings",
  markup: "autoservice.markup",
} as const;

export const ORDERS_CODES = [PERM.orders] as const;
const DIRECTORY_CODES = [PERM.orders, PERM.planner, PERM.settings] as const;
const EXPENSE_ARTICLE_CODES = [
  PERM.finance,
  PERM.reports,
  PERM.settings,
] as const;

/** Разделы автосервиса → коды прав (как AUTOSERVICE_SECTION_PERMISSION на вебе).
 *  Отдельные «service-*» нужны потому, что справочники исполнителей/подрядчиков
 *  backend отдаёт только при полном orders/planner/settings. */
export const SECTION_CODES: Record<string, readonly string[]> = {
  planner: [PERM.planner],
  orders: ORDERS_CODES,
  "order-form": ORDERS_CODES,
  clients: [PERM.clients],
  inspections: [PERM.inspections],
  finance: [PERM.finance],
  reports: [PERM.reports],
  warehouse: [PERM.warehouse],
  settings: [PERM.settings],
  chat: [PERM.chat],
  search: [
    PERM.clients,
    PERM.orders,
    PERM.inspections,
    PERM.warehouse,
  ],
  "service-employees": DIRECTORY_CODES,
  "service-contractors": DIRECTORY_CODES,
  "expense-articles": EXPENSE_ARTICLE_CODES,
  dashboard: [
    PERM.planner,
    PERM.orders,
    PERM.warehouse,
    PERM.finance,
    PERM.reports,
    PERM.clients,
    PERM.inspections,
    PERM.settings,
  ],
};

/** Права, которые сами по себе дают рабочий раздел. Ограничивающий
 * inspections.own сюда не входит: без базового inspections он не открывает экран. */
const MODIFIER_PERMISSION_CODES: readonly string[] = [
  PERM.plannerView,
  PERM.plannerEdit,
  PERM.plannerCaldav,
  PERM.inspectionsOwn,
  PERM.inspectionsAssignZones,
  PERM.inspectionsCalendarCreate,
  PERM.markup,
];
const ACCESS_PERMISSION_CODES = Object.values(PERM).filter(
  (code) => !MODIFIER_PERMISSION_CODES.includes(code),
);

export function hasBypass(user: SessionUser | null): boolean {
  return Boolean(user?.isAdmin || user?.isDirector || user?.isSeller);
}

export function hasPermission(
  user: SessionUser | null,
  codes: readonly string[],
  code: string,
): boolean {
  if (hasBypass(user)) return true;
  if (!user?.isEmployee) return false;
  return codes.includes(code);
}

export function canAccessSection(
  user: SessionUser | null,
  codes: readonly string[],
  section: string,
): boolean {
  // Как на вебе: персональная зарплата — раздел любого сотрудника без bypass
  // (backend ответит 403, если карточка не исполнитель; зарплаты bypass-ролей в отчётах).
  if (section === "payroll") return Boolean(user?.isEmployee) && !hasBypass(user);
  const required = SECTION_CODES[section];
  if (!required) return hasAnyPermission(user, codes);
  return required.some((code) => hasPermission(user, codes, code));
}

export function hasAnyPermission(
  user: SessionUser | null,
  codes: readonly string[],
): boolean {
  if (hasBypass(user)) return true;
  if (!user?.isEmployee) return false;
  return ACCESS_PERMISSION_CODES.some((code) => codes.includes(code));
}

/** «Общая наценка» заказ-нарядов — зеркало canEditClientMarkupSettings с сайта:
 *  организация-автосервис + право autoservice.markup (или bypass-роль). */
export function canEditClientMarkup(
  user: SessionUser | null,
  codes: readonly string[],
): boolean {
  if (!user?.organizationIsAutoservice) return false;
  return hasPermission(user, codes, PERM.markup);
}
