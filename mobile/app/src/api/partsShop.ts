import { apiGet, apiSend } from "./client";

/** Покупка новых запчастей для клиента (скрытый поставщик — только buyer-цены). */

export const SHOP_SEARCH_DEFAULTS = {
  delivery_id: "000000001",
  address_id: 176458,
} as const;

export const DEFAULT_BUYER_MARKUP_PERCENT = 30;

export interface ShopStock {
  id?: string | number;
  stock_id?: string;
  price?: number | string;
  count?: number | string;
  available_count?: number;
  deliveryStart?: string;
  deliveryEnd?: string;
  delivery_start?: string;
  delivery_end?: string;
  description?: string | null;
  is_preferred?: boolean;
}

export interface ShopPart {
  guid?: string;
  brand?: string;
  partnumber?: string;
  article?: string;
  name?: string;
  description?: string | null;
  crosses?: { Part?: ShopPart | ShopPart[] };
  stocks?: { stock?: ShopStock | ShopStock[] };
}

export interface ShopSearchResponse {
  PartsList?: { Part?: ShopPart | ShopPart[] };
}

export interface ShopCartItem {
  id: number;
  brand?: string | null;
  partnumber?: string | null;
  name?: string | null;
  delivery?: string | null;
  delivery_start?: string | null;
  delivery_end?: string | null;
  quantity: number;
  max_quantity?: number | null;
  price?: number | null;
  purchase_price?: number | null;
  supplier_unit_price?: number | null;
  stock_id?: string | null;
  warehouse_name?: string | null;
  basket_id?: number | null;
  available?: boolean;
  preferred_warehouse?: boolean;
}

export interface ShopBasket {
  id: number;
  name: string;
  is_default: boolean;
  items: ShopCartItem[];
  item_count: number;
  total_price: number;
}

export interface UsedCartItem {
  id: number;
  product_id?: number | null;
  brand?: string | null;
  partnumber?: string | null;
  name?: string | null;
  quantity: number;
  max_quantity?: number | null;
  price?: number | string;
  seller?: string | null;
}

export interface ShopCartResponse {
  id: number;
  new_parts_baskets: ShopBasket[];
  new_parts_items: ShopCartItem[];
  used_parts_items?: UsedCartItem[];
}

export interface AddShopCartItemPayload {
  brand: string;
  partnumber: string;
  name?: string;
  quantity: number;
  price: number;
  supplier_unit_price?: number;
  stock_id: string;
  max_quantity?: number;
  guid?: string;
  delivery_start?: string;
  delivery_end?: string;
  basket_id?: number;
}

export interface CheckoutConfig {
  allow_unpaid_checkout?: boolean;
  configured?: boolean;
  contact_name?: string;
  contact_phone?: string;
}

export interface SiteDeliveryOption {
  id?: number;
  region_id?: number | null;
  region_name?: string | null;
  delivery_type?: string;
  carrier?: string | null;
  pickup_point?: string | null;
  min_order_amount?: number | string | null;
  enabled?: boolean;
}

export interface ShopPaymentSession {
  session_id: string;
  status: string;
  amount: number;
  currency?: string;
  expires_at?: string | null;
  garage_order_id?: number | null;
  qr_payload?: string | null;
  card_confirmation_url?: string | null;
  sbp_payment_status?: string | null;
  card_payment_status?: string | null;
  refund_status?: string | null;
}

export interface ShopOrderPayload {
  recipient_name: string;
  recipient_phone: string;
  recipient_email?: string;
  delivery_type: "pickup";
  pickup_address?: string | null;
  delivery_region_id?: number | null;
  delivery_region_name?: string | null;
  delivery_option_id?: number | null;
  comment?: string | null;
  deliver_in_parts?: boolean;
  basket_id?: number;
}

export interface PurchaseNewOrderItem {
  id: number;
  name: string;
  brand?: string | null;
  partnumber?: string | null;
  quantity: number;
  price: number;
  status_code: string;
}

export interface PurchaseNewOrder {
  id: number;
  organization_id?: string;
  organization_name?: string | null;
  buyer_name?: string;
  delivery_type?: string;
  delivery_address?: string | null;
  transport_company?: string | null;
  pickup_address?: string | null;
  delivery_region_id?: number | null;
  delivery_region_name?: string | null;
  total_amount: number;
  is_paid: boolean;
  status_code: string;
  created_at?: string;
  pickup_code?: string | null;
  pickup_qr_payload?: string | null;
  items: PurchaseNewOrderItem[];
}

