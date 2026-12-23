import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import {
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  CloudOff,
  Coins,
} from "lucide-react-native";

import {
  fetchMyPayroll,
  type MyPayrollOrderRow,
  type MyPayrollResponse,
} from "../api/payroll";
import { describeError } from "../api/errors";
import type { ReportVehicle } from "../api/reports";
import {
  Card,
  EmptyState,
  PressableScale,
  Screen,
  SectionHeader,
  SkeletonRows,
  StaleDataBadge,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { formatMoney, formatServerDate, plural } from "../utils/format";
import { monthTitle, parseMonthKey, shiftMonth } from "../widgets/model";
import { AppText as Text } from "@sg/shared/components/ui";

const SALARY_TYPE_LABELS: Record<string, string> = {
  percent_work: "Процент от работ",
  daily_rate: "Сменная ставка",
  fixed: "Фиксированный оклад",
};

function currentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function isMonthKey(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

function vehicleLabel(vehicle?: ReportVehicle | null): string {
  if (!vehicle) return "—";
  const parts = [vehicle.make, vehicle.model, vehicle.year].filter(Boolean);
  const base = parts.join(" ") || "Авто";
  return vehicle.plate ? `${base} (${vehicle.plate})` : base;
}

function percentLabel(value: number | string | null | undefined): string {
  if (value == null) return "";
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? `${n}%` : "";
}

function salaryTermsLabel(data: MyPayrollResponse): string {
  const base =
    SALARY_TYPE_LABELS[data.salary_type] ?? "Начисления за заказ-наряды";
  if (data.salary_type === "percent_work") {
    const pct = percentLabel(data.work_percent);
    return pct ? `${base} · ${pct}` : base;
  }
  if (data.salary_type === "daily_rate" || data.salary_type === "fixed") {
    const amount = Number(data.salary_amount);
    return amount > 0 ? `${base} · ${formatMoney(amount)}` : base;
  }
  return base;
}

function OrderCard({
  order,
  onPress,
}: {
  order: MyPayrollOrderRow;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const works = order.works ?? [];
  return (
    <PressableScale onPress={onPress} accessibilityRole="button">
      <View
        className="px-3.5 py-3"
        style={{
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 18,
        }}
      >
        <View className="flex-row items-center gap-2">
          <View className="min-w-0 flex-1">
            <Text
              style={{
                color: colors.brand,
                fontSize: 14.5,
                lineHeight: 18,
                fontWeight: "700",
              }}
              numberOfLines={1}
            >
              ЗН №{order.order_number}
            </Text>
            <Text
              className="mt-0.5"
              style={{ color: colors.inkMuted, fontSize: 11.5, lineHeight: 14 }}
              numberOfLines={1}
            >
              {vehicleLabel(order.vehicle)} ·{" "}
              {order.end_at ? formatServerDate(order.end_at) : "—"}
            </Text>
          </View>
          <Text
            style={{
              color: colors.ink,
              fontSize: 14.5,
              lineHeight: 18,
              fontWeight: "800",
            }}
          >
            {formatMoney(order.amount)}
          </Text>
          <ChevronRight size={18} color={colors.inkMuted} />
        </View>
        {works.length > 0 ? (
          <View
            className="mt-2.5 gap-1 border-t pt-2.5"
            style={{ borderTopColor: colors.line }}
          >
            {works.map((work, index) => {
              const pct = percentLabel(work.percent);
              return (
                <View
                  key={work.work_id ?? `accrual-${index}`}
                  className="flex-row items-baseline gap-2"
                >
                  <Text
                    className="min-w-0 flex-1"
                    style={{
                      color: colors.inkMuted,
                      fontSize: 11.5,
                      lineHeight: 15,
                    }}
                    numberOfLines={2}
                  >
                    {work.title}
                    {pct ? ` · ${pct}` : ""}
                  </Text>
                  <Text
                    style={{
                      color: colors.ink,
                      fontSize: 12,
                      lineHeight: 15,
                      fontWeight: "600",
                    }}
                  >
                    {formatMoney(work.amount)}
                  </Text>
                </View>
              );
            })}
          </View>
        ) : null}
      </View>
    </PressableScale>
  );
}

export function MyPayrollScreen() {
  const { colors } = useTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, "MyPayroll">>();

  const initialKey = useMemo(() => {
    const { year, month } = route.params ?? {};
    const candidate =
      year && month
        ? `${year}-${String(month).padStart(2, "0")}`
        : currentMonthKey();
    return isMonthKey(candidate) ? candidate : currentMonthKey();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- месяц из параметров берём один раз
  }, []);

  const [monthKey, setMonthKey] = useState(initialKey);
  const monthParts = useMemo(() => parseMonthKey(monthKey), [monthKey]);
  const isCurrentMonth = monthKey >= currentMonthKey();

  const [data, setData] = useState<MyPayrollResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [staleAt, setStaleAt] = useState<number | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const result = await fetchMyPayroll(
          monthParts.year,
          monthParts.month0 + 1,
        );
        setData(result.data);
        setStaleAt(result.stale ? result.fetchedAt : null);
        setError("");
      } catch (e) {
        setData(null);
        setStaleAt(null);
        setError(describeError(e));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [monthParts],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- загрузка при смене месяца
    void load();
  }, [load]);

  const shift = useCallback((delta: number) => {
    setMonthKey((prev) => {
      const next = shiftMonth(prev, delta);
      // Будущие месяцы не имеют смысла — начислений там не будет.
      return next > currentMonthKey() ? prev : next;
    });
  }, []);

  const openOrder = useCallback(
    (orderId: number) => {
      navigation.navigate("OrderDetail", { id: orderId });
    },
    [navigation],
  );

  const orders = data?.orders ?? [];
  const breakdown: { label: string; value: number | string }[] = data
    ? [
        { label: "За работы", value: data.from_works },
        { label: "Сменные ставки", value: data.from_daily },
        { label: "Оклад", value: data.from_fixed },
      ].filter((row) => Number(row.value) > 0)
    : [];

  return (
    <Screen
      underHeader
      onRefresh={() => void load(true)}
      refreshing={refreshing}
      contentContainerStyle={{ paddingTop: 8 }}
    >
      <View className="flex-row items-center justify-between">
        <Pressable
          onPress={() => shift(-1)}
          hitSlop={10}
          className="p-1"
          accessibilityRole="button"
          accessibilityLabel="Предыдущий месяц"
        >
          <ChevronLeft size={24} color={colors.ink} />
        </Pressable>
        <Text
          style={{
            color: colors.ink,
            fontSize: 15,
            lineHeight: 19,
            fontWeight: "800",
          }}
        >
          {monthTitle(monthKey)}
        </Text>
        <Pressable
          onPress={() => shift(1)}
          disabled={isCurrentMonth}
          hitSlop={10}
          className="p-1"
          accessibilityRole="button"
          accessibilityLabel="Следующий месяц"
        >
          <ChevronRight
            size={24}
            color={isCurrentMonth ? colors.inkFaint : colors.ink}
          />
        </Pressable>
      </View>

      {staleAt != null ? <StaleDataBadge fetchedAt={staleAt} /> : null}

      {loading ? (
        <View className="mt-4">
          <SkeletonRows count={5} />
        </View>
      ) : error && !data ? (
        <EmptyState
          icon={<CloudOff size={36} color={colors.inkFaint} />}
          title="Нет данных"
          subtitle={error}
          actionTitle="Повторить"
          onAction={() => void load()}
        />
      ) : data ? (
        <View className="mt-3">
          <Card>
            <View className="flex-row items-center gap-2.5">
              <View
                className="h-10 w-10 items-center justify-center rounded-full"
                style={{ backgroundColor: colors.brandSoft }}
              >
                <Coins size={19} color={colors.brand} />
              </View>
              <View className="min-w-0 flex-1">
                <Text
                  style={{
                    color: colors.inkMuted,
                    fontSize: 11,
                    lineHeight: 14,
                    fontWeight: "700",
                  }}
                >
                  Начислено за месяц
                </Text>
                <Text
                  style={{
                    color: colors.ink,
                    fontSize: 19,
                    lineHeight: 24,
                    fontWeight: "800",
                  }}
                  numberOfLines={1}
                >
                  {formatMoney(data.total)}
                </Text>
              </View>
            </View>
            <Text
              className="mt-2"
              style={{ color: colors.inkMuted, fontSize: 12, lineHeight: 16 }}
            >
              {data.completed_orders}{" "}
              {plural(
                data.completed_orders,
                "закрытый заказ-наряд",
                "закрытых заказ-наряда",
                "закрытых заказ-нарядов",
              )}{" "}
              · {salaryTermsLabel(data)}
            </Text>
            {breakdown.length > 0 ? (
              <View
                className="mt-2.5 gap-1 border-t pt-2.5"
                style={{ borderTopColor: colors.line }}
              >
                {breakdown.map((row) => (
                  <View
                    key={row.label}
                    className="flex-row items-baseline justify-between"
                  >
                    <Text
                      style={{
                        color: colors.inkMuted,
                        fontSize: 12,
                        lineHeight: 16,
                      }}
                    >
                      {row.label}
                    </Text>
                    <Text
                      style={{
                        color: colors.ink,
                        fontSize: 12,
                        lineHeight: 16,
                        fontWeight: "600",
                      }}
                    >
                      {formatMoney(row.value)}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </Card>

          <SectionHeader
            title="Заказ-наряды"
            subtitle={
              orders.length > 0
                ? `${orders.length} ${plural(orders.length, "запись", "записи", "записей")}`
                : undefined
            }
          />
          {orders.length === 0 ? (
            <EmptyState
              icon={<ClipboardList size={32} color={colors.inkFaint} />}
              title="Заказ-нарядов нет"
              subtitle="За этот месяц начислений по заказ-нарядам нет"
            />
          ) : (
            <View className="gap-2">
              {orders.map((order) => (
                <OrderCard
                  key={order.order_id}
                  order={order}
                  onPress={() => openOrder(order.order_id)}
                />
              ))}
            </View>
          )}
        </View>
      ) : null}
    </Screen>
  );
}
