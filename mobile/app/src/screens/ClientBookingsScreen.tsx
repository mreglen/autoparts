import { useCallback, useEffect, useState } from "react";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { CalendarDays, Plus } from "lucide-react-native";

import {
  cancelClientInspectionBooking,
  fetchMyClientBookings,
  vehicleLabel,
  type ClientBooking,
} from "../api/clientAccount";
import { describeError } from "../api/errors";
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  FadeSlideIn,
  IconBubble,
  ListRow,
  Screen,
  ScreenHeader,
  SearchField,
  SkeletonRows,
  StaleDataBadge,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { invalidateEntities } from "../offline";
import { useTheme } from "../theme/useTheme";
import { clientBookingStatusLabel, formatDayMonth } from "../utils/format";

function bookingTitle(b: ClientBooking): string {
  const label = vehicleLabel(b.vehicle) || b.vehicle_make || b.name || "Запись";
  return b.vehicle_make && !b.vehicle
    ? `${b.vehicle_make} ${b.vehicle_model ?? ""}`.trim()
    : label;
}

function bookingSubtitle(b: ClientBooking): string {
  const parts: string[] = [];
  const date = formatDayMonth(b.preferred_date);
  const time = b.preferred_time ? String(b.preferred_time).slice(0, 5) : "";
  if (date) parts.push(time ? `${date} ${time}` : date);
  if (b.organization_name) parts.push(b.organization_name);
  return parts.join(" · ");
}

function statusVariant(
  status?: string | null,
): "success" | "warning" | "danger" | "neutral" {
  if (status === "confirmed") return "success";
  if (status === "cancelled" || status === "declined") return "danger";
  if (status === "new") return "warning";
  return "neutral";
}

function isCancellable(b: ClientBooking): boolean {
  return b.status === "new" || b.status === "confirmed";
}

export function ClientBookingsScreen() {
  const { colors } = useTheme();
  const { show } = useToast();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [rows, setRows] = useState<ClientBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [stale, setStale] = useState<number | null>(null);
  const [cancelTarget, setCancelTarget] = useState<ClientBooking | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [query, setQuery] = useState("");

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const r = await fetchMyClientBookings();
        setRows(r.data ?? []);
        setStale(r.stale ? r.fetchedAt : null);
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
    // eslint-disable-next-line react-hooks/set-state-in-effect -- первичная загрузка
    void load();
  }, [load]);

  const doCancel = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await cancelClientInspectionBooking(cancelTarget.id);
      await invalidateEntities(["bookings"]);
      show("Запись отменена", "success");
      setCancelTarget(null);
      await load(true);
    } catch (e) {
      show(describeError(e), "error");
      setCancelTarget(null);
    } finally {
      setCancelling(false);
    }
  };

  const q = query.trim().toLowerCase();
  const visible = q
    ? rows.filter((b) =>
        `${bookingTitle(b)} ${bookingSubtitle(b)}`
          .toLowerCase()
          .includes(q),
      )
    : rows;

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
        title="Мои записи"
        subtitle="Осмотры в автосервисах"
      />
      {stale != null ? <StaleDataBadge fetchedAt={stale} /> : null}
      {rows.length > 0 ? (
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Автосервис, авто, дата"
          className="mb-2"
        />
      ) : null}
      {visible.length === 0 ? (
        <EmptyState
          icon={<CalendarDays size={26} color={colors.inkFaint} />}
          title={rows.length === 0 ? "Записей пока нет" : "Ничего не найдено"}
          subtitle={
            q
              ? "Попробуйте изменить поиск"
              : "Запишитесь на осмотр — автосервис подтвердит дату и время"
          }
        />
      ) : (
        visible.map((b, i) => (
          <FadeSlideIn key={b.id} index={i} style={{ marginTop: 8 }}>
            <ListRow
              icon={
                <IconBubble>
                  <CalendarDays size={18} color={colors.brand} />
                </IconBubble>
              }
              title={bookingTitle(b)}
              subtitle={bookingSubtitle(b)}
              trailing={
                <Badge
                  title={clientBookingStatusLabel(b.status)}
                  variant={statusVariant(b.status)}
                />
              }
              onPress={isCancellable(b) ? () => setCancelTarget(b) : undefined}
            />
          </FadeSlideIn>
        ))
      )}

      <Button
        title="Записаться на осмотр"
        onPress={() => navigation.navigate("ClientBookingNew")}
        icon={<Plus size={18} color="#fff" />}
        style={{ marginTop: 20 }}
      />

      <ConfirmDialog
        visible={cancelTarget != null}
        title="Отменить запись?"
        message={
          cancelTarget
            ? `${bookingTitle(cancelTarget)} · ${bookingSubtitle(cancelTarget)}`
            : undefined
        }
        confirmLabel={cancelling ? "Отмена…" : "Отменить запись"}
        destructive
        onConfirm={() => void doCancel()}
        onCancel={() => setCancelTarget(null)}
      />
    </Screen>
  );
}