export interface PurchaseUsedOrderItem {
  id: number;
  name: string;
  brand?: string | null;
  partnumber?: string | null;
  quantity: number;
  price: number;
  status_code: string;
}

export interface PurchaseUsedOrder {
  id: number;
  organization_id?: string;
  organization_name?: string | null;
  buyer_name?: string;
  delivery_type?: string;
  delivery_address?: string | null;
  transport_company?: string | null;
  pickup_address?: string | null;
  total_amount: number;
  is_paid: boolean;
  status_code: string;
  created_at?: string;
  pickup_code?: string | null;
  pickup_qr_payload?: string | null;
  items: PurchaseUsedOrderItem[];
}

export function fetchShopSiteConfig() {
  return apiGet<{
    new_parts_markup_percent?: number;
    autoservice_markup_percent?: number;
  }>("/auth/public-site-config", { auth: false });
}

export function searchShopParts(text: string) {
  return apiSend<ShopSearchResponse>("POST", "/rossko/GetSearch", {
    body: { text, ...SHOP_SEARCH_DEFAULTS },
    auth: false,
  });
}

export function fetchShopCart() {
  return apiGet<ShopCartResponse>("/cart/");
}

export function addShopPartToCart(payload: AddShopCartItemPayload) {
  return apiSend<ShopCartItem>("POST", "/cart/new-parts", { body: payload });
}

export function updateShopCartItemQty(itemId: number, quantity: number) {
  return apiSend<ShopCartItem>("PUT", `/cart/new-parts/${itemId}/quantity`, {
    body: { quantity },
  });
}

export function removeShopCartItem(itemId: number) {
  return apiSend<void>("DELETE", `/cart/new-parts/${itemId}`);
}

export function createShopBasket(name?: string) {
  return apiSend<ShopBasket>("POST", "/cart/new-parts/baskets", {
    body: { name: name ?? null },
  });
}

export function renameShopBasket(basketId: number, name: string) {
  return apiSend<ShopBasket>("PATCH", `/cart/new-parts/baskets/${basketId}`, {
    body: { name },
  });
}

export function deleteShopBasket(basketId: number) {
  return apiSend<void>("DELETE", `/cart/new-parts/baskets/${basketId}`);
}

export function moveShopCartItems(itemIds: number[], basketId: number) {
  return apiSend<ShopCartResponse>("POST", "/cart/new-parts/move", {
    body: { item_ids: itemIds, basket_id: basketId },
  });
}

/** Найти корзину по точному имени или создать новую (как vinCartBasket на сайте). */
export async function ensureShopBasketByName(
  name: string,
): Promise<ShopBasket> {
  const cart = await fetchShopCart();
  const existing = (cart.new_parts_baskets ?? []).find((b) => b.name === name);
  if (existing) return existing;
  return createShopBasket(name);
}

export function fetchShopCheckoutConfig() {
  return apiGet<CheckoutConfig>("/orders/new-parts/config");
}

export function fetchShopSiteDelivery() {
  return apiGet<SiteDeliveryOption[]>("/public/site-delivery", { auth: false });
}

export function fetchShopAdminOrgAddress() {
  return apiGet<{ address?: string }>("/cart/admin-org-address");
}

export function createShopPaymentSession(payload: ShopOrderPayload) {
  return apiSend<ShopPaymentSession>("POST", "/payments/new-parts/sessions", {
    body: payload,
  });
}

export function fetchShopPaymentSession(sessionId: string) {
  return apiGet<ShopPaymentSession>(
    `/payments/new-parts/sessions/${sessionId}`,
  );
}

export function createShopCardPayment(sessionId: string) {
  return apiSend<{ confirmation_url?: string | null }>(
    "POST",
    `/payments/new-parts/sessions/${sessionId}/card`,
  );
}

export function createShopUnpaidOrder(payload: ShopOrderPayload) {
  return apiSend<{ ok: boolean; order_id: number; message?: string }>(
    "POST",
    "/orders/new-parts",
    { body: payload },
  );
}

