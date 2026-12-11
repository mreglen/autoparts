import { apiGet, apiSend, getAccessToken } from "@sg/shared/api/client";
import { cachedGet, invalidateEntities } from "@sg/shared/offline";
import { API_BASE_URL } from "@sg/shared/config/env";

/** Запчасти продавца: свои товары, черновики на модерацию, фото, справочники. */

export interface ProductPhoto {
  id?: number;
  url: string;
}

export interface ProductStorageCell {
  id: number;
  storage_cell_id: number;
  value?: string | null;
  storage_cell_name?: string | null;
}

export interface Product {
  id: number;
  name: string;
  brand?: string | null;
  article?: string | null;
  description?: string | null;
  price?: number | null;
  quantity?: number | null;
  reserved_qty?: number | null;
  internal_code?: string | null;
  is_on_avito?: boolean;
  is_on_drom?: boolean;
  storage_location_id?: number | null;
  storage_location_name?: string | null;
  part_type_id?: number | null;
  photos?: (ProductPhoto | string)[];
  product_storage_cells?: ProductStorageCell[];
  vehicle_ids?: number[];
  created_at?: string;
}

export interface MyProductsResponse {
  items: Product[];
  total: number;
  total_quantity: number;
  total_value: number;
  page: number;
  page_size: number;
}

export interface PendingProduct {
  id: number;
  article?: string | null;
  name?: string | null;
  brand?: string | null;
  description?: string | null;
  is_new: boolean;
  price?: number | null;
  quantity?: number | null;
  storage_location_id?: number | null;
  part_type_id?: number | null;
  photos?: string[];
  internal_code: string;
  organization_id: string;
  created_by: number;
  created_at: string;
  creator_name?: string | null;
  status?: string | null;
  rejection_reason?: string | null;
}

export interface PartType {
  id: number;
  name: string;
}

export interface StorageLocation {
  id: number;
  name?: string | null;
  address?: string | null;
}

export interface QrPartCard {
  id: number;
  name: string;
  brand?: string | null;
  article?: string | null;
  quantity?: number | null;
  reserved_qty?: number | null;
  internal_code?: string | null;
  price?: number | null;
  photos?: string[];
  storage_addresses?: string[];
}

export interface LabelData {
  brand: string;
  article: string;
  name: string;
  internal_code: string;
  price: string;
  qr_url: string;
  storage_cells: { name_short: string; value: string }[];
}

export function fetchProducts(params: {
  q?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
}) {
  const qs = new URLSearchParams();
  if (params.q) qs.set("q", params.q);
  if (params.sort) qs.set("sort", params.sort);
  qs.set("page", String(params.page ?? 1));
  qs.set("page_size", String(params.pageSize ?? 30));
  return cachedGet<MyProductsResponse>(`/products/?${qs.toString()}`);
}

export function fetchProduct(id: number) {
  return apiGet<Product>(`/products/${id}`);
}

export function updateProduct(id: number, body: Partial<Product>) {
  return apiSend<Product>("PUT", `/products/${id}`, { body });
}

export function updateProductQuantity(id: number, quantity: number) {
  return apiSend<Product>("PATCH", `/products/${id}/quantity`, {
    body: { quantity },
  });
}

export function deleteProductPhoto(productId: number, photoId: number) {
  return apiSend("DELETE", `/products/${productId}/photos/${photoId}`);
}

export function fetchQrPartCard(productId: number) {
  return apiGet<QrPartCard>(`/products/qr-card/${productId}`);
}

export function fetchPartTypes() {
  return cachedGet<PartType[]>("/part-types/");
}

export function fetchStorageLocations() {
  return cachedGet<StorageLocation[]>("/storage-locations/");
}

export function fetchMyPendingProducts() {
  return cachedGet<PendingProduct[]>("/pending-products/my");
}

export function fetchPendingProduct(id: number) {
  return apiGet<PendingProduct>(`/pending-products/${id}`);
}

export function createPendingProduct(body: {
  article: string;
  name: string;
  brand: string;
  description?: string;
  is_new: boolean;
  price: number;
  quantity: number;
  storage_location_id: number;
  part_type_id?: number | null;
  photos?: string[];
  vehicle_ids?: number[];
}) {
  return apiSend<PendingProduct>("POST", "/pending-products/", { body });
}

export function deletePendingProduct(id: number) {
  return apiSend("DELETE", `/pending-products/${id}`);
}

export function fetchLabelData(source: "product" | "pending", id: number) {
  const key = source === "pending" ? "pending_product_id" : "product_id";
  return apiGet<LabelData>(`/printers/label-data?source=${source}&${key}=${id}`);
}

export interface UploadPhotoResult {
  temp_filename: string;
  temp_path: string;
}

/** Загрузка фото во временное хранилище — как в вебе перед созданием товара. */
export async function uploadTempPhoto(uri: string): Promise<UploadPhotoResult> {
  const form = new FormData();
  const name = uri.split("/").pop() || `photo-${Date.now()}.jpg`;
  form.append("file", {
    uri,
    name,
    type: "image/jpeg",
  } as unknown as Blob);

  const token = getAccessToken();
  const response = await fetch(`${API_BASE_URL}/upload/photo`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: form,
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Ошибка загрузки фото (${response.status}): ${text}`);
  }
  return (await response.json()) as UploadPhotoResult;
}

export function invalidateProducts() {
  return invalidateEntities(["products", "pending-products"]);
}
