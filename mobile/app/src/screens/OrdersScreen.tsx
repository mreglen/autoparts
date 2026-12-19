import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CloudOff,
  FileText,
  SlidersHorizontal,
  Trash2,
  Wrench,
} from "lucide-react-native";

import {
  fetchOrders,
  fetchWorkZones,
  orderPaymentStatus,
  PAYMENT_LABELS,
  type OrderListItem,
  type OrderListPage,
  type OrderSortBy,
  type PaymentFilter,
  type WorkZone,
} from "../api/orders";
import { ApiError } from "../api/errors";
import {
  Badge,
  Button,
  Chip,
  ConfirmDialog,
  DatePickerField,
  EmptyState,
  IconBubble,
  Screen,
  ScreenHeader,
  SearchField,
  SectionHeader,
  Sheet,
  SkeletonRows,
  StaleDataBadge,
  PressableScale,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { usePersistedState } from "../storage/usePersistedState";
import { pageFiltersKey } from "../storage/keys";
import { useTheme } from "../theme/useTheme";
import {
  formatMoney,
  formatWallClockDayMonth,
  formatWallClockTime,
  normalizeOrderStatus,
  ORDER_STATUS_LABELS,
} from "../utils/format";
import { AppText as Text } from "@sg/shared/components/ui";
import {
  clearOrderDraft,
  draftTitle,
  listOrderDrafts,
  type OrderFormDraft,
} from "../utils/orderDrafts";

const PAGE_SIZE = 50;
const NONE_ZONE = "none" as const;

const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: "pending", label: "Ожидание" },
  { value: "in_progress", label: "В работе" },
  { value: "done", label: "Выполнен" },
  { value: "completed", label: "Закрыт" },
  { value: "cancelled", label: "Отменён" },
];
const DEFAULT_STATUSES = ["pending", "in_progress", "done"];

const PAYMENT_OPTIONS: PaymentFilter[] = ["unpaid", "partial", "paid"];
interface OrdersFilters {
  statuses: string[];
  zoneIds: (number | typeof NONE_ZONE)[];
  payments: PaymentFilter[];
  sortBy: OrderSortBy;
  sortDir: "asc" | "desc";
  dateFrom: string;
  dateTo: string;
}

const DEFAULT_FILTERS: OrdersFilters = {
  statuses: DEFAULT_STATUSES,
  zoneIds: [],
  payments: [],
  sortBy: "scheduled_at",
  sortDir: "desc",
  dateFrom: "",
  dateTo: "",
};

function statusBadgeVariant(
  status: string | null | undefined,
): "success" | "warning" | "danger" | "brand" | "neutral" {
  switch (normalizeOrderStatus(status)) {
    case "done":
    case "completed":
      return "success";
    case "in_progress":
      return "brand";
    case "review":
    case "pending":
      return "warning";
    case "cancelled":
      return "danger";
    default:
      return "neutral";
  }
}

function formatDateTime(value?: string | null): string {
  if (!value) return "—";
  const d = formatWallClockDayMonth(value);
  const t = formatWallClockTime(value);
  return t ? `${d} ${t}` : d || "—";
}

function vehicleLabel(vehicle: OrderListItem["vehicle"]): string {
  if (!vehicle) return "";
  const name = [vehicle.make, vehicle.model].filter(Boolean).join(" ");
  return [name, vehicle.plate].filter(Boolean).join(" · ");
}

