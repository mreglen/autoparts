import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { CalendarOff, ChevronLeft, ChevronRight, CloudOff } from "lucide-react-native";

import {
  fetchPlannerWeek,
  weekStartOf,
  type PlannerItem,
  type PlannerWeekResponse,
} from "../api/planner";
import { describeError } from "../api/errors";
import {
  Button,
  Chip,
  DatePill,
  EmptyState,
  Screen,
  ScreenHeader,
  SearchField,
  SkeletonRows,
  StaleDataBadge,
  PressableScale,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { formatTime, normalizeOrderStatus, toIsoDate } from "../utils/format";
import { AppText as Text } from "@sg/shared/components/ui";

const WEEKDAY_SHORT = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];

function itemTime(item: PlannerItem): string {
  if (item.kind === "inspection") {
    return item.preferred_time?.slice(0, 5) || "—";
  }
  return formatTime(item.scheduled_at);
}

function itemMatches(item: PlannerItem, q: string): boolean {
  if (!q) return true;
  const hay = [
    item.client_name,
    item.vehicle,
    item.order_number,
    item.work_zone_name,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return hay.includes(q);
}

// Цвет блока в карточке зоны по Ops-макету:
// осмотр — акцентный оранжевый, в работе — синий, выполнен — зелёный,
// ожидание/новая — янтарный, остальное — серый.
function blockTone(colors: ReturnType<typeof useTheme>["colors"], item: PlannerItem): string {
  if (item.kind === "inspection") return colors.accent;
  switch (normalizeOrderStatus(item.status)) {
    case "in_progress":
      return colors.brand;
    case "done":
    case "completed":
      return colors.success;
    case "pending":
    case "review":
      return colors.warning;
    case "cancelled":
      return colors.danger;
    default:
      return colors.inkMuted;
  }
}

function itemLabel(item: PlannerItem): string {
  const who =
    item.client_name?.split(" ")[0] ||
    (item.order_number ? `№${item.order_number}` : "—");
  const car = item.vehicle?.split(" ")[0];
  return [item.kind === "inspection" ? "Осмотр" : who, car ?? ""]
    .filter(Boolean)
    .join(" · ");
}

export function PlannerScreen() {
  const { colors } = useTheme();
  const { show } = useToast();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const [selectedDate, setSelectedDate] = useState(new Date());
  const [weekData, setWeekData] = useState<PlannerWeekResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [stale, setStale] = useState<{ fetchedAt: number } | null>(null);
  const [query, setQuery] = useState("");

  const selectedDateIso = toIsoDate(selectedDate);
  const weekStart = weekStartOf(selectedDate);

  const weekDays = useMemo(() => {
    const start = new Date(`${weekStart}T00:00:00`);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [weekStart]);

  const load = useCallback(
    async (ws: string, isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const result = await fetchPlannerWeek(ws);
        setWeekData(result.data);
        setStale(result.stale ? { fetchedAt: result.fetchedAt } : null);
      } catch (e) {
        show(describeError(e), "error");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [show],
  );

  useEffect(() => {
    const t = setTimeout(() => void load(weekStart), 0);
    return () => clearTimeout(t);
  }, [weekStart, load]);

  const q = query.trim().toLowerCase();

  const zonesForDay = useMemo(() => {
    if (!weekData) return [];
    const result: { name: string; items: PlannerItem[] }[] = [];
    let hasUnassigned = false;
    for (const zone of weekData.zones) {
      const items: PlannerItem[] = [];
      for (const day of zone.days) {
        if (day.date === selectedDateIso) {
          items.push(...day.orders);
        }
      }
      const filtered = items.filter((i) => itemMatches(i, q));
      if (zone.name === "Без рабочей зоны") hasUnassigned = true;
      result.push({ name: zone.name, items: filtered });
    }
    if (!hasUnassigned) {
      result.push({ name: "Без рабочей зоны", items: [] });
    }
    return result;
  }, [weekData, selectedDateIso, q]);

  const isToday = toIsoDate(new Date()) === selectedDateIso;

  const shiftWeek = (weeks: number) => {
    const d = new Date(selectedDate);
    d.setDate(d.getDate() + weeks * 7);
    setSelectedDate(d);
  };

  const openItem = (item: PlannerItem) => {
    if (item.kind === "inspection") {
      navigation.navigate("BookingDetail", { id: item.id });
    } else {
      navigation.navigate("OrderDetail", { id: item.id });
    }
  };

  return (
    <Screen scroll={false}>
      <ScreenHeader
        title="Планировщик"
        subtitle={`Неделя с ${weekDays[0].getDate()}.${String(weekDays[0].getMonth() + 1).padStart(2, "0")} по ${weekDays[6].getDate()}.${String(weekDays[6].getMonth() + 1).padStart(2, "0")} · рабочие зоны`}
        right={
          <View className="ml-3 mt-1 flex-row items-center gap-1">
            {stale ? <StaleDataBadge fetchedAt={stale.fetchedAt} /> : null}
            <Pressable onPress={() => shiftWeek(-1)} hitSlop={10} className="p-1">
              <ChevronLeft size={24} color={colors.ink} />
            </Pressable>
            <Pressable onPress={() => shiftWeek(1)} hitSlop={10} className="p-1">
              <ChevronRight size={24} color={colors.ink} />
            </Pressable>
          </View>
        }
      />

      <View className="mt-4">
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Клиент, авто, № заказа"
        />
      </View>

      <View className="mt-3 flex-row items-center gap-1.5">
        {weekDays.map((d) => {
          const iso = toIsoDate(d);
          return (
            <DatePill
              key={iso}
              weekday={WEEKDAY_SHORT[d.getDay()]}
              day={String(d.getDate())}
              active={iso === selectedDateIso}
              onPress={() => setSelectedDate(new Date(d))}
              style={{ flex: 1 }}
            />
          );
        })}
      </View>
      {!isToday ? (
        <View className="mt-2 self-start">
          <Chip
            title="Сегодня"
            onPress={() => setSelectedDate(new Date())}
          />
        </View>
      ) : null}

      {loading ? (
        <View className="mt-4">
          <SkeletonRows count={8} />
        </View>
      ) : !weekData ? (
        <EmptyState
          icon={<CloudOff size={36} color={colors.inkFaint} />}
          title="Не удалось загрузить"
          subtitle="Планировщик недоступен"
          actionTitle="Повторить"
          onAction={() => void load(weekStart)}
        />
      ) : zonesForDay.length === 0 ? (
        <EmptyState
          icon={<CalendarOff size={36} color={colors.inkFaint} />}
          title="Нет рабочих зон"
          subtitle="Добавьте рабочие зоны в настройках"
        />
      ) : (
        <ScrollView
          className="mt-4 flex-1"
          contentContainerStyle={{ paddingBottom: 8, gap: 8 }}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void load(weekStart, true)}
              tintColor={colors.brand}
            />
          }
        >
          {zonesForDay.map((zone) => (
            <View
              key={zone.name}
              className="px-3 py-3"
              style={{
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: 17,
              }}
            >
              <Text
                style={{
                  color: colors.ink,
                  fontSize: 12,
                  lineHeight: 15,
                  fontWeight: "800",
                }}
              >
                {zone.name}
              </Text>
              {zone.items.length === 0 ? (
                <Text
                  className="mt-2"
                  style={{
                    color: colors.inkFaint,
                    fontSize: 11.5,
                    lineHeight: 14,
                  }}
                >
                  Не назначено
                </Text>
              ) : (
                <View className="mt-2 flex-row flex-wrap gap-1.5">
                  {zone.items.map((item) => (
                    <PressableScale
                      key={`${item.kind}-${item.id}`}
                      onPress={() => openItem(item)}
                      className="px-2 py-1"
                      style={{
                        backgroundColor: blockTone(colors, item),
                        borderRadius: 8,
                      }}
                    >
                      <Text
                        style={{
                          color: "#ffffff",
                          fontSize: 9,
                          lineHeight: 12,
                          fontWeight: "800",
                        }}
                        numberOfLines={1}
                      >
                        {itemTime(item)} {itemLabel(item)}
                      </Text>
                    </PressableScale>
                  ))}
                </View>
              )}
            </View>
          ))}
        </ScrollView>
      )}

      <View className="pb-2 pt-2">
        <Button
          title="Добавить запись / заказ"
          onPress={() => navigation.navigate("BookingNew")}
        />
      </View>
    </Screen>
  );
}
