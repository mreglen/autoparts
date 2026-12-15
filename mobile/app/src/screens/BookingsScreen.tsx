import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  ChevronRight,
  CloudOff,
  Plus,
} from "lucide-react-native";

import {
  BOOKING_STATUS_LABELS,
  fetchBookings,
  type BookingStatus,
  type InspectionBooking,
} from "../api/bookings";
import { ApiError } from "../api/errors";
import {
  Badge,
  Button,
  Chip,
  EmptyState,
  IconBubble,
  Screen,
  ScreenHeader,
  SearchField,
  SkeletonRows,
  StaleDataBadge,
  PressableScale,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { formatDayMonth } from "../utils/format";
import { AppText as Text } from "@sg/shared/components/ui";

const FILTERS: { key: BookingStatus | "all"; label: string }[] = [
  { key: "all", label: "Все" },
  { key: "new", label: "Новые" },
  { key: "confirmed", label: "Подтверждены" },
  { key: "processed", label: "Обработаны" },
  { key: "cancelled", label: "Отменены" },
];

type SortKey = "created_at" | "preferred_date";

function statusBadgeVariant(
  status?: string | null,
): "success" | "warning" | "danger" | "brand" | "neutral" {
  switch (status) {
    case "new":
      return "warning";
    case "confirmed":
      return "success";
    case "processed":
      return "brand";
    case "cancelled":
      return "danger";
    default:
      return "neutral";
  }
}

export function BookingsScreen() {
  const { colors } = useTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [items, setItems] = useState<InspectionBooking[] | null>(null);
  const [filter, setFilter] = useState<BookingStatus | "all">("all");
  const [sortBy, setSortBy] = useState<SortKey>("created_at");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [staleAt, setStaleAt] = useState<number | null>(null);
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    try {
      const result = await fetchBookings({
        status: filter === "all" ? undefined : filter,
        sort_by: sortBy,
        sort_dir: sortDir,
      });
      setItems(result.data);
      setStaleAt(result.fromCache ? result.fetchedAt : null);
      setError("");
    } catch (e) {
      setError(
        e instanceof ApiError ? e.message : "Не удалось загрузить записи",
      );
      setItems((prev) => prev ?? []);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [filter, sortBy, sortDir]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- первичная загрузка и смена фильтров
    void load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
  }, [load]);

  const q = query.trim().toLowerCase();
  const visible = q
    ? (items ?? []).filter((b) =>
        [
          b.name,
          b.phone,
          b.vehicle_make,
          b.vehicle_model,
          b.vehicle?.make,
          b.vehicle?.model,
          b.vehicle?.plate,
          b.notes,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(q),
      )
    : (items ?? []);

  return (
    <Screen scroll={false}>
      <ScreenHeader
        title="Записи и осмотры"
        subtitle="Заявки клиентов и внутренние записи"
        right={
          <View className="ml-3 mt-1 flex-row items-center gap-2">
            {staleAt ? <StaleDataBadge fetchedAt={staleAt} /> : null}
            <Pressable
              onPress={() => navigation.navigate("BookingNew")}
              accessibilityLabel="Новая запись"
              hitSlop={10}
              className="p-1"
            >
              <Plus size={26} color={colors.ink} />
            </Pressable>
          </View>
        }
      />

      <View className="mt-4">
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Клиент, телефон, авто"
        />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="mt-3 grow-0"
        contentContainerStyle={{ gap: 8, alignItems: "center" }}
      >
        {FILTERS.map((f) => (
          <Chip
            key={f.key}
            title={f.label}
            active={filter === f.key}
            onPress={() => setFilter(f.key)}
          />
        ))}
        {filter !== "all" ||
        sortBy !== "created_at" ||
        sortDir !== "desc" ? (
          <Chip
            title="Сбросить"
            onPress={() => {
              setFilter("all");
              setSortBy("created_at");
              setSortDir("desc");
            }}
          />
        ) : null}
      </ScrollView>

      <View className="mb-3 mt-2 flex-row items-center gap-2">
        {(["created_at", "preferred_date"] as const).map((key) => {
          const label = key === "preferred_date" ? "Дата записи" : "Создана";
          const active = sortBy === key;
          return (
            <Pressable
              key={key}
              onPress={() => {
                if (active) {
                  setSortDir((d) => (d === "asc" ? "desc" : "asc"));
                } else {
                  setSortBy(key);
                  setSortDir(key === "preferred_date" ? "asc" : "desc");
                }
              }}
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
                sortDir === "asc" ? (
                  <ArrowUp size={12} color={colors.brand} />
                ) : (
                  <ArrowDown size={12} color={colors.brand} />
                )
              ) : null}
            </Pressable>
          );
        })}
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 24 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={colors.brand}
          />
        }
      >
        {loading ? (
          <SkeletonRows count={6} />
        ) : error && (!items || items.length === 0) ? (
          <EmptyState
            icon={<CloudOff size={36} color={colors.inkFaint} />}
            title="Не удалось загрузить"
            subtitle={error}
            actionTitle="Повторить"
            onAction={() => void load()}
          />
        ) : !items || items.length === 0 ? (
          <EmptyState
            icon={<Calendar size={36} color={colors.inkFaint} />}
            title="Записей нет"
            subtitle="Новые заявки появятся здесь"
          />
        ) : visible.length === 0 ? (
          <EmptyState
            icon={<Calendar size={36} color={colors.inkFaint} />}
            title="Ничего не найдено"
            subtitle="Попробуйте изменить поисковый запрос"
          />
        ) : (
          <View className="gap-2">
            {visible.map((item) => (
              <PressableScale
                key={item.id}
                onPress={() =>
                  navigation.navigate("BookingDetail", { id: item.id })
                }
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
                  <Calendar size={20} color={colors.brand} />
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
                    {item.name}
                    {" · "}
                    {formatDayMonth(item.preferred_date)}
                    {item.preferred_time
                      ? ` ${String(item.preferred_time).slice(0, 5)}`
                      : ""}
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
                    {item.phone && !item.phone.startsWith("__no_phone_") ? `${item.phone} · ` : ""}
                    {item.vehicle_make || item.vehicle_model
                      ? [item.vehicle_make, item.vehicle_model]
                          .filter(Boolean)
                          .join(" ")
                      : item.vehicle
                        ? `${item.vehicle.make ?? ""} ${item.vehicle.model ?? ""}`.trim() ||
                          "марка/модель вручную"
                        : "марка/модель вручную"}
                  </Text>
                </View>
                <Badge
                  title={BOOKING_STATUS_LABELS[item.status] ?? item.status}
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
      </ScrollView>

      <View className="pb-2 pt-2">
        <Button
          title="Новая запись"
          onPress={() => navigation.navigate("BookingNew")}
        />
      </View>
    </Screen>
  );
}
