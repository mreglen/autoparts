import { apiGet, apiSend } from "@sg/shared/api/client";
import { cachedGet, invalidateEntities } from "@sg/shared/offline";

/** Заказы продавца: б/у, новые (реэкспорт через Rossko), Avito.
 *  Типы зеркалят backend/app/schemas/sales_orders.py. */

export interface OrderStatusMeta {
  code: string;
  name: string;
  color?: string;
}

export interface UsedOrderItem {
  id: number;
  product_id?: number | null;
  name: string;
  brand?: string | null;
  partnumber?: string | null;
  quantity: number;
  price: number;
  status_code: string;
  is_paid: boolean;
  payment_method_name?: string | null;
  paid_at?: string | null;
  stock_out_id?: number | null;
  fulfilled_at?: string | null;
  storage_location_name?: string | null;
  storage_addresses: string[];
}

export interface UsedOrder {
  id: number;
  organization_id: string;
  buyer_name: string;
  buyer_phone: string;
  buyer_email: string;
  buyer_comment?: string | null;
  buyer_user_id?: number | null;
  delivery_type: string;
  delivery_address?: string | null;
  transport_company?: string | null;
  pickup_address?: string | null;
  delivery_region_name?: string | null;
  total_amount: number;
  is_paid: boolean;
  payment_method_name?: string | null;
  paid_at?: string | null;
  status_code: string;
  created_at: string;
  items: UsedOrderItem[];
}

export interface NewOrderItem {
  id: number;
  name: string;
  brand?: string | null;
  partnumber?: string | null;
  quantity: number;
  price: number;
  status_code: string;
  status_manual: boolean;
  rossko_status?: string | null;
}

export interface NewPartsOrder {
  id: number;
  organization_id: string;
  buyer_name: string;
  buyer_phone: string;
  buyer_email: string;
  buyer_user_id?: number | null;
  delivery_type: string;
  delivery_address?: string | null;
  transport_company?: string | null;
  pickup_address?: string | null;
  delivery_region_name?: string | null;
  total_amount: number;
  is_paid: boolean;
  status_code: string;
  status_manual: boolean;
  rossko_status?: string | null;
  created_at: string;
  items: NewOrderItem[];
}

export interface AvitoOrder {
  id: number;
  organization_id: string;
  avito_order_id: string;
  avito_status_code?: string | null;
  avito_data?: Record<string, unknown> | null;
  total_amount: number;
  is_paid: boolean;
  created_at: string;
  closed_processed: boolean;
  warehouse_fulfillment?: {
    status: string;
    mismatch?: boolean;
    can_retry?: boolean;
  } | null;
}

export type OrderKind = "used" | "new" | "avito";

export function fetchUsedOrders() {
  return cachedGet<UsedOrder[]>("/sales/used-parts-orders");
}

export function fetchNewPartsOrders() {
  return cachedGet<NewPartsOrder[]>("/sales/new-parts-orders");
}

export function fetchAvitoOrders() {
  return cachedGet<AvitoOrder[]>("/sales/avito-orders");
}

export function fetchOrderStatuses() {
  return cachedGet<OrderStatusMeta[]>("/orders/statuses/");
}

export function updateUsedOrderStatus(orderId: number, statusCode: string) {
  return apiSend<{ status: string }>(
    "PUT",
    `/sales/used-parts-orders/${orderId}/status`,
    { body: { status_code: statusCode } },
  );
}

export function updateUsedOrderItemStatus(
  orderId: number,
  itemId: number,
  statusCode: string,
) {
  return apiSend<{ status: string }>(
    "PUT",
    `/sales/used-parts-orders/${orderId}/items/${itemId}/status`,
    { body: { status_code: statusCode } },
  );
}

export function updateNewPartsOrderStatus(orderId: number, statusCode: string) {
  return apiSend<unknown>(
    "PUT",
    `/sales/new-parts-orders/${orderId}/status`,
    { body: { status_code: statusCode } },
  );
}

export function updateNewPartsOrderItemStatus(
  orderId: number,
  itemId: number,
  statusCode: string,
) {
  return apiSend<unknown>(
    "PUT",
    `/sales/new-parts-orders/${orderId}/items/${itemId}/status`,
    { body: { status_code: statusCode } },
  );
}

export function syncNewPartsSupplierStatus() {
  return apiSend<NewPartsOrder[]>(
    "POST",
    "/sales/new-parts-orders/sync-supplier-status",
  );
}

export function fetchAvitoTransitions(orderId: number) {
  return apiGet<{ code: string; name?: string }[]>(
    `/sales/avito-orders/${orderId}/transitions`,
  );
}

export function applyAvitoTransition(orderId: number, transition: string) {
  return apiSend<unknown>("POST", `/sales/avito-orders/${orderId}/transition`, {
    body: { transition },
  });
}

export function syncAvitoOrders() {
  return apiSend<unknown>("POST", "/sales/avito-orders/sync");
}

export function invalidateOrderCaches() {
  return invalidateEntities(["orders"]);
}
