import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import {
  Calendar,
  ChevronRight,
  ClipboardList,
  CloudOff,
  Coins,
  Plus,
} from "lucide-react-native";

import { cachedGet, type CachedResult } from "../offline";
import { ApiError, describeError } from "../api/errors";
import {
  Badge,
  EmptyState,
  IconBubble,
  Screen,
  ScreenHeader,
  SectionHeader,
  SkeletonRows,
  StaleDataBadge,
  StatCard,
  PressableScale,
} from "../components/ui";
import { NotificationsBell } from "../components/NotificationsBell";
import {
  formatMoney,
  formatTime,
  orderStatusLabel,
  plural,
} from "../utils/format";
import { useTheme } from "../theme/useTheme";
import { AppText as Text } from "@sg/shared/components/ui";

interface PayrollBlock {
  year: number;
  month: number;
  total: number;
  completed_orders: number;
}

interface TodayItem {
  id: number;
  kind: "order" | "inspection";
  order_number?: string | null;
  client_name?: string | null;
  client_phone?: string | null;
  vehicle?: string | null;
  status?: string | null;
  scheduled_at?: string | null;
  work_zone_name?: string | null;
  notes?: string | null;
}

interface DashboardSummary {
  level?: string | null;
  active_orders?: number | null;
  in_progress_orders?: number | null;
  review_orders?: number | null;
  new_bookings?: number | null;
  debt_total?: number | null;
  debtors_count?: number | null;
  revenue_30d?: number | null;
  payroll_month?: PayrollBlock | null;
  today?: TodayItem[];
}

const WEEKDAYS = [
  "Воскресенье",
  "Понедельник",
  "Вторник",
  "Среда",
  "Четверг",
  "Пятница",
  "Суббота",
];
const MONTHS = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];

