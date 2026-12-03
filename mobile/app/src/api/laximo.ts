import { apiGet, apiSend } from "./client";

/** Публичный VIN-каталог Laximo (поиск авто по VIN и навигация по узлам/деталям). */

export interface VinVehicle {
  make?: string | null;
  model?: string | null;
  year?: number | null;
  engine?: string | null;
  transmission?: string | null;
  body?: string | null;
  color?: string | null;
  display_name?: string | null;
  catalog?: string | null;
  vehicle_id?: string | null;
  ssd?: string | null;
  filter_level?: string | null;
  attributes_raw?: Record<string, unknown>[] | null;
  vin?: string;
}

export interface VinLookupResponse {
  ok: boolean;
  reason: "ok" | "not_found" | "temporarily_unavailable";
  message?: string | null;
  candidates: VinVehicle[];
}

export interface LaximoEnvelope {
  ok: boolean;
  reason?: string;
  message?: string | null;
}

export interface LaximoFeatures extends LaximoEnvelope {
  catalog?: string | null;
  features: string[];
  has_quickgroups: boolean;
  has_fulltextsearch: boolean;
}

export interface LaximoCategory {
  category_id?: string | null;
  code?: string | null;
  name?: string | null;
  parent_category_id?: string | null;
  ssd?: string | null;
  has_children?: boolean;
  image_url?: string | null;
}

export interface LaximoCategories extends LaximoEnvelope {
  category_id?: string | null;
  categories: LaximoCategory[];
}

export interface LaximoUnit {
  unit_id?: string | null;
  code?: string | null;
  name?: string | null;
  ssd?: string | null;
  image_url?: string | null;
  filter?: string | null;
}

export interface LaximoUnits extends LaximoEnvelope {
  category_id?: string | null;
  units: LaximoUnit[];
}

export interface LaximoDetail {
  oem?: string | null;
  name?: string | null;
  code_on_image?: string | null;
  ssd?: string | null;
  detail_id?: string | null;
}

export interface LaximoUnitDetails extends LaximoEnvelope {
  unit?: LaximoUnit | null;
  details: LaximoDetail[];
}

export interface LaximoQuickGroup {
  quick_group_id?: string | null;
  name?: string | null;
  ssd?: string | null;
  link?: boolean;
  parent_id?: string | null;
  synonyms?: string | null;
  image_url?: string | null;
}

export interface LaximoQuickGroups extends LaximoEnvelope {
  has_quickgroups: boolean;
  quick_groups: LaximoQuickGroup[];
}

export interface LaximoUnitWithDetails extends LaximoUnit {
  details: LaximoDetail[];
}

export interface LaximoQuickGroupDetails extends LaximoEnvelope {
  quick_group_id?: string | null;
  unit?: LaximoUnit | null;
  units: LaximoUnitWithDetails[];
  details: LaximoDetail[];
}

export interface LaximoDetailsSearch extends LaximoEnvelope {
  query?: string | null;
  details: LaximoDetail[];
  has_fulltextsearch: boolean;
}

interface VehicleQuery {
  catalog: string;
  vehicle_id: string;
  ssd: string;
  [key: string]: string;
}

export function vinVehicleQuery(
  vehicle: Pick<VinVehicle, "catalog" | "vehicle_id" | "ssd">,
): VehicleQuery | null {
  if (!vehicle.catalog || !vehicle.vehicle_id || vehicle.ssd == null)
    return null;
  return {
    catalog: vehicle.catalog,
    vehicle_id: vehicle.vehicle_id,
    ssd: vehicle.ssd,
  };
}

export function vinVehicleTitle(
  vehicle: Pick<
    VinVehicle,
    "display_name" | "make" | "model" | "year" | "engine"
  >,
): string {
  return (
    (vehicle.display_name ||
      [vehicle.make, vehicle.model].filter(Boolean).join(" ") ||
      "Автомобиль") + (vehicle.year ? ` · ${vehicle.year}` : "")
  );
}

export function lookupVehiclesByVin(vin: string) {
  return apiSend<VinLookupResponse>("POST", "/public/laximo/vehicles/by-vin", {
    body: { vin },
    auth: false,
  });
}

function qs(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");
}

export function fetchLaximoFeatures(catalog: string) {
  return apiGet<LaximoFeatures>(
    `/public/laximo/catalog/features?${qs({ catalog })}`,
    { auth: false },
  );
}

export function fetchLaximoCategories(v: VehicleQuery, categoryId = "-1") {
  return apiGet<LaximoCategories>(
    `/public/laximo/categories?${qs({ ...v, category_id: categoryId })}`,
    { auth: false },
  );
}

export function fetchLaximoUnits(v: VehicleQuery, categoryId: string) {
  return apiGet<LaximoUnits>(
    `/public/laximo/units?${qs({ ...v, category_id: categoryId })}`,
    { auth: false },
  );
}

export function fetchLaximoUnitDetails(v: VehicleQuery, unitId: string) {
  return apiGet<LaximoUnitDetails>(
    `/public/laximo/units/${encodeURIComponent(unitId)}?${qs(v)}`,
    { auth: false },
  );
}

export function fetchLaximoQuickGroups(v: VehicleQuery) {
  return apiGet<LaximoQuickGroups>(`/public/laximo/quick-groups?${qs(v)}`, {
    auth: false,
  });
}

export function fetchLaximoQuickGroupDetails(
  v: VehicleQuery,
  quickGroupId: string,
) {
  return apiGet<LaximoQuickGroupDetails>(
    `/public/laximo/quick-groups/${encodeURIComponent(quickGroupId)}/details?${qs(v)}`,
    { auth: false },
  );
}

export function searchLaximoDetails(v: VehicleQuery, query: string) {
  return apiSend<LaximoDetailsSearch>("POST", "/public/laximo/details/search", {
    body: { ...v, query },
    auth: false,
  });
}
