import { useCallback, useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import {
  Calendar,
  CalendarPlus,
  ChevronRight,
  CloudOff,
  Coins,
  Plus,
  UserPlus,
} from "lucide-react-native";

import { cachedGet, type CachedResult } from "../offline";
import { ApiError, describeError } from "../api/errors";
import { canAccessSection } from "../auth/access";
import { usePermissionCodes } from "../auth/permissions";
import { useSession } from "../auth/session";
import {
  Badge,
  EmptyState,
  HeroCard,
  Screen,
  ScreenHeader,
  SectionHeader,
  SkeletonRows,
  StaleDataBadge,
  PressableScale,
} from "../components/ui";
import { NotificationsBell } from "../components/NotificationsBell";
import {
  formatMoney,
  formatWallClockTime,
  greetingByHour,
  orderStatusLabel,
  plural,
} from "../utils/format";
import { useTheme } from "../theme/useTheme";
import { MONTH_NAMES } from "../widgets/model";
import { AppText as Text } from "@sg/shared/components/ui";

interface PayrollBlock {
  year: number;
  month: number;
  total: number;
  completed_orders: number;
}

interface DashboardEmployee {
  display_name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  position?: string | null;
  is_executor?: boolean;
  work_zone_names?: string[];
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
  scheduled_end_at?: string | null;
  preferred_time?: string | null;
  vehicle_make?: string | null;
  vehicle_model?: string | null;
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
  employee?: DashboardEmployee | null;
  my_active_orders?: number | null;
  my_in_progress_orders?: number | null;
  my_completed_today?: number | null;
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
    case "confirmed":
    case "processed":
      return "success";
    case "in_progress":
      return "brand";
    case "review":
    case "new":
    case "pending":
    case "waiting_parts":
      return "warning";
    case "debt":
    case "cancelled":
      return "danger";
    default:
      return "neutral";
  }
}

function initials(user: {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
}): string {
  if (user.firstName || user.lastName) {
    return `${user.firstName?.[0] ?? ""}${user.lastName?.[0] ?? ""}`.toUpperCase();
  }
  const source = user.email?.split("@")[0] ?? "";
  const parts = source.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return source.slice(0, 2).toUpperCase() || "—";
}

function itemTimeLabel(item: TodayItem): string {
  if (item.kind === "inspection") {
    return (
      item.preferred_time?.slice(0, 5) ||
      formatWallClockTime(item.scheduled_at) ||
      "—"
    );
  }
  const start = formatWallClockTime(item.scheduled_at);
  const end = formatWallClockTime(item.scheduled_end_at);
  if (start && end) return `${start}–${end}`;
  return start || "—";
}

function itemVehicleLabel(item: TodayItem): string {
  if (item.vehicle && item.vehicle !== "—") return item.vehicle;
  return [item.vehicle_make, item.vehicle_model].filter(Boolean).join(" ");
}