export function OrdersScreen() {
  const { colors } = useTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [filters, setFilters] = usePersistedState<OrdersFilters>(
    pageFiltersKey("orders"),
    DEFAULT_FILTERS,
  );
  const [items, setItems] = useState<OrderListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const offsetRef = useRef(0);
  const hasMoreRef = useRef(false);
  const loadingMoreRef = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [staleAt, setStaleAt] = useState<number | null>(null);
  const [zones, setZones] = useState<WorkZone[]>([]);
  const [drafts, setDrafts] = useState<OrderFormDraft[]>([]);
  const [draftsOpen, setDraftsOpen] = useState(false);
  const [draftToDelete, setDraftToDelete] = useState<OrderFormDraft | null>(
    null,
  );
  const [sheetOpen, setSheetOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");

  const load = useCallback(
    async (mode: "initial" | "refresh" | "more" = "initial") => {
      if (mode === "more") {
        if (loadingMoreRef.current || !hasMoreRef.current) return;
        loadingMoreRef.current = true;
        setLoadingMore(true);
      } else if (mode === "refresh") {
        setRefreshing(true);
      }
      try {
        const result = await fetchOrders({
          statuses: filters.statuses,
          workZoneIds: filters.zoneIds,
          payments: filters.payments,
          sortBy: filters.sortBy,
          sortDir: filters.sortDir,
          dateFrom: filters.dateFrom || undefined,
          dateTo: filters.dateTo || undefined,
          q: debouncedQ || undefined,
          limit: PAGE_SIZE,
          offset: mode === "more" ? offsetRef.current : 0,
        });
        const page = result.data as OrderListPage;
        const list = Array.isArray(page?.items) ? page.items : [];
        setItems((prev) => (mode === "more" ? [...prev, ...list] : list));
        setTotal(Number(page?.total) || list.length);
        const more = Boolean(page?.has_more);
        hasMoreRef.current = more;
        setHasMore(more);
        offsetRef.current =
          (mode === "more" ? offsetRef.current : 0) + list.length;
        setStaleAt(result.fromCache ? result.fetchedAt : null);
        setError("");
      } catch (e) {
        setError(
          e instanceof ApiError ? e.message : "Не удалось загрузить заказы",
        );
        if (mode !== "more") setItems([]);
      } finally {
        loadingMoreRef.current = false;
        setLoading(false);
        setLoadingMore(false);
        setRefreshing(false);
      }
    },
    [filters, debouncedQ],
  );

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(query.trim()), 350);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- первичная загрузка и смена фильтров
    void load("initial");
  }, [load]);

  useEffect(() => {
    void fetchWorkZones()
      .then((r) => setZones(r.data.work_zones ?? []))
      .catch(() => setZones([]));
  }, []);

  // Черновики обновляем при каждом возврате на экран — после формы
  // (сохранение заказа чистит свой черновик, «Сохранить черновик» добавляет).
  useFocusEffect(
    useCallback(() => {
      void listOrderDrafts().then(setDrafts);
    }, []),
  );

  const toggleIn = useCallback(
    <T,>(list: T[], value: T): T[] =>
      list.includes(value) ? list.filter((v) => v !== value) : [...list, value],
    [],
  );

  const patchFilters = useCallback(
    (patch: Partial<OrdersFilters>) =>
      setFilters((prev) => ({ ...prev, ...patch })),
    [setFilters],
  );

  const activeFilterCount =
    (filters.zoneIds.length > 0 ? 1 : 0) +
    (filters.payments.length > 0 ? 1 : 0) +
    (filters.dateFrom || filters.dateTo ? 1 : 0) +
    (filters.sortBy !== "scheduled_at" || filters.sortDir !== "desc" ? 1 : 0);

  const filtersDirty =
    filters.statuses.length !== DEFAULT_FILTERS.statuses.length ||
    filters.statuses.some((s) => !DEFAULT_FILTERS.statuses.includes(s)) ||
    filters.zoneIds.length > 0 ||
    filters.payments.length > 0 ||
    filters.dateFrom !== "" ||
    filters.dateTo !== "" ||
    filters.sortBy !== DEFAULT_FILTERS.sortBy ||
    filters.sortDir !== DEFAULT_FILTERS.sortDir;

  const openOrder = useCallback(
    (order: OrderListItem) =>
      navigation.navigate("OrderDetail", { id: order.id }),
    [navigation],
  );

  const deleteDraft = useCallback(async (draft: OrderFormDraft) => {
    await clearOrderDraft(draft.key);
    setDrafts((prev) => prev.filter((d) => d.key !== draft.key));
  }, []);

  const openDraft = useCallback(
    (draft: OrderFormDraft) => {
      if (draft.mode === "edit" && draft.orderId) {
        navigation.navigate("OrderForm", {
          orderId: draft.orderId,
          draftToken: draft.createToken || undefined,
        });
      } else {
        navigation.navigate("OrderForm", {
          draftToken: draft.createToken || undefined,
        });
      }
    },
    [navigation],
  );

  return (
    <Screen scroll={false}>
      <ScreenHeader
        title="Заказ-наряды"
        right={
          <View className="ml-3 mt-1 flex-row items-center gap-2">
            {staleAt ? <StaleDataBadge fetchedAt={staleAt} /> : null}
            <Pressable
              onPress={() => setSheetOpen(true)}
              accessibilityLabel="Фильтры"
              hitSlop={10}
              className="p-1"
            >
              <SlidersHorizontal
                size={24}
                color={activeFilterCount ? colors.brand : colors.ink}
              />
            </Pressable>
          </View>
        }
      />

      <View className="mt-4">
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Номер, клиент, авто или телефон"
        />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="mt-3 grow-0"
        contentContainerStyle={{ gap: 8, alignItems: "center" }}
      >
        {STATUS_OPTIONS.map((s) => (
          <Chip
            key={s.value}
            title={s.label}
            active={filters.statuses.includes(s.value)}
            onPress={() =>
              patchFilters({ statuses: toggleIn(filters.statuses, s.value) })
            }
          />
        ))}
        {filtersDirty ? (
          <Chip title="Сбросить" onPress={() => setFilters(DEFAULT_FILTERS)} />
        ) : null}
      </ScrollView>

      <View className="mb-3 mt-2 flex-row items-center gap-2">
        <Pressable
          onPress={() => setSheetOpen(true)}
          className="flex-row items-center gap-1.5 rounded-full px-3 py-1.5"
          style={{
            backgroundColor: activeFilterCount
              ? colors.brandSoft
              : colors.surfaceMuted,
            borderWidth: 1,
            borderColor: activeFilterCount ? colors.brand : colors.line,
          }}
        >
          <SlidersHorizontal
            size={12}
            color={activeFilterCount ? colors.brand : colors.inkMuted}
          />
          <Text
            style={{
              color: activeFilterCount ? colors.brand : colors.inkMuted,
              fontSize: 11,
              lineHeight: 14,
              fontWeight: "700",
            }}
          >
            Фильтры{activeFilterCount ? ` · ${activeFilterCount}` : ""}
          </Text>
        </Pressable>
        {(["scheduled_at", "scheduled_end_at"] as const).map((key) => {
          const label = key === "scheduled_at" ? "Начало" : "Конец";
          const active = filters.sortBy === key;
          return (
            <Pressable
              key={key}
              onPress={() =>
                patchFilters({
                  sortBy: key,
                  sortDir: active
                    ? filters.sortDir === "asc"
                      ? "desc"
                      : "asc"
                    : "asc",
                })
              }
              className="flex-row items-center gap-1 rounded-full px-3 py-1.5"
              style={{
                backgroundColor: active
                  ? colors.brandSoft
                  : colors.surfaceMuted,
                borderWidth: 1,
                borderColor: active ? colors.brand : colors.line,
              }}
            >
              <Text
                style={{
                  color: active ? colors.brand : colors.inkMuted,
                  fontSize: 11,
                  lineHeight: 14,
                  fontWeight: active ? "700" : "500",
                }}
              >
                {label}
              </Text>
              {active ? (
                filters.sortDir === "asc" ? (
                  <ArrowUp size={12} color={colors.brand} />
                ) : (
                  <ArrowDown size={12} color={colors.brand} />
                )
              ) : null}
            </Pressable>
          );
        })}
        {total > 0 ? (
          <Text
            className="ml-auto"
            style={{
              color: colors.inkMuted,
              fontSize: 11.5,
              lineHeight: 14,
            }}
          >
            {total}
          </Text>
        ) : null}
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 24, gap: 8 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void load("refresh")}
            tintColor={colors.brand}
          />
        }
      >
        {drafts.length > 0 ? (
          <View className="gap-2">
            <Pressable
              onPress={() => setDraftsOpen((v) => !v)}
              className="flex-row items-center gap-1 self-start"
            >
              <Text
                style={{
                  color: colors.ink,
                  fontSize: 16.5,
                  lineHeight: 21,
                  fontWeight: "800",
                }}
              >
                Черновики · {drafts.length}
              </Text>
              {draftsOpen ? (
                <ChevronUp size={16} color={colors.inkMuted} />
              ) : (
                <ChevronDown size={16} color={colors.inkMuted} />
              )}
            </Pressable>
            {draftsOpen
              ? drafts.map((draft) => (
                  <PressableScale
                    key={draft.key}
                    onPress={() => openDraft(draft)}
                    className="flex-row items-center px-3 py-3"
                    style={{
                      backgroundColor: colors.warningSoft,
                      borderWidth: 1,
                      borderColor: colors.line,
                      borderRadius: 17,
                      minHeight: 64,
                    }}
                  >
                    <IconBubble size={40} tone="warning">
                      <FileText size={20} color={colors.warning} />
                    </IconBubble>
                    <View className="ml-3 min-w-0 flex-1">
                      <Text
                        style={{
                          color: colors.ink,
                          fontSize: 14.5,
                          lineHeight: 18,
                          fontWeight: "700",
                        }}
                        numberOfLines={1}
                      >
                        {draftTitle(draft)}
                      </Text>
                      <Text
                        className="mt-0.5"
                        style={{
                          color: colors.inkMuted,
                          fontSize: 11.5,
                          lineHeight: 14,
                        }}
                      >
                        Не отправлен ·{" "}
                        {new Date(draft.savedAt).toLocaleDateString("ru-RU")}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => setDraftToDelete(draft)}
                      hitSlop={10}
                      accessibilityLabel="Удалить черновик"
                      className="p-1.5"
                    >
                      <Trash2 size={18} color={colors.danger} />
                    </Pressable>
                    <ChevronRight size={18} color={colors.inkMuted} />
                  </PressableScale>
                ))
              : null}
          </View>
        ) : null}

        {loading ? (
          <SkeletonRows count={6} />
        ) : error && items.length === 0 ? (
          <EmptyState
            icon={<CloudOff size={36} color={colors.inkFaint} />}
            title="Не удалось загрузить"
            subtitle={error}
            actionTitle="Повторить"
            onAction={() => void load("initial")}
          />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<Wrench size={36} color={colors.inkFaint} />}
            title="Заказ-нарядов нет"
            subtitle="Измените фильтры или создайте новый заказ-наряд"
          />
        ) : (
          <View className="gap-2">
            {items.map((order) => {
              const payment = orderPaymentStatus(order);
              const dates =
                order.scheduled_end_at &&
                order.scheduled_end_at !== order.scheduled_at
                  ? `${formatDateTime(order.scheduled_at)} — ${formatDateTime(order.scheduled_end_at)}`
                  : formatDateTime(order.scheduled_at);
              return (
                <PressableScale
                  key={order.id}
                  onPress={() => openOrder(order)}
                  className="px-3 py-2.5"
                  style={{
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.line,
                    borderRadius: 17,
                  }}
                >
                  <View className="flex-row items-center gap-2">
                    <Text
                      className="min-w-0 flex-1"
                      style={{
                        color: colors.ink,
                        fontSize: 14.5,
                        lineHeight: 18,
                        fontWeight: "800",
                      }}
                      numberOfLines={1}
                    >
                      {order.order_number
                        ? `№${order.order_number}`
                        : `#${order.id}`}
                      {order.client?.name ? ` · ${order.client.name}` : ""}
                    </Text>
                    <Badge
                      title={
                        ORDER_STATUS_LABELS[
                          normalizeOrderStatus(order.status)
                        ] ??
                        order.status ??
                        "—"
                      }
                      variant={statusBadgeVariant(order.status)}
                    />
                  </View>
                  <Text
                    className="mt-0.5"
                    style={{
                      color: colors.inkMuted,
                      fontSize: 11.5,
                      lineHeight: 14,
                    }}
                    numberOfLines={1}
                  >
                    {vehicleLabel(order.vehicle) || "—"}
                    {order.work_zone?.name ? ` · ${order.work_zone.name}` : ""}
                  </Text>
                  <View className="mt-0.5 flex-row items-center gap-2">
                    <Text
                      className="min-w-0 flex-1"
                      style={{
                        color: colors.inkMuted,
                        fontSize: 11,
                        lineHeight: 14,
                      }}
                      numberOfLines={1}
                    >
                      {dates}
                      {payment !== "paid"
                        ? ` · ${PAYMENT_LABELS[payment].toLowerCase()}`
                        : " · оплачен"}
                    </Text>
                    <Text
                      className="tabular-nums"
                      style={{
                        color: colors.accent,
                        fontSize: 13.5,
                        lineHeight: 16,
                        fontWeight: "800",
                      }}
                    >
                      {formatMoney(order.grand_total)}
                    </Text>
                  </View>
                </PressableScale>
              );
            })}
            {hasMore ? (
              <Button
                variant="secondary"
                title={loadingMore ? "Загрузка…" : "Показать ещё"}
                onPress={() => void load("more")}
                loading={loadingMore}
              />
            ) : null}
          </View>
        )}
      </ScrollView>

      <View className="pb-2 pt-2">
        <Button
          title="Новый заказ-наряд"
          onPress={() => navigation.navigate("OrderForm", {})}
        />
      </View>

      <Sheet
        visible={sheetOpen}
        title="Фильтры"
        onClose={() => setSheetOpen(false)}
      >
        <ScrollView className="max-h-96">
          <SectionHeader title="Рабочая зона" style={{ marginTop: 0 }} />
          <View className="mb-4 flex-row flex-wrap gap-2">
            {zones.map((zone) => (
              <Chip
                key={zone.id}
                title={zone.name}
                active={filters.zoneIds.includes(zone.id)}
                onPress={() =>
                  patchFilters({
                    zoneIds: toggleIn(filters.zoneIds, zone.id),
                  })
                }
              />
            ))}
            <Chip
              title="Не назначено"
              active={filters.zoneIds.includes(NONE_ZONE)}
              onPress={() =>
                patchFilters({ zoneIds: toggleIn(filters.zoneIds, NONE_ZONE) })
              }
            />
          </View>

          <SectionHeader title="Оплата" style={{ marginTop: 0 }} />
          <View className="mb-4 flex-row flex-wrap gap-2">
            {PAYMENT_OPTIONS.map((p) => (
              <Chip
                key={p}
                title={PAYMENT_LABELS[p]}
                active={filters.payments.includes(p)}
                onPress={() =>
                  patchFilters({ payments: toggleIn(filters.payments, p) })
                }
              />
            ))}
          </View>

          <SectionHeader title="Период" style={{ marginTop: 0 }} />
          <View className="mb-4 flex-row gap-3">
            <View className="flex-1">
              <DatePickerField
                label="С"
                value={filters.dateFrom}
                onChange={(v) => patchFilters({ dateFrom: v })}
                clearable
              />
            </View>
            <View className="flex-1">
              <DatePickerField
                label="По"
                value={filters.dateTo}
                onChange={(v) => patchFilters({ dateTo: v })}
                clearable
              />
            </View>
          </View>

          <Button
            variant="danger"
            title="Сбросить фильтры"
            onPress={() => setFilters(DEFAULT_FILTERS)}
          />
        </ScrollView>
      </Sheet>

      <ConfirmDialog
        visible={draftToDelete != null}
        title="Удалить черновик?"
        message={
          draftToDelete ? draftTitle(draftToDelete) : undefined
        }
        confirmLabel="Удалить"
        destructive
        onConfirm={() => {
          const draft = draftToDelete;
          setDraftToDelete(null);
          if (draft) void deleteDraft(draft);
        }}
        onCancel={() => setDraftToDelete(null)}
      />
    </Screen>
  );
}
