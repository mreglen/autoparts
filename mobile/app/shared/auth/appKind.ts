import type { SessionUser } from "./session";

/** Вид организации, под который собрано приложение. */
export type OrgKind = "autoservice" | "seller";

/** Доступ в приложение: админы — везде, остальные — по флагам своей организации. */
export function canUseApp(user: SessionUser | null, kind: OrgKind): boolean {
  if (!user) return false;
  if (user.isAdmin) return true;
  if (kind === "seller") {
    return user.organizationIsSellerBusiness || user.cabinetSellerEnabled;
  }
  return user.organizationIsAutoservice || user.cabinetAutoserviceEnabled;
}

/** Чем зарегистрирован аккаунт — для текста «вам подходит другое приложение». */
export function registeredKind(user: SessionUser | null): OrgKind | null {
  if (!user) return null;
  if (user.organizationIsSellerBusiness || user.cabinetSellerEnabled) {
    return "seller";
  }
  if (user.organizationIsAutoservice || user.cabinetAutoserviceEnabled) {
    return "autoservice";
  }
  return null;
}

export const ORG_KIND_APP_NAME: Record<OrgKind, string> = {
  autoservice: "Свой Гараж · Автосервис",
  seller: "Свой Гараж · Продавец",
};

export const ORG_KIND_LABEL: Record<OrgKind, string> = {
  autoservice: "автосервис",
  seller: "продавец",
};