export async function fetchPurchaseNewOrders(): Promise<PurchaseNewOrder[]> {
  const [rows, synced] = await Promise.all([
    apiGet<PurchaseNewOrder[]>("/sales/purchases/new-orders"),
    apiSend<PurchaseNewOrder[]>(
      "POST",
      "/sales/purchases/new-orders/sync-supplier-status",
    ).catch(() => null),
  ]);
  const data = Array.isArray(synced) ? synced : rows;
  return Array.isArray(data) ? data : [];
}

export function fetchPurchaseUsedOrders() {
  return apiGet<PurchaseUsedOrder[]>("/sales/purchases/used-orders");
}

// ---------- Б/у запчасти (маркетплейс, с фото — как на сайте) ----------

export interface UsedPartPhoto {
  id?: number;
  photo_url?: string | null;
  thumb_url?: string | null;
  list_photo_url?: string | null;
  full_url?: string | null;
}

export interface UsedPartListItem {
  id: number;
  brand?: string;
  article?: string;
  name?: string;
  price?: number | string;
  quantity?: number;
  is_new?: boolean;
  organization_id?: string;
  list_photo_url?: string | null;
  photos?: UsedPartPhoto[];
  organization?: { id?: string; name?: string | null; phone?: string | null } | null;
  storage_location?: { id?: number; address?: string | null } | null;
  created_at?: string | null;
}

export interface UsedPartsSearchResponse {
  available_parts?: UsedPartListItem[];
  analog_parts?: UsedPartListItem[];
}

export interface UsedPartDetail extends UsedPartListItem {
  internal_code?: string | null;
  description?: string | null;
  part_type?: { id?: number; name?: string | null } | null;
  videos?: { id?: number; video_url?: string | null }[];
}

export interface UsedPartsCatalogResponse {
  items: UsedPartListItem[];
  total: number;
  page: number;
  page_size: number;
}

/** Каталог б/у запчастей в наличии без поискового запроса (как на сайте). */
export function fetchUsedPartsCatalog(page = 1, pageSize = 40) {
  const qs = new URLSearchParams({
    is_new: "false",
    page: String(page),
    page_size: String(pageSize),
    sort: "created_at_desc",
  });
  return apiGet<UsedPartsCatalogResponse>(`/catalog/products?${qs.toString()}`);
}

/** Поиск б/у запчастей: доступные в наличии + аналоги. Публичный endpoint. */
export function searchUsedParts(q: string) {
  const qs = new URLSearchParams({ q: q.trim(), only_in_stock: "true" });
  return apiGet<UsedPartsSearchResponse>(
    `/search-products/search-used-parts?${qs.toString()}`,
  );
}

/** Публичная карточка б/у товара со всеми фото. */
export function fetchPublicUsedPart(id: number) {
  return apiGet<UsedPartDetail>(`/products/public/${id}`);
}
// ---------- Корзина и заказ б/у ----------

export async function addUsedCartItem(
  productId: number,
  quantity = 1,
): Promise<UsedCartItem> {
  return apiSend<UsedCartItem>("POST", "/cart/used-parts", {
    body: { product_id: productId, quantity },
  });
}

export async function updateUsedCartItemQuantity(
  itemId: number,
  quantity: number,
): Promise<UsedCartItem> {
  return apiSend<UsedCartItem>("PUT", `/cart/used-parts/${itemId}/quantity`, {
    body: { quantity },
  });
}

export async function removeUsedCartItem(itemId: number): Promise<void> {
  await apiSend("DELETE", `/cart/used-parts/${itemId}`);
}

export interface UsedCheckoutPayload {
  recipient_name: string;
  recipient_phone: string;
  recipient_email?: string;
  delivery_type: string;
  delivery_address?: string;
  transport_company?: string;
  pickup_address?: string;
  delivery_region_id?: number;
  delivery_region_name?: string;
  total_amount: number;
  buyer_comment?: string;
  used_cart_item_ids: number[];
  items: {
    product_id?: number;
    name: string;
    brand?: string | null;
    partnumber?: string | null;
    quantity: number;
    price: number;
  }[];
}

export interface UsedCheckoutResult {
  used_orders?: { id: number; organization_id?: string; total_amount?: number }[];
  message?: string;
}

/** Оформление заказа б/у — тот же путь, что на сайте (POST /orders/). */
export async function checkoutUsedOrder(
  payload: UsedCheckoutPayload,
): Promise<UsedCheckoutResult> {
  return apiSend<UsedCheckoutResult>("POST", "/orders/", { body: payload });
}
