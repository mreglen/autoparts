/** Таблица актуальности кэша приложения продавца.
 *  Регистрируется в shared-движке из App.tsx до bootstrapOfflineCache. */

import type { CachePolicy } from "@sg/shared/offline";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

export const APP_CACHE_POLICIES: CachePolicy[] = [
  // --- Заказы ---
  {
    entity: "orders",
    pathPrefix: "/sales/used-parts-orders",
    ttlMs: 5 * MIN,
    offlineReadable: true,
    hot: true,
  },
  {
    entity: "orders",
    pathPrefix: "/sales/new-parts-orders",
    ttlMs: 5 * MIN,
    offlineReadable: true,
    hot: true,
  },
  {
    entity: "orders",
    pathPrefix: "/sales/avito-orders",
    ttlMs: 10 * MIN,
    offlineReadable: true,
  },
  // --- Запчасти ---
  {
    entity: "products",
    pathPrefix: "/products",
    ttlMs: 10 * MIN,
    offlineReadable: true,
    hot: true,
  },
  {
    entity: "pending-products",
    pathPrefix: "/pending-products",
    ttlMs: 10 * MIN,
    offlineReadable: true,
  },
  // --- Склад ---
  {
    entity: "stock-ins",
    pathPrefix: "/stock-ins",
    ttlMs: 15 * MIN,
    offlineReadable: true,
  },
  {
    entity: "stock-outs",
    pathPrefix: "/stock-outs",
    ttlMs: 15 * MIN,
    offlineReadable: true,
  },
  {
    entity: "storage-cells",
    pathPrefix: "/storage-cells",
    ttlMs: DAY,
    offlineReadable: true,
  },
  {
    entity: "inventory",
    pathPrefix: "/inventory",
    ttlMs: 15 * MIN,
    offlineReadable: true,
  },
  // --- Чаты и уведомления ---
  {
    entity: "chats",
    pathPrefix: "/chats",
    ttlMs: 5 * MIN,
    offlineReadable: true,
    hot: true,
  },
  {
    entity: "notifications",
    pathPrefix: "/notifications",
    ttlMs: 5 * MIN,
    offlineReadable: true,
    hot: true,
  },
  // --- Организация/настройки ---
  {
    entity: "organization",
    pathPrefix: "/organizations",
    ttlMs: DAY,
    offlineReadable: true,
  },
  // --- Справочники ---
  {
    entity: "part-types",
    pathPrefix: "/part-types",
    ttlMs: DAY,
    offlineReadable: true,
  },
  {
    entity: "storage-locations",
    pathPrefix: "/storage-locations",
    ttlMs: DAY,
    offlineReadable: true,
  },
];