function todaySubtitle(): string {
  const d = new Date();
  return `${WEEKDAYS[d.getDay()]} · ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

function statusBadgeVariant(
  status: string | null | undefined,
): "success" | "warning" | "danger" | "brand" | "neutral" {
  switch (status) {
    case "done":
    case "completed":
    case "paid":
      return "success";
    case "in_progress":
      return "brand";
    case "review":
    case "new":
    case "waiting_parts":
      return "warning";
    case "debt":
    case "cancelled":
      return "danger";
    default:
      return "neutral";
  }
}

export function TodayScreen() {
  const { colors } = useTheme();
  const navigation = useNavigation<any>();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [stale, setStale] = useState<CachedResult<DashboardSummary> | null>(
    null,
  );

  const load = useCallback(async () => {
    try {
      const result = await cachedGet<DashboardSummary>(
        "/autoservice/dashboard/summary",
      );
      setSummary(result.data);
      setStale(result.fromCache ? result : null);
      setError("");
    } catch (e) {
      if (e instanceof ApiError && e.kind === "http") {
        setError(describeError(e));
      } else {
        setError("Нет соединения и нет сохранённых данных");
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- первичная загрузка данных экрана
    void load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
  }, [load]);

  const todayItems = summary?.today ?? [];
  const payroll = summary?.payroll_month ?? null;
  const debtTotal = Number(summary?.debt_total) || 0;
  const reviewOrders = summary?.review_orders ?? 0;
  const newBookings = summary?.new_bookings ?? 0;

  const handleItemPress = (item: TodayItem) => {
    if (item.kind === "inspection") {
      navigation.navigate("BookingDetail", { id: item.id });
    } else {
      navigation.navigate("OrderDetail", { id: item.id });
    }
  };

  return (
    <Screen onRefresh={onRefresh} refreshing={refreshing}>
      <ScreenHeader
        title="Сегодня"
        subtitle={
          summary?.level === "own"
            ? `${todaySubtitle()} · мои заказы`
            : todaySubtitle()
        }
        right={
          <View className="ml-3 mt-1 flex-row items-center gap-2">
            {stale ? <StaleDataBadge fetchedAt={stale.fetchedAt} /> : null}
            <NotificationsBell />
          </View>
        }
      />

      {loading ? (
        <View className="mt-6">
          <SkeletonRows count={4} />
        </View>
      ) : error && !summary ? (
        <EmptyState
          icon={<CloudOff size={36} color={colors.inkFaint} />}
          title="Нет данных"
          subtitle={error}
          actionTitle="Повторить"
          onAction={() => {
            setLoading(true);
            void load();
          }}
        />
      ) : summary ? (
        <View className="mt-5 gap-2.5">
          <View className="flex-row gap-2">
            <StatCard
              value={String(todayItems.length)}
              label="записей"
              tone="brand"
              style={{ flex: 1 }}
            />
            <StatCard
              value={String(summary.in_progress_orders ?? 0)}
              label="в работе"
              tone="warning"
              style={{ flex: 1 }}
            />
            <StatCard
              value={formatMoney(debtTotal)}
              label="долг"
              tone={debtTotal > 0 ? "danger" : "ink"}
              style={{ flex: 1 }}
            />
          </View>

          {reviewOrders > 0 || newBookings > 0 ? (
            <PressableScale
              onPress={() =>
                navigation.navigate(reviewOrders > 0 ? "Orders" : "Bookings")
              }
              className="flex-row items-center justify-between px-4 py-3.5"
              style={{
                backgroundColor: "#fef3c7",
                borderRadius: 17,
              }}
            >
              <View className="min-w-0 flex-1">
                <Text
                  style={{
                    color: colors.warning,
                    fontSize: 15,
                    lineHeight: 20,
                    fontWeight: "800",
                  }}
                >
                  {reviewOrders > 0
                    ? `${reviewOrders} ${plural(reviewOrders, "заказ", "заказа", "заказов")} на проверке`
                    : `${newBookings} ${plural(newBookings, "новая запись", "новые записи", "новых записей")}`}
                </Text>
                <Text
                  className="mt-0.5"
                  style={{ color: colors.ink, fontSize: 12, lineHeight: 15 }}
                >
                  {debtTotal > 0
                    ? `Общий долг: ${formatMoney(debtTotal)}`
                    : "Требуют внимания"}
                </Text>
              </View>
              <Text
                style={{
                  color: colors.warning,
                  fontSize: 11,
                  lineHeight: 14,
                  fontWeight: "800",
                  marginLeft: 12,
                }}
              >
                Открыть
              </Text>
            </PressableScale>
          ) : null}

          {payroll ? (
            <PressableScale
              className="flex-row items-center px-3 py-3"
              style={{
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: 17,
                minHeight: 64,
              }}
            >
              <IconBubble size={40}>
                <Coins size={20} color={colors.brand} />
              </IconBubble>
              <View className="ml-3 min-w-0 flex-1">
                <Text
                  style={{
                    color: colors.ink,
                    fontSize: 14.5,
                    lineHeight: 18,
                    fontWeight: "700",
                  }}
                >
                  Моя зарплата · {formatMoney(payroll.total)}
                </Text>
                <Text
                  className="mt-0.5"
                  style={{
                    color: colors.inkMuted,
                    fontSize: 11.5,
                    lineHeight: 14,
                  }}
                  numberOfLines={1}
                >
                  Начислено за {payroll.month}.{payroll.year} ·{" "}
                  {payroll.completed_orders}{" "}
                  {plural(
                    payroll.completed_orders,
                    "заказ",
                    "заказа",
                    "заказов",
                  )}
                </Text>
              </View>
            </PressableScale>
          ) : null}

          <View>
            <SectionHeader title="Лента дня" />
            {todayItems.length === 0 ? (
              <EmptyState
                icon={<Calendar size={32} color={colors.inkFaint} />}
                title="Записей нет"
                subtitle="На сегодня ничего не запланировано"
              />
            ) : (
              <View className="gap-2">
                {todayItems.map((item) => (
                  <PressableScale
                    key={`${item.kind}-${item.id}`}
                    onPress={() => handleItemPress(item)}
                    className="flex-row items-center px-3 py-3"
                    style={{
                      backgroundColor: colors.surface,
                      borderWidth: 1,
                      borderColor: colors.line,
                      borderRadius: 17,
                      minHeight: 68,
                    }}
                  >
                    <IconBubble size={40}>
                      {item.kind === "inspection" ? (
                        <Calendar size={20} color={colors.brand} />
                      ) : (
                        <ClipboardList size={20} color={colors.brand} />
                      )}
                    </IconBubble>
                    <View className="ml-3 min-w-0 flex-1">
                      <View className="flex-row items-center gap-2">
                        <Text
                          style={{
                            color: colors.ink,
                            fontSize: 14.5,
                            lineHeight: 18,
                            fontWeight: "700",
                          }}
                          numberOfLines={1}
                        >
                          {formatTime(item.scheduled_at) || "—"} ·{" "}
                          {item.client_name || "—"}
                        </Text>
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
                        {item.kind === "inspection"
                          ? "Осмотр"
                          : `Заказ-наряд №${item.order_number ?? "—"}`}
                        {item.vehicle ? ` · ${item.vehicle}` : ""}
                        {item.work_zone_name ? ` · ${item.work_zone_name}` : ""}
                      </Text>
                    </View>
                    <Badge
                      title={orderStatusLabel(item.status)}
                      variant={statusBadgeVariant(item.status)}
                      style={{ marginLeft: 8 }}
                    />
                    <ChevronRight
                      size={18}
                      color={colors.inkMuted}
                      style={{ marginLeft: 6 }}
                    />
                  </PressableScale>
                ))}
              </View>
            )}
          </View>

          <View>
            <SectionHeader title="Быстрые действия" />
            <View className="flex-row gap-2">
              {(
                [
                  { label: "Запись", route: "BookingNew" },
                  { label: "Заказ", route: "OrderForm" },
                  { label: "Оплата", route: "Finance" },
                ] as const
              ).map((q) => (
                <PressableScale
                  key={q.label}
                  onPress={() => navigation.navigate(q.route)}
                  className="flex-1 flex-row items-center justify-center gap-1.5"
                  style={{
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.line,
                    borderRadius: 15,
                    height: 54,
                  }}
                >
                  <Plus size={16} color={colors.brand} />
                  <Text
                    style={{
                      color: colors.brand,
                      fontSize: 12,
                      lineHeight: 15,
                      fontWeight: "800",
                    }}
                  >
                    {q.label}
                  </Text>
                </PressableScale>
              ))}
            </View>
          </View>
        </View>
      ) : null}
    </Screen>
  );
}
