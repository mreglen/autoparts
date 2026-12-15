import { apiGet } from "./client";
import { cachedGet } from "../offline";

/** Публичный каталог организаций (`/public/organizations*`) — без авторизации. */

export interface PublicOrg {
  id: string;
  name: string;
  address?: string | null;
  phone?: string | null;
  logo_organization?: string | null;
  description?: string | null;
  has_catalog_items?: boolean;
  types?: string[];
  city?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

export function fetchPublicAutoservices() {
  return cachedGet<PublicOrg[]>("/public/organizations?kind=autoservice");
}

export function fetchPublicOrg(orgId: string): Promise<PublicOrg> {
  return apiGet<PublicOrg>(
    `/public/organizations/${encodeURIComponent(orgId)}`,
    { auth: false },
  );
}
