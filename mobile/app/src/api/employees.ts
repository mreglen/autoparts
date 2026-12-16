// Карточки сотрудников организации (аналог раздела «Сотрудники» на сайте):
// аккаунты, права доступа, рабочие зоны планировщика, зарплатные условия.
// Отличается от legacy-справочника исполнителей в directory.ts — карточки
// синхронизируются с ним на backend'е автоматически.
import { apiGet, apiSend } from "./client";

export type SalaryType = "percent_work" | "fixed";

export interface EmployeeCard {
  id: number;
  organization_id: string;
  user_id: number | null;
  last_name: string;
  first_name: string;
  patronymic?: string | null;
  phone?: string | null;
  email?: string | null;
  position?: string | null;
  comment?: string | null;
  is_service_executor: boolean;
  is_active: boolean;
  account_status: string; // no_account | linked
  is_director: boolean;
  salary_type?: SalaryType | null;
  salary_amount?: number | string | null;
  work_percent?: number | string | null;
}

export interface EmployeeCardPayload {
  last_name: string;
  first_name: string;
  patronymic?: string;
  phone?: string;
  email?: string;
  position?: string;
  comment?: string;
  is_service_executor?: boolean;
  salary_type?: SalaryType;
  salary_amount?: number;
  work_percent?: number;
  is_active?: boolean;
}

export interface PermissionItem {
  id: number;
  code: string;
  name: string;
}

export interface EmployeeWorkZone {
  id: number;
  work_zone_id: number | null;
  work_zone_name: string;
  can_view: boolean;
  can_edit: boolean;
  can_caldav: boolean;
}

export interface WorkZone {
  id: number;
  name: string;
  sort_order?: number;
}

export function employeeFullName(card: EmployeeCard): string {
  return [card.last_name, card.first_name, card.patronymic]
    .filter(Boolean)
    .join(" ");
}

const cardsBase = (orgId: string) => `/organizations/${orgId}/employee-cards`;

export function fetchEmployeeCards(orgId: string, includeInactive = true) {
  return apiGet<EmployeeCard[]>(
    `${cardsBase(orgId)}${includeInactive ? "?include_inactive=true" : ""}`,
  );
}

export function createEmployeeCard(orgId: string, body: EmployeeCardPayload) {
  return apiSend<EmployeeCard>("POST", cardsBase(orgId), { body });
}

export function updateEmployeeCard(
  orgId: string,
  cardId: number,
  body: Partial<EmployeeCardPayload>,
) {
  return apiSend<EmployeeCard>("PUT", `${cardsBase(orgId)}/${cardId}`, { body });
}

/** DELETE на backend'е — архивация (is_active=false), не физическое удаление. */
export function archiveEmployeeCard(orgId: string, cardId: number) {
  return apiSend<void>("DELETE", `${cardsBase(orgId)}/${cardId}`);
}

export function createEmployeeAccount(orgId: string, cardId: number) {
  return apiSend<{
    ok: boolean;
    user_id: number;
    email_sent: boolean;
    message: string;
  }>("POST", `${cardsBase(orgId)}/${cardId}/create-account`);
}

export function setCardDirector(
  orgId: string,
  cardId: number,
  isDirector: boolean,
) {
  return apiSend<{ ok: boolean; is_director: boolean }>(
    "POST",
    `${cardsBase(orgId)}/${cardId}/set-director`,
    { body: { is_director: isDirector } },
  );
}

export function fetchAllPermissions() {
  return apiGet<PermissionItem[]>("/employees/permissions/all");
}

export function fetchCardPermissions(orgId: string, cardId: number) {
  return apiGet<number[]>(`${cardsBase(orgId)}/${cardId}/permissions`);
}

export function setCardPermissions(
  orgId: string,
  cardId: number,
  permissionIds: number[],
) {
  return apiSend<{ message: string }>(
    "PUT",
    `${cardsBase(orgId)}/${cardId}/permissions`,
    { body: { permission_ids: permissionIds } },
  );
}

// --- Рабочие зоны планировщика ---

export function fetchWorkZones() {
  return apiGet<WorkZone[]>("/autoservice/work-zones");
}

export function fetchCardWorkZones(orgId: string, cardId: number) {
  return apiGet<EmployeeWorkZone[]>(
    `${cardsBase(orgId)}/${cardId}/work-zones`,
  );
}

export function assignCardWorkZone(
  orgId: string,
  cardId: number,
  body: {
    work_zone_id: number | null;
    can_view: boolean;
    can_edit: boolean;
    can_caldav: boolean;
  },
) {
  return apiSend<EmployeeWorkZone>(
    "POST",
    `${cardsBase(orgId)}/${cardId}/work-zones`,
    { body },
  );
}

export function updateCardWorkZone(
  orgId: string,
  cardId: number,
  assignmentId: number,
  body: Partial<{ can_view: boolean; can_edit: boolean; can_caldav: boolean }>,
) {
  return apiSend<EmployeeWorkZone>(
    "PATCH",
    `${cardsBase(orgId)}/${cardId}/work-zones/${assignmentId}`,
    { body },
  );
}

export function removeCardWorkZone(
  orgId: string,
  cardId: number,
  assignmentId: number,
) {
  return apiSend<void>(
    "DELETE",
    `${cardsBase(orgId)}/${cardId}/work-zones/${assignmentId}`,
  );
}
