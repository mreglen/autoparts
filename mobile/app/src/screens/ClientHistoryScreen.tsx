import { useCallback, useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type {
  NativeStackNavigationProp,
  NativeStackScreenProps,
} from "@react-navigation/native-stack";

import {
  fetchMyClientOrgs,
  fetchMyRepairOrders,
  vehicleLabel,
  type ClientRepairOrder,
  type ClientVehicleBrief,
} from "../api/clientAccount";
import { describeError } from "../api/errors";
import {
  Badge,
  Chip,
  EmptyState,
  FadeSlideIn,
  ListRow,
  Screen,
  ScreenHeader,
  SearchField,
  SkeletonRows,
  StaleDataBadge,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { AppText as Text } from "@sg/shared/components/ui";
import {
  clientOrderStatusLabel,
  formatDayMonth,
  formatMoney,
} from "../utils/format";

type Props = NativeStackScreenProps<RootStackParamList, "ClientHistory">;

type Scope = "all" | "active" | "history";

const SCOPES: { key: Scope; label: string }[] = [
  { key: "all", label: "Все" },
  { key: "active", label: "Активные" },
  { key: "history", label: "Завершённые" },
];

function orderTitle(o: ClientRepairOrder): string {
  const num = o.order_number ? `№${o.order_number}` : "Заказ-наряд";
  const vehicle = vehicleLabel(o.vehicle);
  return vehicle ? `${num} · ${vehicle}` : num;
}

function orderSubtitle(o: ClientRepairOrder): string {
  const parts: string[] = [];
  const date = formatDayMonth(o.scheduled_at);
  if (date) parts.push(date);
  if (o.organization_name) parts.push(o.organization_name);
  return parts.join(" · ");
}

interface VehicleFilter extends ClientVehicleBrief {
  key: string;
}

export function ClientHistoryScreen(_: Props) {
  const { colors } = useTheme();
  const { show } = useToast();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [rows, setRows] = useState<ClientRepairOrder[]>([]);
  const [scope, setScope] = useState<Scope>("all");
  const [vehicleFilter, setVehicleFilter] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [stale, setStale] = useState<number | null>(null);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const orgList = (await fetchMyClientOrgs()).data ?? [];
        const results = orgList.length
          ? await Promise.all(
              orgList.map((o) => fetchMyRepairOrders(scope, o.organization_id)),
            )
          : [await fetchMyRepairOrders(scope)];
        const merged = new Map<number, ClientRepairOrder>();
        let oldestFetch: number | null = null;
        let anyStale = false;
        for (const r of results) {
          if (r.stale) anyStale = true;
          if (oldestFetch === null || r.fetchedAt < oldestFetch)
            oldestFetch = r.fetchedAt;
          for (const o of r.data ?? []) merged.set(o.id, o);
        }
        const list = [...merged.values()].sort((a, b) =>
          String(b.scheduled_at).localeCompare(String(a.scheduled_at)),
        );
        setRows(list);
        setStale(anyStale ? oldestFetch : null);
      } catch (e) {
        show(describeError(e), "error");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [scope, show],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- первичная загрузка и смена фильтра
    void load();
  }, [load]);

  const vehicles = useMemo<VehicleFilter[]>(() => {
    const map = new Map<string, VehicleFilter>();
    for (const o of rows) {
      if (!o.vehicle?.id || map.has(String(o.vehicle.id))) continue;
      map.set(String(o.vehicle.id), {
        ...o.vehicle,
        key: String(o.vehicle.id),
      });
    }
    return [...map.values()];
  }, [rows]);

  const visible = useMemo(() => {
    const byVehicle = vehicleFilter
      ? rows.filter((o) => String(o.vehicle_id) === vehicleFilter)
      : rows;
    const q = query.trim().toLowerCase();
    if (!q) return byVehicle;
    return byVehicle.filter((o) =>
      `${orderTitle(o)} ${orderSubtitle(o)} ${o.order_number ?? ""}`
        .toLowerCase()
        .includes(q),
    );
  }, [rows, vehicleFilter, query]);

  if (loading) {
    return (
      <Screen scroll={false}>
        <SkeletonRows count={4} />
      </Screen>
    );
  }

  return (
    <Screen onRefresh={() => void load(true)} refreshing={refreshing}>
      <ScreenHeader
        title="История ремонтов"
        subtitle="Заказ-наряды во всех сервисах"
      />
      {stale != null ? <StaleDataBadge fetchedAt={stale} /> : null}

      {rows.length > 0 ? (
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Номер наряда, авто, автосервис"
          className="mb-3"
        />
      ) : null}

      <View className="mb-3 flex-row gap-2">
        {SCOPES.map((s) => (
          <Chip
            key={s.key}
            title={s.label}
            active={scope === s.key}
            onPress={() => setScope(s.key)}
          />
        ))}
      </View>

      {vehicles.length > 1 ? (
        <View className="mb-3 flex-row flex-wrap gap-2">
          <Chip
            title="Все авто"
            active={vehicleFilter == null}
            onPress={() => setVehicleFilter(null)}
          />
          {vehicles.map((v) => (
            <Chip
              key={v.key}
              title={vehicleLabel(v)}
              active={vehicleFilter === v.key}
              onPress={() =>
                setVehicleFilter((prev) => (prev === v.key ? null : v.key))
              }
            />
          ))}
        </View>
      ) : null}

      {visible.length === 0 ? (
        <EmptyState
          title={
            rows.length === 0
              ? "История ремонтов пуста"
              : "Нет заказ-нарядов по фильтрам"
          }
          subtitle={
            rows.length === 0
              ? "Заказ-наряды автосервиса появятся здесь"
              : "Попробуйте другой фильтр"
          }
        />
      ) : (
        visible.map((o, i) => (
          <FadeSlideIn key={o.id} index={i} style={{ marginTop: 8 }}>
            <ListRow
              title={orderTitle(o)}
              subtitle={orderSubtitle(o)}
              trailing={
                <View className="items-end">
                  <Text
                    className="text-sm font-bold"
                    style={{ color: colors.ink }}
                  >
                    {formatMoney(o.grand_total)}
                  </Text>
                  <View className="mt-1">
                    <Badge title={clientOrderStatusLabel(o.status)} />
                  </View>
                </View>
              }
              onPress={() =>
                navigation.navigate("ClientOrder", { orderId: o.id })
              }
            />
          </FadeSlideIn>
        ))
      )}
    </Screen>
  );
}
