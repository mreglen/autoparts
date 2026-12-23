import { useCallback, useEffect, useMemo, useState } from "react";
import {
  PanResponder,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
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
import { bookingStatusLabel } from "../api/bookings";
import {
  bookingStatusColor,
  orderStatusColor,
} from "../utils/orderStatusColors";
import {
  Button,
  Chip,
  DatePill,
  EmptyState,
  Screen,
  ScreenHeader,
  SearchField,
  Sheet,
  SkeletonRows,
  StaleDataBadge,
  PressableScale,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { runAfterModalClose } from "../navigation/afterModalClose";
import { useTheme } from "../theme/useTheme";
import {
  formatWallClockTime,
  normalizeOrderStatus,
  orderStatusLabel,
  toIsoDate,
} from "../utils/format";
import { AppText as Text } from "@sg/shared/components/ui";

const WEEKDAY_SHORT = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
const WEEKDAY_FULL = [
  "Воскресенье",
  "Понедельник",
  "Вторник",
  "Среда",
  "Четверг",
  "Пятница",
  "Суббота",
];
const MONTH_GENITIVE = [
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

function itemTime(item: PlannerItem): string {
  if (item.kind === "inspection") {
    return (
      item.preferred_time?.slice(0, 5) ||
      formatWallClockTime(item.scheduled_at) ||
      "—"
    );
  }
  return formatWallClockTime(item.scheduled_at);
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

// Цвет блока в карточке зоны — по статусу, как в веб-планировщике:
// осмотр — зелёный (обработана — тёмно-зелёный), в работе — синий,
// выполнен — голубой, ожидание — янтарный, отмена/закрыт — серый.
function blockTone(colors: ReturnType<typeof useTheme>["colors"], item: PlannerItem): string {
  if (item.kind === "inspection" && !item.order_id) {
    return bookingStatusColor(colors, item.status);
  }
  return orderStatusColor(colors, item.status);
}

function itemCancelled(item: PlannerItem): boolean {
  const status = (item.status ?? "").toLowerCase();
  return item.kind === "inspection" && !item.order_id
    ? status === "cancelled"
    : normalizeOrderStatus(item.status) === "cancelled";
}

function itemStatusLabel(item: PlannerItem): string {
  if (item.kind === "inspection" && !item.order_id) {
    return bookingStatusLabel(item.status);
  }
  return item.status ? orderStatusLabel(item.status) : "";
}

function itemLabel(item: PlannerItem): string {
  const who =
    item.client_name?.split(" ")[0] ||
    (item.order_number ? `№${item.order_number}` : null) ||
    (item.kind === "inspection" ? "Осмотр" : "—");
  const car = item.vehicle?.split(" ")[0];
  return [who, car ?? ""].filter(Boolean).join(" · ");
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
  const [zoneSheet, setZoneSheet] = useState<{
    id: number | null;
    name: string;
    items: PlannerItem[];
  } | null>(null);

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
    const result: { id: number | null; name: string; items: PlannerItem[] }[] =
      [];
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
      result.push({ id: zone.id, name: zone.name, items: filtered });
    }
    if (!hasUnassigned) {
      result.push({ id: null, name: "Без рабочей зоны", items: [] });
    }
    return result;
  }, [weekData, selectedDateIso, q]);

  // Поиск идёт по всем дням загруженной недели, а не только по выбранному —
  // иначе записи с других дней «не находятся». Результаты — выпадающим
  // списком с днём недели и числом.
  const searchResults = useMemo(() => {
    if (!q || !weekData) return [];
    const found: {
      item: PlannerItem;
      date: string;
      zoneName: string;
    }[] = [];
    for (const zone of weekData.zones) {
      for (const day of zone.days) {
        for (const item of day.orders) {
          if (itemMatches(item, q)) {
            found.push({ item, date: day.date, zoneName: zone.name });
          }
        }
      }
    }
    found.sort((a, b) =>
      a.date === b.date
        ? itemTime(a.item).localeCompare(itemTime(b.item))
        : a.date.localeCompare(b.date),
    );
    return found.slice(0, 20);
  }, [weekData, q]);

  const isToday = toIsoDate(new Date()) === selectedDateIso;

  const shiftWeek = (weeks: number) => {
    const d = new Date(selectedDate);
    d.setDate(d.getDate() + weeks * 7);
    setSelectedDate(d);
  };

  // Свайпы влево/вправо по области дня — предыдущий/следующий день;
  // на границах недели selectedDate сам переносит weekStart на соседнюю.
  const swipeResponder = useMemo(
    () => PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, gs) =>
        Math.abs(gs.dx) > 24 && Math.abs(gs.dx) > Math.abs(gs.dy) * 1.5,
      onPanResponderRelease: (_, gs) => {
        if (Math.abs(gs.dx) < 60) return;
        const delta = gs.dx < 0 ? 1 : -1;
        setSelectedDate((prev) => {
          const d = new Date(prev);
          d.setDate(d.getDate() + delta);
          return d;
        });
      },
    }),
    [],
  );

  const openItem = (item: PlannerItem) => {
    if (item.kind === "inspection") {
      if (item.order_id) {
        navigation.navigate("OrderDetail", { id: item.order_id });
      } else {
        navigation.navigate("BookingDetail", { id: item.id });
      }
    } else {
      navigation.navigate("OrderDetail", { id: item.order_id ?? item.id });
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
          className=""
        />
        {q ? (
          <View
            className="mt-1.5"
            style={{
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.line,
              borderRadius: 14,
              overflow: "hidden",
            }}
          >
            {searchResults.length === 0 ? (
              <Text
                className="px-3.5 py-3"
                style={{
                  color: colors.inkMuted,
                  fontSize: 12.5,
                  lineHeight: 16,
                }}
              >
                Ничего не найдено на этой неделе
              </Text>
            ) : (
              searchResults.map(({ item, date, zoneName }, idx) => {
                const d = new Date(`${date}T00:00:00`);
                const dayLabel = `${WEEKDAY_SHORT[d.getDay()]} ${d.getDate()}.${String(d.getMonth() + 1).padStart(2, "0")}`;
                return (
                  <PressableScale
                    key={`${item.kind}-${item.id}-${date}`}
                    onPress={() => {
                      setQuery("");
                      setSelectedDate(d);
                      openItem(item);
                    }}
                    className="px-3.5 py-2.5"
                    style={
                      idx > 0
                        ? { borderTopWidth: 1, borderTopColor: colors.line }
                        : undefined
                    }
                  >
                    <View className="flex-row items-center">
                    <View className="min-w-0 flex-1">
                      <Text
                        style={{
                          color: colors.ink,
                          fontSize: 13,
                          lineHeight: 17,
                          fontWeight: "700",
                        }}
                        numberOfLines={1}
                      >
                        {itemTime(item)} {itemLabel(item)}
                      </Text>
                      <Text
                        className="mt-0.5"
                        style={{
                          color: colors.inkMuted,
                          fontSize: 11,
                          lineHeight: 14,
                        }}
                        numberOfLines={1}
                      >
                        {zoneName}
                      </Text>
                    </View>
                    <Text
                      className="ml-2"
                      style={{
                        color: colors.brand,
                        fontSize: 11.5,
                        lineHeight: 14,
                        fontWeight: "800",
                      }}
                    >
                      {dayLabel}
                    </Text>
                    </View>
                  </PressableScale>
                );
              })
            )}
          </View>
        ) : null}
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

      <View className="mt-3 flex-row items-baseline justify-between">
        <Text
          style={{
            color: colors.ink,
            fontSize: 15,
            lineHeight: 19,
            fontWeight: "800",
          }}
        >
          {WEEKDAY_FULL[selectedDate.getDay()]}, {selectedDate.getDate()}{" "}
          {MONTH_GENITIVE[selectedDate.getMonth()]}
        </Text>
        {isToday ? (
          <Text
            style={{
              color: colors.brand,
              fontSize: 11.5,
              lineHeight: 14,
              fontWeight: "700",
            }}
          >
            Сегодня
          </Text>
        ) : null}
      </View>

      <View className="flex-1" {...swipeResponder.panHandlers}>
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
            <PressableScale
              key={zone.name}
              onPress={() => setZoneSheet(zone)}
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
                          textDecorationLine: itemCancelled(item)
                            ? "line-through"
                            : "none",
                        }}
                        numberOfLines={1}
                      >
                        {itemTime(item)} {itemLabel(item)}
                      </Text>
                    </PressableScale>
                  ))}
                </View>
              )}
            </PressableScale>
          ))}
        </ScrollView>
      )}
      </View>

      <View className="pb-2 pt-2">
        <Button
          title="Добавить запись / заказ"
          onPress={() => navigation.navigate("BookingNew")}
        />
      </View>

      <Sheet
        visible={zoneSheet != null}
        title={
          zoneSheet
            ? `${zoneSheet.name} · ${WEEKDAY_SHORT[selectedDate.getDay()]} ${selectedDate.getDate()}.${String(selectedDate.getMonth() + 1).padStart(2, "0")}`
            : undefined
        }
        onClose={() => setZoneSheet(null)}
      >
        {zoneSheet && zoneSheet.items.length === 0 ? (
          <Text
            className="py-2"
            style={{ color: colors.inkMuted, fontSize: 13, lineHeight: 17 }}
          >
            На этот день в зоне ничего не назначено
          </Text>
        ) : (
          <View className="gap-1.5 pb-1">
            {zoneSheet?.items.map((item) => (
              <PressableScale
                key={`${item.kind}-${item.id}-${item.order_id ?? "b"}`}
                onPress={() => {
                  setZoneSheet(null);
                  runAfterModalClose(() => openItem(item));
                }}
                className="flex-row items-center gap-2.5 px-3 py-2.5"
                style={{
                  backgroundColor: colors.surfaceSubtle,
                  borderRadius: 12,
                }}
              >
                <View
                  className="px-2 py-1"
                  style={{
                    backgroundColor: blockTone(colors, item),
                    borderRadius: 8,
                  }}
                >
                  <Text
                    style={{
                      color: "#ffffff",
                      fontSize: 10,
                      lineHeight: 13,
                      fontWeight: "800",
                      textDecorationLine: itemCancelled(item)
                        ? "line-through"
                        : "none",
                    }}
                  >
                    {itemTime(item)}
                  </Text>
                </View>
                <View className="min-w-0 flex-1">
                  <Text
                    style={{
                      color: colors.ink,
                      fontSize: 13,
                      lineHeight: 17,
                      fontWeight: "700",
                    }}
                    numberOfLines={1}
                  >
                    {itemLabel(item)}
                  </Text>
                  <Text
                    className="mt-0.5"
                    style={{
                      color: colors.inkMuted,
                      fontSize: 11,
                      lineHeight: 14,
                    }}
                    numberOfLines={1}
                  >
                    {[
                      item.client_name,
                      item.vehicle,
                      item.order_number ? `№${item.order_number}` : null,
                      itemStatusLabel(item),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                </View>
              </PressableScale>
            ))}
          </View>
        )}
        <View className="pt-2">
          <Button
            title="Создать запись"
            variant="secondary"
            onPress={() => {
              const zoneId = zoneSheet?.id ?? undefined;
              setZoneSheet(null);
              runAfterModalClose(() =>
                navigation.navigate("BookingNew", {
                  zoneId,
                  date: selectedDateIso,
                }),
              );
            }}
          />
        </View>
      </Sheet>
    </Screen>
  );
}
