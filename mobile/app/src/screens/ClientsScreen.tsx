import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { Car, Phone, Plus } from "lucide-react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import {
  fetchClientsPage,
  type ClientPageRow,
  type PageResponse,
} from "../api/directory";
import { fetchClientVehicles, type FormVehicle } from "../api/orderForm";
import { describeError } from "../api/errors";
import {
  Badge,
  Button,
  Chip,
  EmptyState,
  Screen,
  ScreenHeader,
  SearchField,
  Sheet,
  SkeletonRows,
  StaleDataBadge,
  StatCard,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { formatDayMonth, formatMoney } from "../utils/format";
import { useTheme } from "../theme/useTheme";
import { AppText as Text } from "@sg/shared/components/ui";

type Props = NativeStackScreenProps<RootStackParamList, "Clients">;
type Filter = "all" | "active" | "debt" | "new";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Все" },
  { id: "active", label: "Активные" },
  { id: "debt", label: "Должники" },
  { id: "new", label: "Новые" },
];

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

function clientBadge(
  c: ClientPageRow,
  num: (v: number | string | undefined | null) => number,
): { label: string; tone: "success" | "danger" | "brand" } {
  if (num(c.debt_amount) > 0) return { label: "долг", tone: "danger" };
  if (num(c.orders_count) > 0) return { label: "активен", tone: "success" };
  return { label: "новый", tone: "brand" };
}

