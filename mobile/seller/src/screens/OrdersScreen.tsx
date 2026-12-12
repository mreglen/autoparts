import { useMemo, useState } from "react";
import { FlatList, Pressable, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useQuery } from "@tanstack/react-query";

import { describeError } from "@sg/shared/api/errors";
import {
  ScreenHeader,
  Screen,
  SearchField,
  SkeletonRows,
  StaleDataBadge,
} from "@sg/shared/components/ui";
import { useTheme } from "@sg/shared/theme/useTheme";
import { formatDayMonth } from "@sg/shared/utils/format";

import {
  fetchAvitoOrders,
  fetchNewPartsOrders,
  fetchOrderStatuses,
  fetchUsedOrders,
  type AvitoOrder,
  type NewPartsOrder,
  type OrderKind,
  type UsedOrder,
} from "../api/sales";
import { NotificationsBell } from "../components/NotificationsBell";
import type { RootStackParamList } from "../navigation/types";
import { AppText as Text } from "@sg/shared/components/ui";

type Filter = "all" | OrderKind;

interface OrderRow {
  kind: OrderKind;
  id: number;
  title: string;
  subtitle: string;
  status: string;
  total: number;
  created_at: string;
  paid: boolean;
}

const STATUS_LABELS: Record<string, string> = {
  pending: "Ожидает",
  confirmed: "Подтверждён",
  processing: "В работе",
  assembling: "Комплектуется",
  ready: "Готов",
  shipped: "Отправлен",
  delivered: "Доставлен",
  completed: "Завершён",
  closed: "Закрыт",
  cancelled: "Отменён",
  returned: "Возврат",
  on_confirmation: "На подтверждении",
};

function statusLabel(code?: string | null): string {
  if (!code) return "—";
  return STATUS_LABELS[code] || code;
}

function kindLabel(kind: OrderKind): string {
  if (kind === "used") return "Б/у";
  if (kind === "new") return "Новая";
  return "Avito";
}

function fmtMoney(v: number): string {
  return `${Math.round(v).toLocaleString("ru-RU")} ₽`;
}

function toUsedRow(o: UsedOrder): OrderRow {
  return {
    kind: "used",
    id: o.id,
    title: o.buyer_name || `Заказ №${o.id}`,
    subtitle: `${o.items.length} поз. · ${o.delivery_type === "pickup" ? "Самовывоз" : "Доставка"}`,
    status: statusLabel(o.status_code),
    total: o.total_amount,
    created_at: o.created_at,
    paid: o.is_paid,
  };
}

function toNewRow(o: NewPartsOrder): OrderRow {
  return {
    kind: "new",
    id: o.id,
    title: o.buyer_name || `Заказ №${o.id}`,
    subtitle: `${o.items.length} поз. · ${o.delivery_region_name || "—"}`,
    status: statusLabel(o.status_code),
    total: o.total_amount,
    created_at: o.created_at,
    paid: o.is_paid,
  };
}

function toAvitoRow(o: AvitoOrder): OrderRow {
  return {
    kind: "avito",
    id: o.id,
    title: `Avito №${o.avito_order_id}`,
    subtitle: o.is_paid ? "Оплачен" : "Не оплачен",
    status: statusLabel(o.avito_status_code),
    total: o.total_amount,
    created_at: o.created_at,
    paid: o.is_paid,
  };
}

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "Все" },
  { key: "used", label: "Б/у" },
  { key: "new", label: "Новые" },
  { key: "avito", label: "Avito" },
];

