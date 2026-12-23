import { useCallback, useEffect, useRef, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import {
  createExpense,
  createReceipt,
  createReturn,
  fetchItemMovements,
  fetchItemReservations,
  fetchPurchaseLots,
  fetchReturns,
  fetchWarehouseItems,
  RETURN_REASON_LABELS,
  RETURN_STATUS_LABELS,
  UNIT_LABELS,
  type ItemMovements,
  type ItemReservation,
  type PurchaseLot,
  type WarehouseItem,
  type WarehouseReturn,
} from "../api/warehouse";
import { describeError } from "../api/errors";
import {
  Button,
  Chip,
  EmptyState,
  Screen,
  SearchField,
  Sheet,
  SkeletonRows,
  StaleDataBadge,
  TextField,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { runAfterModalClose } from "../navigation/afterModalClose";
import { useTheme } from "../theme/useTheme";
import { radius } from "../theme/tokens";
import { formatDayMonth, formatMoney } from "../utils/format";
import { AppText as Text } from "@sg/shared/components/ui";

const PAGE = 50;

function unitLabel(unit?: string): string {
  return UNIT_LABELS[unit ?? "pcs"] ?? unit ?? "шт";
}

function qtyText(qty: number, unit?: string): string {
  return `${qty} ${unitLabel(unit)}`;
}

export function WarehouseScreen() {
  const { colors } = useTheme();
  const { show } = useToast();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const [tab, setTab] = useState<"stock" | "returns">("stock");
  const [query, setQuery] = useState("");
  const [availableOnly, setAvailableOnly] = useState(false);
  const [items, setItems] = useState<WarehouseItem[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [stale, setStale] = useState<{ fetchedAt: number } | null>(null);
  const offsetRef = useRef(0);

  const [detail, setDetail] = useState<WarehouseItem | null>(null);
  const [movements, setMovements] = useState<ItemMovements | null>(null);
  const [reservations, setReservations] = useState<ItemReservation[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);

  const [receiptSheet, setReceiptSheet] = useState(false);
  const [receiptForm, setReceiptForm] = useState({
    brand: "",
    article: "",
    name: "",
    qty: "1",
    unit: "pcs" as "pcs" | "l" | "kg",
    price: "",
  });
  const [saving, setSaving] = useState(false);

  const [expenseSheet, setExpenseSheet] = useState(false);
  const [expenseForm, setExpenseForm] = useState({ qty: "1", reason: "" });

  const [lots, setLots] = useState<PurchaseLot[]>([]);
  const [returns, setReturns] = useState<WarehouseReturn[]>([]);
  const [returnSheet, setReturnSheet] = useState<PurchaseLot | null>(null);
  const [returnForm, setReturnForm] = useState({
    qty: "1",
    reason: "defect",
    comment: "",
  });

  const loadItems = useCallback(
    async (reset: boolean) => {
      if (reset) {
        setLoading(true);
        offsetRef.current = 0;
      } else {
        setLoadingMore(true);
      }
      try {
        const result = await fetchWarehouseItems({
          q: query.trim() || undefined,
          availableOnly,
          limit: PAGE,
          offset: reset ? 0 : offsetRef.current,
        });
        setItems((prev) =>
          reset ? result.data.items : [...prev, ...result.data.items],
        );
        setTotal(result.data.total);
        setHasMore(result.data.has_more);
        offsetRef.current = reset
          ? result.data.items.length
          : offsetRef.current + result.data.items.length;
        setStale(result.stale ? { fetchedAt: result.fetchedAt } : null);
      } catch (e) {
        show(describeError(e), "error");
      } finally {
        setLoading(false);
        setLoadingMore(false);
        setRefreshing(false);
      }
    },
    [query, availableOnly, show],
  );

  useEffect(() => {
    const t = setTimeout(() => void loadItems(true), 350);
    return () => clearTimeout(t);
  }, [loadItems]);

  const loadReturnsData = useCallback(async () => {
    try {
      const [r, l] = await Promise.all([
        fetchReturns().catch(() => null),
        fetchPurchaseLots().catch(() => null),
      ]);
      setReturns(r?.data ?? []);
      setLots(l?.data ?? []);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (tab !== "returns") return;
    const t = setTimeout(() => void loadReturnsData(), 0);
    return () => clearTimeout(t);
  }, [tab, loadReturnsData]);

  const openItem = async (item: WarehouseItem) => {
    setDetail(item);
    setMovements(null);
    setReservations([]);
    setDetailLoading(true);
    try {
      const [m, r] = await Promise.all([
        fetchItemMovements(item.id).catch(() => null),
        fetchItemReservations(item.id).catch(() => null),
      ]);
      setMovements(m?.data ?? null);
      setReservations(r?.data ?? []);
    } finally {
      setDetailLoading(false);
    }
  };

  const submitReceipt = async () => {
    const name = receiptForm.name.trim();
    if (!name) {
      show("Укажите название детали", "error");
      return;
    }
    setSaving(true);
    try {
      await createReceipt({
        brand: receiptForm.brand.trim() || undefined,
        article: receiptForm.article.trim() || undefined,
        name,
        quantity: Math.max(1, Math.round(Number(receiptForm.qty) || 1)),
        unit: receiptForm.unit,
        unit_price: Math.max(0, Number(receiptForm.price) || 0),
      });
      show("Поступление создано", "success");
      setReceiptSheet(false);
      setReceiptForm({
        brand: "",
        article: "",
        name: "",
        qty: "1",
        unit: "pcs",
        price: "",
      });
      void loadItems(true);
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setSaving(false);
    }
  };

  const submitExpense = async () => {
    if (!detail) return;
    const qty = Math.max(1, Math.round(Number(expenseForm.qty) || 1));
    setSaving(true);
    try {
      await createExpense({
        item_id: detail.id,
        quantity: qty,
        reason: expenseForm.reason.trim() || undefined,
      });
      show("Расход списан", "success");
      setExpenseSheet(false);
      setExpenseForm({ qty: "1", reason: "" });
      setDetail(null);
      void loadItems(true);
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setSaving(false);
    }
  };

  const submitReturn = async () => {
    if (!returnSheet) return;
    setSaving(true);
    try {
      await createReturn({
        receipt_id: returnSheet.receipt_id,
        quantity: Math.max(
          1,
          Math.min(
            Math.round(Number(returnForm.qty) || 1),
            returnSheet.max_returnable_qty,
          ),
        ),
        reason: returnForm.reason,
        comment: returnForm.comment.trim() || undefined,
      });
      show("Возврат оформлен", "success");
      setReturnSheet(null);
      setReturnForm({ qty: "1", reason: "defect", comment: "" });
      void loadReturnsData();
      void loadItems(true);
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setSaving(false);
    }
  };

  const returnableLots = lots.filter((l) => l.max_returnable_qty > 0);

  return (
    <Screen underHeader scroll={false}>

      <View className="mb-3 mt-3 flex-row gap-2">
        <Chip
          title="Остатки"
          active={tab === "stock"}
          onPress={() => setTab("stock")}
        />
        <Chip
          title="Возвраты"
          active={tab === "returns"}
          onPress={() => setTab("returns")}
        />
      </View>

      {tab === "stock" ? (
        <>
          <View className="mb-2.5">
            <SearchField
              value={query}
              onChangeText={setQuery}
              placeholder="Название, бренд или артикул…"
            />
          </View>
          <View className="mb-3 flex-row gap-2">
            <Chip
              title="Только в наличии"
              active={availableOnly}
              onPress={() => setAvailableOnly((v) => !v)}
            />
            <Chip title={`Всего: ${total}`} onPress={() => {}} />
          </View>
          {stale ? <StaleDataBadge fetchedAt={stale.fetchedAt} /> : null}
        </>
      ) : null}

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 12 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              if (tab === "stock") void loadItems(true);
              else void loadReturnsData().finally(() => setRefreshing(false));
            }}
            tintColor={colors.brand}
          />
        }
      >
        {tab === "stock" ? (
          loading ? (
            <SkeletonRows count={8} />
          ) : items.length === 0 ? (
            <EmptyState
              title={query ? "Ничего не найдено" : "Склад пуст"}
              subtitle={
                query
                  ? "Попробуйте изменить поисковый запрос"
                  : "Добавьте первое поступление на склад"
              }
            />
          ) : (
            <>
              {items.map((item) => (
                <Pressable
                  key={item.id}
                  onPress={() => void openItem(item)}
                  className="mb-2 flex-row items-center px-4"
                  style={{
                    minHeight: 58,
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.line,
                    borderRadius: radius.row,
                  }}
                >
                  <View className="min-w-0 flex-1">
                    <Text
                      style={{
                        color: colors.ink,
                        fontSize: 13,
                        lineHeight: 18,
                        fontWeight: "700",
                      }}
                      numberOfLines={1}
                    >
                      {[item.brand, item.article].filter(Boolean).join(" ") ||
                        item.name}
                      {item.brand || item.article ? ` · ${item.name}` : ""}
                    </Text>
                    <Text
                      className="mt-0.5"
                      style={{
                        color: colors.inkMuted,
                        fontSize: 11,
                        lineHeight: 15,
                      }}
                      numberOfLines={1}
                    >
                      Остаток {item.quantity} · резерв {item.reserved_qty} ·
                      доступно {item.available_qty}
                    </Text>
                  </View>
                  <Text
                    className="ml-3"
                    style={{
                      color:
                        item.available_qty > 0 ? colors.brand : colors.danger,
                      fontSize: 11,
                      lineHeight: 16,
                      fontWeight: "700",
                    }}
                  >
                    {item.unit_price > 0
                      ? formatMoney(item.unit_price)
                      : "нет"}
                  </Text>
                </Pressable>
              ))}
              {hasMore ? (
                <Pressable
                  onPress={() => void loadItems(false)}
                  disabled={loadingMore}
                  className="mt-1 items-center py-3"
                  style={{
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.line,
                    borderRadius: radius.row,
                  }}
                >
                  <Text
                    style={{
                      color: colors.brand,
                      fontSize: 13.5,
                      fontWeight: "700",
                    }}
                  >
                    {loadingMore ? "Загрузка…" : "Показать ещё"}
                  </Text>
                </Pressable>
              ) : null}
            </>
          )
        ) : (
          <>
            <Text
              className="mb-2"
              style={{
                color: colors.inkMuted,
                fontSize: 11.5,
                fontWeight: "700",
                letterSpacing: 0.5,
              }}
            >
              ОФОРМЛЕННЫЕ ВОЗВРАТЫ
            </Text>
            {returns.length === 0 ? (
              <EmptyState
                title="Возвратов пока нет"
                subtitle="Оформленные возвраты поставщикам появятся здесь"
              />
            ) : (
              returns.slice(0, 50).map((r) => (
                <View
                  key={r.id}
                  className="mb-2 px-4 py-3"
                  style={{
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.line,
                    borderRadius: radius.row,
                  }}
                >
                  <View className="flex-row items-center justify-between gap-2">
                    <Text
                      className="flex-1"
                      style={{
                        color: colors.ink,
                        fontSize: 13,
                        lineHeight: 18,
                        fontWeight: "700",
                      }}
                      numberOfLines={1}
                    >
                      {r.name}
                    </Text>
                    <Text
                      style={{ color: colors.inkMuted, fontSize: 11 }}
                    >
                      {RETURN_STATUS_LABELS[r.status_code] ?? r.status_code}
                    </Text>
                  </View>
                  <Text
                    className="mt-0.5"
                    style={{
                      color: colors.inkMuted,
                      fontSize: 11,
                      lineHeight: 15,
                    }}
                  >
                    {[r.brand, r.article].filter(Boolean).join(" · ") || "—"} ·{" "}
                    {formatDayMonth(r.created_at)} ·{" "}
                    {RETURN_REASON_LABELS[r.reason] ?? r.reason}
                  </Text>
                </View>
              ))
            )}

            <Text
              className="mb-2 mt-4"
              style={{
                color: colors.inkMuted,
                fontSize: 11.5,
                fontWeight: "700",
                letterSpacing: 0.5,
              }}
            >
              ДОСТУПНО К ВОЗВРАТУ ({returnableLots.length})
            </Text>
            {returnableLots.length === 0 ? (
              <Text
                className="py-4"
                style={{ color: colors.inkMuted, fontSize: 13 }}
              >
                Нет позиций, доступных для возврата
              </Text>
            ) : (
              returnableLots.slice(0, 50).map((lot) => (
                <Pressable
                  key={lot.receipt_id}
                  onPress={() => {
                    setReturnSheet(lot);
                    setReturnForm({
                      qty: String(lot.max_returnable_qty),
                      reason: "defect",
                      comment: "",
                    });
                  }}
                  className="mb-2 px-4 py-3"
                  style={{
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.line,
                    borderRadius: radius.row,
                  }}
                >
                  <View className="flex-row items-center justify-between gap-2">
                    <Text
                      className="flex-1"
                      style={{
                        color: colors.ink,
                        fontSize: 13,
                        lineHeight: 18,
                        fontWeight: "700",
                      }}
                      numberOfLines={1}
                    >
                      {lot.name}
                    </Text>
                    <Text
                      style={{
                        color: colors.brand,
                        fontSize: 11,
                        fontWeight: "700",
                      }}
                    >
                      до {lot.max_returnable_qty} {unitLabel(lot.unit)}
                    </Text>
                  </View>
                  <Text
                    className="mt-0.5"
                    style={{
                      color: colors.inkMuted,
                      fontSize: 11,
                      lineHeight: 15,
                    }}
                  >
                    {[lot.brand, lot.article].filter(Boolean).join(" · ") ||
                      "—"}{" "}
                    · {lot.supplier_name || "Поставщик"} ·{" "}
                    {formatDayMonth(lot.created_at)}
                  </Text>
                </Pressable>
              ))
            )}
          </>
        )}
      </ScrollView>

      {tab === "stock" ? (
        <View className="flex-row gap-2.5 pt-1">
          <View className="flex-1">
            <Button
              title="Поступление"
              onPress={() => setReceiptSheet(true)}
              style={{ minHeight: 46 }}
            />
          </View>
          <View className="flex-1">
            <Button
              title="Списание"
              variant="secondary"
              onPress={() =>
                show("Откройте позицию и нажмите «Расход»", "info")
              }
              style={{ minHeight: 46 }}
            />
          </View>
        </View>
      ) : null}

      {/* Шторка: карточка позиции */}
      <Sheet
        visible={detail != null}
        title={detail?.name ?? ""}
        onClose={() => setDetail(null)}
      >
        {detail ? (
          <ScrollView className="max-h-[70vh]">
            <Text className="mb-1" style={{ color: colors.inkMuted, fontSize: 12 }}>
              {[detail.brand, detail.article].filter(Boolean).join(" · ") ||
                "—"}
            </Text>
            <View className="mb-3 flex-row gap-4">
              <Text style={{ color: colors.ink, fontSize: 14 }}>
                Остаток:{" "}
                <Text style={{ fontWeight: "700" }}>
                  {qtyText(detail.available_qty, detail.unit)}
                </Text>
              </Text>
              <Text style={{ color: colors.ink, fontSize: 14 }}>
                Цена:{" "}
                <Text style={{ fontWeight: "700" }}>
                  {formatMoney(detail.unit_price)}
                </Text>
              </Text>
            </View>

            {detailLoading ? (
              <SkeletonRows count={3} />
            ) : (
              <>
                {reservations.length > 0 ? (
                  <>
                    <Text
                      className="mb-1 mt-2"
                      style={{
                        color: colors.inkMuted,
                        fontSize: 11.5,
                        fontWeight: "700",
                      }}
                    >
                      РЕЗЕРВЫ
                    </Text>
                    {reservations.map((r) => (
                      <Pressable
                        key={r.repair_order_id}
                        onPress={() => {
                          setDetail(null);
                          runAfterModalClose(() =>
                            navigation.navigate("OrderDetail", {
                              id: r.repair_order_id,
                            }),
                          );
                        }}
                        className="mb-1.5 flex-row items-center justify-between px-3 py-2.5"
                        style={{
                          backgroundColor: colors.surfaceSubtle,
                          borderRadius: 12,
                        }}
                      >
                        <Text style={{ color: colors.ink, fontSize: 13.5 }}>
                          Заказ-наряд №
                          {r.repair_order_number ?? r.repair_order_id}
                        </Text>
                        <Text
                          style={{ color: colors.inkMuted, fontSize: 12 }}
                        >
                          {qtyText(Number(r.qty), r.unit)}
                        </Text>
                      </Pressable>
                    ))}
                  </>
                ) : null}

                {movements?.events?.length ? (
                  <>
                    <Text
                      className="mb-1 mt-3"
                      style={{
                        color: colors.inkMuted,
                        fontSize: 11.5,
                        fontWeight: "700",
                      }}
                    >
                      ДВИЖЕНИЯ
                    </Text>
                    {movements.events.slice(0, 30).map((ev, i) => (
                      <View
                        key={i}
                        className="mb-1.5 flex-row items-center justify-between px-3 py-2.5"
                        style={{
                          backgroundColor: colors.surfaceSubtle,
                          borderRadius: 12,
                        }}
                      >
                        <View className="min-w-0 flex-1">
                          <Text
                            style={{ color: colors.ink, fontSize: 13.5 }}
                            numberOfLines={1}
                          >
                            {ev.title}
                          </Text>
                          <Text
                            style={{
                              color: colors.inkMuted,
                              fontSize: 11,
                            }}
                          >
                            {formatDayMonth(ev.date)}
                            {ev.detail ? ` · ${ev.detail}` : ""}
                            {ev.repair_order_number
                              ? ` · ЗН №${ev.repair_order_number}`
                              : ""}
                          </Text>
                        </View>
                        <Text
                          className="ml-2"
                          style={{
                            color:
                              ev.kind === "expense" || ev.kind === "return"
                                ? colors.danger
                                : colors.success,
                            fontSize: 13.5,
                            fontWeight: "600",
                          }}
                        >
                          {ev.kind === "expense" || ev.kind === "return"
                            ? "−"
                            : "+"}
                          {ev.quantity} {unitLabel(ev.unit)}
                        </Text>
                      </View>
                    ))}
                  </>
                ) : (
                  <Text
                    className="py-3"
                    style={{ color: colors.inkMuted, fontSize: 13.5 }}
                  >
                    Движений пока нет
                  </Text>
                )}
              </>
            )}

            <View className="mt-3 flex-row gap-2">
              <View className="flex-1">
                <Button
                  title="Приход"
                  variant="secondary"
                  onPress={() => {
                    setReceiptForm((p) => ({
                      ...p,
                      brand: detail.brand,
                      article: detail.article,
                      name: detail.name,
                    }));
                    setDetail(null);
                    setReceiptSheet(true);
                  }}
                  style={{ minHeight: 44 }}
                />
              </View>
              <View className="flex-1">
                <Button
                  title="Расход"
                  variant="danger"
                  onPress={() => {
                    setExpenseForm({ qty: "1", reason: "" });
                    setExpenseSheet(true);
                  }}
                  style={{ minHeight: 44 }}
                />
              </View>
            </View>
          </ScrollView>
        ) : null}
      </Sheet>

      {/* Шторка: приход */}
      <Sheet
        visible={receiptSheet}
        title="Приход на склад"
        onClose={() => setReceiptSheet(false)}
      >
        <ScrollView className="max-h-[70vh]">
          <View className="gap-3">
            <TextField
              label="Бренд"
              value={receiptForm.brand}
              onChangeText={(v) => setReceiptForm((p) => ({ ...p, brand: v }))}
            />
            <TextField
              label="Артикул"
              value={receiptForm.article}
              onChangeText={(v) =>
                setReceiptForm((p) => ({ ...p, article: v }))
              }
            />
            <TextField
              label="Название *"
              value={receiptForm.name}
              onChangeText={(v) => setReceiptForm((p) => ({ ...p, name: v }))}
            />
            <View className="flex-row gap-2">
              <View className="flex-1">
                <TextField
                  label="Кол-во"
                  value={receiptForm.qty}
                  onChangeText={(v) =>
                    setReceiptForm((p) => ({ ...p, qty: v }))
                  }
                  keyboardType="numeric"
                />
              </View>
              <View className="flex-1">
                <Text
                  className="mb-1.5"
                  style={{
                    color: colors.inkMuted,
                    fontSize: 12,
                    fontWeight: "500",
                  }}
                >
                  Ед.
                </Text>
                <View className="flex-row gap-1">
                  {(["pcs", "l", "kg"] as const).map((u) => (
                    <View key={u} className="flex-1">
                      <Chip
                        title={unitLabel(u)}
                        active={receiptForm.unit === u}
                        onPress={() =>
                          setReceiptForm((p) => ({ ...p, unit: u }))
                        }
                      />
                    </View>
                  ))}
                </View>
              </View>
            </View>
            <TextField
              label="Цена за ед."
              value={receiptForm.price}
              onChangeText={(v) =>
                setReceiptForm((p) => ({ ...p, price: v }))
              }
              keyboardType="numeric"
            />
          </View>
          <View className="mt-4">
            <Button
              title={saving ? "Сохранение…" : "Оприходовать"}
              onPress={() => void submitReceipt()}
              loading={saving}
            />
          </View>
        </ScrollView>
      </Sheet>

      {/* Шторка: расход */}
      <Sheet
        visible={expenseSheet}
        title={`Расход: ${detail?.name ?? ""}`}
        onClose={() => setExpenseSheet(false)}
      >
        <View className="gap-3">
          <TextField
            label="Количество"
            value={expenseForm.qty}
            onChangeText={(v) => setExpenseForm((p) => ({ ...p, qty: v }))}
            keyboardType="numeric"
          />
          <TextField
            label="Причина / комментарий"
            value={expenseForm.reason}
            onChangeText={(v) => setExpenseForm((p) => ({ ...p, reason: v }))}
            placeholder="Списание, брак, использование…"
          />
        </View>
        <View className="mt-4">
          <Button
            title={saving ? "Списание…" : "Списать со склада"}
            variant="danger"
            onPress={() => void submitExpense()}
            loading={saving}
          />
        </View>
      </Sheet>

      {/* Шторка: возврат */}
      <Sheet
        visible={returnSheet != null}
        title={`Возврат: ${returnSheet?.name ?? ""}`}
        onClose={() => setReturnSheet(null)}
      >
        {returnSheet ? (
          <ScrollView className="max-h-[70vh]">
            <Text
              className="mb-3"
              style={{ color: colors.inkMuted, fontSize: 12 }}
            >
              Поставщик: {returnSheet.supplier_name || "—"} · можно вернуть до{" "}
              {returnSheet.max_returnable_qty} {unitLabel(returnSheet.unit)}
            </Text>
            <View className="gap-3">
              <TextField
                label="Количество"
                value={returnForm.qty}
                onChangeText={(v) => setReturnForm((p) => ({ ...p, qty: v }))}
                keyboardType="numeric"
              />
              <View>
                <Text
                  className="mb-1.5"
                  style={{
                    color: colors.inkMuted,
                    fontSize: 12,
                    fontWeight: "500",
                  }}
                >
                  Причина
                </Text>
                <View className="flex-row flex-wrap gap-1.5">
                  {Object.entries(RETURN_REASON_LABELS).map(([code, label]) => (
                    <Chip
                      key={code}
                      title={label}
                      active={returnForm.reason === code}
                      onPress={() =>
                        setReturnForm((p) => ({ ...p, reason: code }))
                      }
                    />
                  ))}
                </View>
              </View>
              <TextField
                label="Комментарий"
                value={returnForm.comment}
                onChangeText={(v) =>
                  setReturnForm((p) => ({ ...p, comment: v }))
                }
              />
            </View>
            <View className="mt-4">
              <Button
                title={saving ? "Оформление…" : "Оформить возврат"}
                onPress={() => void submitReturn()}
                loading={saving}
              />
            </View>
          </ScrollView>
        ) : null}
      </Sheet>
    </Screen>
  );
}