export function ClientsScreen(_: Props) {
  const { colors } = useTheme();
  const { show } = useToast();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [rows, setRows] = useState<ClientPageRow[]>([]);
  const [page, setPage] = useState<PageResponse<ClientPageRow> | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [stale, setStale] = useState<number | null>(null);
  const [selected, setSelected] = useState<ClientPageRow | null>(null);
  const [vehicles, setVehicles] = useState<FormVehicle[] | null>(null);
  const offsetRef = useRef(0);
  const hasMoreRef = useRef(false);
  const [hasMore, setHasMore] = useState(false);

  const load = useCallback(
    async (isRefresh = false, q = query) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const r = await fetchClientsPage({ q: q || undefined, limit: 50 });
        setRows(r.data.items);
        setPage(r.data);
        setStale(r.stale ? r.fetchedAt : null);
        offsetRef.current = r.data.items.length;
        hasMoreRef.current = r.data.has_more;
        setHasMore(r.data.has_more);
      } catch (e) {
        show(describeError(e), "error");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [query, show],
  );

  useEffect(() => {
    const t = setTimeout(() => void load(false, query), 400);
    return () => clearTimeout(t);
  }, [query]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadMore = async () => {
    if (loadingMore || !hasMoreRef.current) return;
    setLoadingMore(true);
    try {
      const r = await fetchClientsPage({
        q: query || undefined,
        limit: 50,
        offset: offsetRef.current,
      });
      setRows((prev) => [...prev, ...r.data.items]);
      offsetRef.current += r.data.items.length;
      hasMoreRef.current = r.data.has_more;
      setHasMore(r.data.has_more);
      setStale(r.stale ? r.fetchedAt : null);
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setLoadingMore(false);
    }
  };

  const openClient = async (client: ClientPageRow) => {
    setSelected(client);
    setVehicles(null);
    try {
      setVehicles((await fetchClientVehicles(client.id)).data);
    } catch {
      setVehicles([]);
    }
  };

  const num = (v: number | string | undefined | null) =>
    v == null ? 0 : Number(v);

  const filtered = rows.filter((c) => {
    if (filter === "debt") return num(c.debt_amount) > 0;
    if (filter === "active") return num(c.orders_count) > 0;
    if (filter === "new") return num(c.orders_count) === 0;
    return true;
  });
  const activeCount = rows.filter((c) => num(c.orders_count) > 0).length;
  const debtCount = rows.filter((c) => num(c.debt_amount) > 0).length;

  return (
    <Screen scroll={false}>
      <ScreenHeader
        title="Клиенты"
        subtitle="База клиентов и автомобилей"
        right={
          <Pressable
            onPress={() =>
              show("Новый клиент создаётся при записи или в заказ-наряде", "info")
            }
            hitSlop={8}
            className="items-center justify-center"
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.line,
            }}
            accessibilityLabel="Добавить клиента"
          >
            <Plus size={20} color={colors.brand} />
          </Pressable>
        }
      />

      <View className="mt-3">
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Имя, телефон или госномер"
        />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="mt-2.5"
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ gap: 6 }}
      >
        {FILTERS.map((f) => (
          <Chip
            key={f.id}
            title={f.label}
            active={filter === f.id}
            onPress={() => setFilter(f.id)}
          />
        ))}
      </ScrollView>

      <View className="mt-2.5 flex-row" style={{ gap: 6 }}>
        <StatCard
          value={String(page?.total ?? rows.length)}
          label="клиенты"
        />
        <StatCard value={String(activeCount)} label="активные" tone="brand" />
        <StatCard value={String(debtCount)} label="долги" tone="danger" />
      </View>

      {stale ? <StaleDataBadge fetchedAt={stale} /> : null}

      <ScrollView
        className="mt-2.5 flex-1"
        contentContainerStyle={{ paddingBottom: 12, gap: 8 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void load(true)}
            tintColor={colors.brand}
          />
        }
      >
        {loading ? (
          <SkeletonRows count={8} />
        ) : filtered.length === 0 ? (
          <EmptyState
            title="Клиенты не найдены"
            subtitle="Попробуйте изменить запрос или фильтр"
          />
        ) : (
          filtered.map((c) => {
            const badge = clientBadge(c, num);
            return (
              <Pressable
                key={c.id}
                onPress={() => void openClient(c)}
                className="flex-row items-center px-3.5"
                style={{
                  minHeight: 72,
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: 18,
                }}
              >
                <View
                  className="items-center justify-center"
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 22,
                    backgroundColor: colors.brandSoft,
                  }}
                >
                  <Text
                    style={{
                      color: colors.brand,
                      fontSize: 12,
                      fontWeight: "800",
                    }}
                  >
                    {initials(c.name)}
                  </Text>
                </View>
                <View className="ml-3 min-w-0 flex-1">
                  <Text
                    style={{
                      color: colors.ink,
                      fontSize: 14.5,
                      lineHeight: 20,
                      fontWeight: "800",
                    }}
                    numberOfLines={1}
                  >
                    {c.name}
                  </Text>
                  <Text
                    style={{
                      color: colors.inkMuted,
                      fontSize: 11.5,
                      lineHeight: 16,
                    }}
                    numberOfLines={1}
                  >
                    {[
                      c.matched_vehicle_label || c.phone,
                      c.phone && c.matched_vehicle_label ? c.phone : null,
                      `${num(c.orders_count)} зак.`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                </View>
                <Badge title={badge.label} variant={badge.tone} />
              </Pressable>
            );
          })
        )}
        {hasMore && !loading ? (
          <Pressable
            onPress={() => void loadMore()}
            disabled={loadingMore}
            className="items-center py-3"
            style={{
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.line,
              borderRadius: 18,
            }}
          >
            {loadingMore ? (
              <ActivityIndicator color={colors.brand} />
            ) : (
              <Text
                style={{ color: colors.brand, fontSize: 13.5, fontWeight: "700" }}
              >
                Показать ещё{page ? ` (${rows.length}/${page.total})` : ""}
              </Text>
            )}
          </Pressable>
        ) : null}
      </ScrollView>

      <Sheet
        visible={!!selected}
        title={selected?.name}
        onClose={() => setSelected(null)}
      >
        {selected ? (
          <ScrollView className="max-h-[70vh]">
            <View className="gap-3">
              {selected.phone ? (
                <View style={{ alignSelf: "flex-start" }}>
                  <Button
                    title={selected.phone}
                    onPress={() =>
                      void Linking.openURL(`tel:${selected.phone}`)
                    }
                    style={{ minHeight: 42 }}
                  />
                </View>
              ) : null}
              <View className="flex-row flex-wrap" style={{ gap: 6 }}>
                {[
                  ["Заказов", String(selected.orders_count ?? 0)],
                  ["Сумма заказов", formatMoney(num(selected.orders_total))],
                  ["Оплачено", formatMoney(num(selected.paid_total))],
                  ["Долг", formatMoney(num(selected.debt_amount))],
                  ["Скидка", `${num(selected.discount_percent)}%`],
                ].map(([label, value]) => (
                  <View
                    key={label}
                    className="px-3 py-2.5"
                    style={{
                      minWidth: "48%",
                      flexGrow: 1,
                      backgroundColor: colors.surfaceSubtle,
                      borderRadius: 14,
                    }}
                  >
                    <Text style={{ color: colors.inkMuted, fontSize: 11 }}>
                      {label}
                    </Text>
                    <Text
                      className="mt-1"
                      style={{
                        color: colors.ink,
                        fontSize: 14,
                        fontWeight: "700",
                      }}
                    >
                      {value}
                    </Text>
                  </View>
                ))}
              </View>
              <Text
                style={{
                  color: colors.ink,
                  fontSize: 16.5,
                  fontWeight: "800",
                }}
              >
                Автомобили
              </Text>
              {vehicles === null ? (
                <ActivityIndicator color={colors.brand} />
              ) : vehicles.length === 0 ? (
                <Text style={{ color: colors.inkMuted, fontSize: 13.5 }}>
                  Нет привязанных авто
                </Text>
              ) : (
                vehicles.map((v) => (
                  <View
                    key={v.id}
                    className="flex-row items-center px-3"
                    style={{
                      minHeight: 56,
                      backgroundColor: colors.surfaceSubtle,
                      borderRadius: 14,
                    }}
                  >
                    <View
                      className="items-center justify-center"
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 20,
                        backgroundColor: colors.brandSoft,
                      }}
                    >
                      <Car size={20} color={colors.brand} />
                    </View>
                    <Text
                      className="ml-3 flex-1"
                      style={{
                        color: colors.ink,
                        fontSize: 14,
                        fontWeight: "700",
                      }}
                      numberOfLines={1}
                    >
                      {[v.make, v.model, v.plate].filter(Boolean).join(" ")}
                    </Text>
                  </View>
                ))
              )}
              {selected.last_visit_at ? (
                <Text style={{ color: colors.inkMuted, fontSize: 12 }}>
                  Последний визит: {formatDayMonth(selected.last_visit_at)}
                </Text>
              ) : null}
              <View className="flex-row items-center gap-2 pt-1">
                <Phone size={14} color={colors.inkMuted} />
                <Text style={{ color: colors.inkMuted, fontSize: 12 }}>
                  {selected.phone || "Телефон не указан"}
                </Text>
              </View>
            </View>
          </ScrollView>
        ) : null}
      </Sheet>
    </Screen>
  );
}