export function OrdersScreen() {
  const { colors } = useTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");

  const used = useQuery({ queryKey: ["sales", "used"], queryFn: fetchUsedOrders });
  const fresh = useQuery({
    queryKey: ["sales", "new"],
    queryFn: fetchNewPartsOrders,
  });
  const avito = useQuery({
    queryKey: ["sales", "avito"],
    queryFn: fetchAvitoOrders,
  });
  useQuery({
    queryKey: ["sales", "statuses"],
    queryFn: fetchOrderStatuses,
  });

  const error =
    (used.error && describeError(used.error)) ||
    (fresh.error && describeError(fresh.error)) ||
    (avito.error && describeError(avito.error)) ||
    "";

  const rows = useMemo(() => {
    const all: OrderRow[] = [
      ...(used.data?.data ?? []).map(toUsedRow),
      ...(fresh.data?.data ?? []).map(toNewRow),
      ...(avito.data?.data ?? []).map(toAvitoRow),
    ];
    const q = search.trim().toLowerCase();
    return all
      .filter((r) => (filter === "all" ? true : r.kind === filter))
      .filter(
        (r) =>
          !q ||
          r.title.toLowerCase().includes(q) ||
          String(r.id).includes(q) ||
          r.subtitle.toLowerCase().includes(q),
      )
      .sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      );
  }, [used.data, fresh.data, avito.data, filter, search]);

  const loading =
    (used.isLoading || fresh.isLoading || avito.isLoading) && rows.length === 0;
  const staleAt = [used, fresh, avito].find(
    (q) => q.data?.stale,
  )?.data?.fetchedAt;

  return (
    <Screen scroll={false} contentContainerStyle={{ padding: 0 }}>
      <View className="px-4 pb-2 pt-3">
        <ScreenHeader
            title="Заказы"
            right={<NotificationsBell />}
          />
        <SearchField
          value={search}
          onChangeText={setSearch}
          placeholder="Покупатель или № заказа"
        />
        <View className="mt-3 flex-row gap-2">
          {FILTERS.map((f) => (
            <Pressable
              key={f.key}
              onPress={() => setFilter(f.key)}
              className="rounded-full px-3.5 py-1.5"
              style={{
                backgroundColor:
                  filter === f.key ? colors.brand : colors.surfaceSubtle,
              }}
            >
              <Text
                className="text-sm font-medium"
                style={{
                  color: filter === f.key ? "#fff" : colors.inkMuted,
                }}
              >
                {f.label}
              </Text>
            </Pressable>
          ))}
        </View>
        {staleAt ? (
          <View className="mt-2">
            <StaleDataBadge fetchedAt={staleAt} />
          </View>
        ) : null}
        {error ? (
          <Text className="mt-2 text-xs" style={{ color: colors.danger }}>
            {error}
          </Text>
        ) : null}
      </View>

      {loading ? (
        <View className="px-4">
          <SkeletonRows count={6} />
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item) => `${item.kind}-${item.id}`}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
          refreshing={
            used.isRefetching || fresh.isRefetching || avito.isRefetching
          }
          onRefresh={() => {
            void used.refetch();
            void fresh.refetch();
            void avito.refetch();
          }}
          ListEmptyComponent={
            <Text
              className="py-10 text-center text-sm"
              style={{ color: colors.inkMuted }}
            >
              Заказов пока нет
            </Text>
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() =>
                navigation.navigate("OrderDetail", {
                  kind: item.kind,
                  id: item.id,
                })
              }
              className="mb-2 px-3.5 py-3"
              style={{
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: 17,
              }}
            >
              <View className="flex-row items-center justify-between">
                <Text
                  className="flex-1 text-[15px] font-semibold"
                  style={{ color: colors.ink }}
                  numberOfLines={1}
                >
                  {item.title}
                </Text>
                <Text
                  className="ml-2 text-[15px] font-bold"
                  style={{ color: colors.ink }}
                >
                  {fmtMoney(item.total)}
                </Text>
              </View>
              <View className="mt-1 flex-row items-center justify-between">
                <Text
                  className="flex-1 text-sm"
                  style={{ color: colors.inkMuted }}
                  numberOfLines={1}
                >
                  {kindLabel(item.kind)} · {item.subtitle}
                </Text>
                <Text
                  className="ml-2 text-xs font-medium"
                  style={{ color: colors.brand }}
                >
                  {item.status}
                </Text>
              </View>
              <View className="mt-1 flex-row items-center justify-between">
                <Text className="text-xs" style={{ color: colors.inkFaint }}>
                  {formatDayMonth(item.created_at)}
                </Text>
                {item.paid ? (
                  <Text className="text-xs" style={{ color: colors.success }}>
                    Оплачен
                  </Text>
                ) : null}
              </View>
            </Pressable>
          )}
        />
      )}
    </Screen>
  );
}
