import { apiGet, apiSend } from "@sg/shared/api/client";
import { cachedGet, invalidateEntities } from "@sg/shared/offline";

/** Склад продавца: ячейки, приходы/расходы (по одной позиции на запись),
 *  инвентаризация, резолв QR-этикеток. */

export interface StorageCell {
  id: number;
  name: string;
  storage_location_id: number;
}

export interface LocationWithCells {
  id: number;
  name?: string | null;
  address?: string | null;
  cells: StorageCell[];
}

export interface StockProductBrief {
  name?: string | null;
  brand?: string | null;
  article?: string | null;
}

export interface StockLocationBrief {
  address?: string | null;
}

export interface StockIn {
  id: number;
  product_id: number;
  quantity: number;
  sale_price: number;
  storage_location_id: number;
  created_at: string;
  creator_name?: string | null;
  product?: StockProductBrief | null;
  storage_location?: StockLocationBrief | null;
}

export interface StockOut {
  id: number;
  product_id: number;
  quantity: number;
  sale_price: number;
  reason?: string | null;
  sale_channel?: string | null;
  source_kind?: string | null;
  storage_location_id: number;
  movement_date?: string | null;
  created_at?: string | null;
  product?: StockProductBrief | null;
  storage_location?: StockLocationBrief | null;
}

export interface InventorySessionListItem {
  id: number;
  storage_location_id: number;
  storage_location_address?: string | null;
  status: string;
  scope_type: string;
  title?: string | null;
  created_at?: string | null;
  completed_at?: string | null;
  lines_total: number;
  lines_counted: number;
}

export interface InventoryCountLine {
  id: number;
  product_id: number;
  expected_qty: number;
  counted_qty?: number | null;
  line_status: string;
  product_name?: string | null;
  product_article?: string | null;
  product_brand?: string | null;
}

export interface InventorySession {
  id: number;
  storage_location_id: number;
  storage_location_address?: string | null;
  status: string;
  title?: string | null;
  created_at?: string | null;
  count_lines: InventoryCountLine[];
  lines_total: number;
  lines_counted: number;
}

export interface LabelResolve {
  kind?: string;
  product_id?: number | null;
  pending_product_id?: number | null;
  internal_code?: string | null;
}

export function fetchLocationsWithCells() {
  return cachedGet<LocationWithCells[]>("/storage-cells/locations-with-cells/");
}

export function fetchStockIns() {
  return cachedGet<StockIn[]>("/stock-ins/");
}

export function createStockIn(body: {
  product_id: number;
  storage_location_id: number;
  quantity: number;
  sale_price: number;
}) {
  return apiSend<StockIn>("POST", "/stock-ins/", { body });
}

export function fetchStockOuts() {
  return cachedGet<StockOut[]>("/stock-outs/");
}

export function createStockOut(body: {
  organization_id: string;
  user_id: number;
  product_id: number;
  storage_location_id: number;
  quantity: number;
  sale_price: number;
  movement_date: string;
  reason?: string | null;
}) {
  return apiSend<StockOut>("POST", "/stock-outs/", { body });
}

export function fetchInventorySessions() {
  return cachedGet<InventorySessionListItem[]>("/inventory/sessions");
}

export function fetchInventorySession(id: number) {
  return apiGet<InventorySession>(`/inventory/sessions/${id}`);
}

export function createInventorySession(body: {
  storage_location_id: number;
  scope_type?: "location_all" | "cells" | "products";
}) {
  return apiSend<InventorySession>("POST", "/inventory/sessions", { body });
}

export function updateInventoryLinesBulk(
  sessionId: number,
  lines: { line_id: number; counted_qty?: number | null }[],
) {
  return apiSend<InventorySession>(
    "POST",
    `/inventory/sessions/${sessionId}/lines/bulk`,
    { body: { lines } },
  );
}

export function completeInventorySession(sessionId: number) {
  return apiSend<unknown>("POST", `/inventory/sessions/${sessionId}/complete`, {
    body: { apply_adjustments: true },
  });
}

/** Резолв QR со стикера: внутренний код → товар/черновик. */
export function resolveLabel(internalCode: string) {
  return apiGet<LabelResolve>(
    `/products/label-resolve/${encodeURIComponent(internalCode)}`,
  );
}

export function invalidateWarehouse() {
  return invalidateEntities([
    "stock-ins",
    "stock-outs",
    "storage-cells",
    "inventory",
  ]);
}