function HeroStat({ value, label }: { value: string; label: string }) {
  return (
    <View
      className="flex-1 px-2.5 py-2"
      style={{
        borderRadius: 14,
        backgroundColor: "rgba(255,255,255,0.14)",
        minWidth: 88,
      }}
    >
      <Text
        style={{
          color: "#ffffff",
          fontSize: 17,
          lineHeight: 21,
          fontWeight: "800",
        }}
        numberOfLines={1}
      >
        {value}
      </Text>
      <Text
        className="mt-0.5"
        style={{ color: "#d8ecff", fontSize: 10.5, lineHeight: 13 }}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
}

function AttentionTile({
  label,
  value,
  hint,
  tone,
  onPress,
}: {
  label: string;
  value: string;
  hint: string;
  tone: "warning" | "danger" | "brand" | "success";
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const toneColor =
    tone === "danger"
      ? colors.danger
      : tone === "success"
        ? colors.success
        : tone === "brand"
          ? colors.brand
          : colors.warning;
  return (
    <PressableScale onPress={onPress} style={{ width: "48.5%" }}>
      <View
        className="px-3.5 py-3"
        style={{
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 18,
          minHeight: 92,
        }}
      >
        <View
          className="h-1.5 w-8 rounded-full"
          style={{ backgroundColor: toneColor }}
        />
        <Text
          className="mt-2"
          style={{
            color: toneColor,
            fontSize: 19,
            lineHeight: 24,
            fontWeight: "800",
          }}
          numberOfLines={1}
        >
          {value}
        </Text>
        <Text
          style={{
            color: colors.ink,
            fontSize: 12.5,
            lineHeight: 16,
            fontWeight: "700",
          }}
          numberOfLines={1}
        >
          {label}
        </Text>
        <Text
          className="mt-0.5"
          style={{ color: colors.inkMuted, fontSize: 10.5, lineHeight: 13 }}
          numberOfLines={1}
        >
          {hint}
        </Text>
      </View>
    </PressableScale>
  );
}

function QuickCreateButton({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: React.ReactNode;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <PressableScale onPress={onPress} style={{ flex: 1 }}>
      <View
        className="flex-row items-center justify-center gap-1.5"
        style={{
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 16,
          height: 54,
        }}
      >
        {icon}
        <Text
          style={{
            color: colors.brand,
            fontSize: 12,
            lineHeight: 15,
            fontWeight: "800",
          }}
        >
          {label}
        </Text>
      </View>
    </PressableScale>
  );
}

export function TodayScreen() {
  const { colors } = useTheme();
  const navigation = useNavigation<any>();
  const { user } = useSession();
  const permissionCodes = usePermissionCodes();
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
        "/autoservice/dashboard/summary?personal=1",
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

  const canOrders = canAccessSection(user, permissionCodes, "orders");
  const canInspections = canAccessSection(user, permissionCodes, "inspections");
  const canClients = canAccessSection(user, permissionCodes, "clients");
  const canFinance = canAccessSection(user, permissionCodes, "finance");

  const todayItems = summary?.today ?? [];
  const payroll = summary?.payroll_month ?? null;
  const employee = summary?.employee ?? null;
  const debtTotal = Number(summary?.debt_total) || 0;
  const reviewOrders = summary?.review_orders ?? 0;
  const newBookings = summary?.new_bookings ?? 0;
  const isOwnLevel = summary?.level === "own";

  const firstName =
    employee?.first_name || user?.firstName || user?.email?.split("@")[0] || "";
  const employeeName =
    employee?.display_name ||
    [user?.lastName, user?.firstName].filter(Boolean).join(" ") ||
    user?.email ||
    "Сотрудник";
  const roleLabel =
    employee?.position ||
    (user?.isDirector
      ? "Директор"
      : user?.isAdmin
        ? "Администратор"
        : user?.isSeller
          ? "Руководитель"
          : employee?.is_executor
            ? "Исполнитель работ"
            : "Сотрудник");

  const activeCount = summary?.my_active_orders ?? summary?.active_orders ?? 0;
  const progressCount =
    summary?.my_in_progress_orders ?? summary?.in_progress_orders ?? 0;
  const completedToday = summary?.my_completed_today ?? 0;
  const personalOrders = summary?.my_active_orders != null;

  const attentionTiles = useMemo(() => {
    if (!summary) return [];
    const tiles: {
      key: string;
      label: string;
      value: string;
      hint: string;
      tone: "warning" | "danger" | "brand" | "success";
      route: string;
    }[] = [];
    if (canOrders && reviewOrders > 0) {
      tiles.push({
        key: "review",
        label: "На проверке",
        value: String(reviewOrders),
        hint: plural(reviewOrders, "заявка ждёт", "заявки ждут", "заявок ждут"),
        tone: "warning",
        route: "Orders",
      });
    }
    if (canInspections && newBookings > 0) {
      tiles.push({
        key: "bookings",
        label: "Новые записи",
        value: String(newBookings),
        hint: "Требуют подтверждения",
        tone: "warning",
        route: "Bookings",
      });
    }
    if ((canFinance || canClients) && debtTotal > 0) {
      tiles.push({
        key: "debt",
        label: "Дебит клиентов",
        value: formatMoney(debtTotal),
        hint: `${summary.debtors_count ?? 0} ${plural(summary.debtors_count ?? 0, "клиент", "клиента", "клиентов")}`,
        tone: "danger",
        route: canFinance ? "Finance" : "Clients",
      });
    }
    if (canFinance && summary.revenue_30d != null) {
      tiles.push({
        key: "revenue",
        label: "Выручка 30 дней",
        value: formatMoney(summary.revenue_30d),
        hint: "Платежи по заказ-нарядам",
        tone: "success",
        route: "Finance",
      });
    }
    return tiles;
  }, [
    summary,
    canOrders,
    canInspections,
    canFinance,
    canClients,
    reviewOrders,
    newBookings,
    debtTotal,
  ]);

  const quickCreateActions = useMemo(() => {
    const actions: {
      key: string;
      label: string;
      route: string;
      icon: React.ReactNode;
    }[] = [];
    if (canOrders) {
      actions.push({
        key: "order",
        label: "Заказ",
        route: "OrderForm",
        icon: <Plus size={16} color={colors.brand} />,
      });
    }
    if (canInspections) {
      actions.push({
        key: "booking",
        label: "Запись",
        route: "BookingNew",
        icon: <CalendarPlus size={16} color={colors.brand} />,
      });
    }
    if (canClients) {
      actions.push({
        key: "client",
        label: "Клиент",
        route: "Clients",
        icon: <UserPlus size={16} color={colors.brand} />,
      });
    }
    return actions;
  }, [canOrders, canInspections, canClients, colors.brand]);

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
        title={`${greetingByHour(new Date().getHours())}${firstName ? `, ${firstName}` : ""}`}
        subtitle={`${todaySubtitle()}${user?.organizationName ? ` · ${user.organizationName}` : ""}`}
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
          <HeroCard>
            <View className="flex-row items-start justify-between">
              <View className="min-w-0 flex-1">
                <Text
                  style={{
                    color: "#d8ecff",
                    fontSize: 11.5,
                    lineHeight: 15,
                    fontWeight: "700",
                  }}
                >
                  Моя смена
                </Text>
                <Text
                  className="mt-1"
                  style={{
                    color: "#ffffff",
                    fontSize: 20,
                    lineHeight: 25,
                    fontWeight: "800",
                  }}
                  numberOfLines={2}
                >
                  {employeeName}
                </Text>
                <Text
                  className="mt-0.5"
                  style={{ color: "#d8ecff", fontSize: 12, lineHeight: 16 }}
                  numberOfLines={1}
                >
                  {roleLabel}
                  {user?.organizationName ? ` · ${user.organizationName}` : ""}
                </Text>
              </View>
              <View
                className="ml-3 h-12 w-12 items-center justify-center rounded-full"
                style={{ backgroundColor: "rgba(255,255,255,0.18)" }}
              >
                <Text
                  style={{
                    color: "#ffffff",
                    fontSize: 15,
                    lineHeight: 19,
                    fontWeight: "800",
                  }}
                >
                  {initials(user ?? {})}
                </Text>
              </View>
            </View>

            {employee?.work_zone_names?.length ? (
              <View className="mt-3 flex-row flex-wrap gap-1.5">
                {employee.work_zone_names.slice(0, 3).map((zone) => (
                  <View
                    key={zone}
                    className="rounded-full px-2.5 py-1"
                    style={{ backgroundColor: "rgba(255,255,255,0.15)" }}
                  >
                    <Text
                      style={{
                        color: "#ffffff",
                        fontSize: 10.5,
                        lineHeight: 13,
                        fontWeight: "700",
                      }}
                    >
                      {zone}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            {canOrders || employee?.is_executor ? (
              <View className="mt-4 flex-row gap-2">
                <HeroStat
                  value={String(activeCount)}
                  label={personalOrders ? "мои активные" : "активные"}
                />
                <HeroStat value={String(progressCount)} label="в работе" />
                <HeroStat
                  value={String(completedToday)}
                  label="сделано сегодня"
                />
              </View>
            ) : null}

            {payroll ? (
              <PressableScale
                onPress={() =>
                  navigation.navigate("MyPayroll", {
                    year: payroll.year,
                    month: payroll.month,
                  })
                }
                accessibilityRole="button"
                accessibilityLabel="Зарплата месяца, открыть заказ-наряды"
              >
                <View
                  className="mt-3 flex-row items-center rounded-2xl px-3 py-2.5"
                  style={{ backgroundColor: "rgba(255,255,255,0.14)" }}
                >
                  <Coins size={18} color="#ffffff" />
                  <View className="ml-2.5 min-w-0 flex-1">
                    <Text
                      style={{
                        color: "#ffffff",
                        fontSize: 13.5,
                        lineHeight: 17,
                        fontWeight: "800",
                      }}
                    >
                      Зарплата месяца · {formatMoney(payroll.total)}
                    </Text>
                    <Text
                      style={{
                        color: "#d8ecff",
                        fontSize: 10.5,
                        lineHeight: 13,
                      }}
                    >
                      {payroll.completed_orders}{" "}
                      {plural(
                        payroll.completed_orders,
                        "закрытый заказ",
                        "закрытых заказа",
                        "закрытых заказов",
                      )}{" "}
                      за{" "}
                      {MONTH_NAMES[payroll.month - 1]?.toLowerCase() ??
                        payroll.month}
                    </Text>
                  </View>
                  <ChevronRight size={18} color="#d8ecff" />
                </View>
              </PressableScale>
            ) : null}
          </HeroCard>

          {quickCreateActions.length > 0 ? (
            <View className="flex-row gap-2">
              {quickCreateActions.map((action) => (
                <QuickCreateButton
                  key={action.key}
                  label={action.label}
                  icon={action.icon}
                  onPress={() => navigation.navigate(action.route)}
                />
              ))}
            </View>
          ) : null}

          {attentionTiles.length > 0 ? (
            <View>
              <SectionHeader title="Требует внимания" />
              <View className="flex-row flex-wrap gap-2">
                {attentionTiles.map((tile) => (
                  <AttentionTile
                    key={tile.key}
                    label={tile.label}
                    value={tile.value}
                    hint={tile.hint}
                    tone={tile.tone}
                    onPress={() => navigation.navigate(tile.route)}
                  />
                ))}
              </View>
            </View>
          ) : null}

          <View>
            <SectionHeader
              title={isOwnLevel ? "Мои заказы сегодня" : "Лента дня"}
              subtitle={
                todayItems.length > 0
                  ? `${todayItems.length} ${plural(todayItems.length, "запись", "записи", "записей")}`
                  : undefined
              }
            />
            {todayItems.length === 0 ? (
              <EmptyState
                icon={<Calendar size={32} color={colors.inkFaint} />}
                title={isOwnLevel ? "У вас записей нет" : "Записей нет"}
                subtitle={
                  isOwnLevel
                    ? "На сегодня вам ничего не назначено"
                    : "На сегодня ничего не запланировано"
                }
              />
            ) : (
              <View className="gap-2">
                {todayItems.map((item) => {
                  const vehicle = itemVehicleLabel(item);
                  return (
                    <PressableScale
                      key={`${item.kind}-${item.id}`}
                      onPress={() => handleItemPress(item)}
                    >
                      <View
                        className="flex-row items-center px-3 py-3"
                        style={{
                          backgroundColor: colors.surface,
                          borderWidth: 1,
                          borderColor: colors.line,
                          borderRadius: 18,
                          minHeight: 72,
                        }}
                      >
                        <View
                          className="items-center justify-center px-2"
                          style={{
                            minWidth: 58,
                            height: 42,
                            borderRadius: 13,
                            backgroundColor:
                              item.kind === "inspection"
                                ? colors.successSoft
                                : colors.brandSoft,
                          }}
                        >
                          <Text
                            style={{
                              color:
                                item.kind === "inspection"
                                  ? colors.success
                                  : colors.brand,
                              fontSize: 11.5,
                              lineHeight: 15,
                              fontWeight: "800",
                            }}
                            numberOfLines={1}
                          >
                            {itemTimeLabel(item)}
                          </Text>
                        </View>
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
                            {item.kind === "inspection"
                              ? item.client_name || "Осмотр"
                              : vehicle || item.client_name || "Заказ-наряд"}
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
                            {item.kind === "inspection"
                              ? `Осмотр${item.client_phone ? ` · ${item.client_phone}` : ""}`
                              : `№${item.order_number ?? "—"}${item.client_name ? ` · ${item.client_name}` : ""}`}
                            {item.work_zone_name
                              ? ` · ${item.work_zone_name}`
                              : ""}
                          </Text>
                        </View>
                        <Badge
                          title={
                            item.kind === "inspection"
                              ? "Осмотр"
                              : orderStatusLabel(item.status)
                          }
                          variant={statusBadgeVariant(item.status)}
                          style={{ marginLeft: 8 }}
                        />
                        <ChevronRight
                          size={18}
                          color={colors.inkMuted}
                          style={{ marginLeft: 6 }}
                        />
                      </View>
                    </PressableScale>
                  );
                })}
              </View>
            )}
          </View>
        </View>
      ) : null}
    </Screen>
  );
}
