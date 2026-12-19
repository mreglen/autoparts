import { useCallback, useState } from "react";
import { View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useAppRole } from "../auth/roles";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  CalendarPlus,
  CalendarDays,
  ClipboardList,
  Wrench,
} from "lucide-react-native";

import {
  deleteGarageVehicle,
  fetchMyClientBookings,
  fetchMyRepairOrders,
  type ClientBooking,
  type ClientRepairOrder,
} from "../api/clientAccount";
import { describeError } from "../api/errors";
import {
  Badge,
  Button,
  ConfirmDialog,
  DetailHeader,
  IconBubble,
  ListRow,
  Screen,
  SectionHeader,
  useToast,
} from "../components/ui";
import {
  clientBookingStatusLabel,
  clientOrderStatusLabel,
  formatDayMonth,
} from "../utils/format";
import { invalidateEntities } from "../offline";
import type { RootStackParamList } from "../navigation/types";
import { normalizeVinForLookupOrNull } from "../utils/vehicleLookup";
import { useTheme } from "../theme/useTheme";
import { AppText as Text } from "@sg/shared/components/ui";

type Props = NativeStackScreenProps<RootStackParamList, "ClientVehicle">;

function Field({ label, value }: { label: string; value?: string | null }) {
  const { colors } = useTheme();
  if (!value) return null;
  return (
    <View className="flex-row justify-between py-2.5">
      <Text className="text-sm" style={{ color: colors.inkMuted }}>
        {label}
      </Text>
      <Text
        className="ml-4 flex-1 text-right text-sm font-medium"
        style={{ color: colors.ink }}
        numberOfLines={2}
      >
        {value}
      </Text>
    </View>
  );
}

type HistoryItem =
  | { kind: "order"; sortKey: string; order: ClientRepairOrder }
  | { kind: "booking"; sortKey: string; booking: ClientBooking };

function bookingLine(b: ClientBooking): string {
  const parts: string[] = [];
  const date = formatDayMonth(b.preferred_date);
  const time = b.preferred_time ? String(b.preferred_time).slice(0, 5) : "";
  if (date) parts.push(time ? `${date} ${time}` : date);
  if (b.organization_name) parts.push(b.organization_name);
  return parts.join(" · ") || "Запись на осмотр";
}

function bookingBadgeVariant(
  status?: string | null,
): "success" | "warning" | "danger" | "neutral" {
  if (status === "confirmed") return "success";
  if (status === "cancelled" || status === "declined") return "danger";
  if (status === "new") return "warning";
  return "neutral";
}

export function ClientVehicleScreen({ route, navigation }: Props) {
  const { colors } = useTheme();
  const { show } = useToast();
  const { vehicle } = route.params;
  const { activeRole } = useAppRole();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);

  // Перечитываем историю при каждом возврате на экран — после удаления
  // или отмены записи список должен показать актуальное состояние.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      void Promise.allSettled([
        fetchMyRepairOrders("all", vehicle.organization_id),
        fetchMyClientBookings(),
      ]).then(([ordersRes, bookingsRes]) => {
        if (cancelled) return;
        const items: HistoryItem[] = [];
        if (ordersRes.status === "fulfilled") {
          for (const o of ordersRes.value.data ?? []) {
            const vid = o.vehicle?.id ?? o.vehicle_id ?? null;
            if (vid !== vehicle.id) continue;
            items.push({
              kind: "order",
              sortKey: o.scheduled_at || o.created_at || "",
              order: o,
            });
          }
        }
        if (bookingsRes.status === "fulfilled") {
          for (const b of bookingsRes.value.data ?? []) {
            if (b.garage_vehicle_id !== vehicle.id) continue;
            items.push({
              kind: "booking",
              sortKey: b.preferred_date || b.created_at || "",
              booking: b,
            });
          }
        }
        items.sort((a, b) => (a.sortKey < b.sortKey ? 1 : -1));
        setHistory(items);
        setHistoryLoading(false);
      });
      return () => {
        cancelled = true;
      };
    }, [vehicle.id, vehicle.organization_id]),
  );

  const title =
    [vehicle.make, vehicle.model].filter(Boolean).join(" ") || "Авто";
  const lookupVin = normalizeVinForLookupOrNull(vehicle.vin);

  const doDelete = async () => {
    setDeleting(true);
    try {
      await deleteGarageVehicle(vehicle.id, vehicle.organization_id);
      await invalidateEntities(["garage-vehicles"]);
      show("Автомобиль удалён", "success");
      navigation.goBack();
    } catch (e) {
      show(describeError(e), "error");
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Screen underHeader contentContainerStyle={{ paddingTop: 4 }}>
      <DetailHeader title={title} />

      <View
        className="px-4"
        style={{
          marginTop: 10,
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 20,
        }}
      >
        <Field label="VIN" value={vehicle.vin} />
        <Field label="Госномер" value={vehicle.plate} />
        <Field label="Год" value={vehicle.year ? String(vehicle.year) : null} />
        <Field label="Цвет" value={vehicle.color} />
        <Field
          label="Пробег"
          value={vehicle.mileage_km != null ? `${vehicle.mileage_km} км` : null}
        />
        <Field label="Заметки" value={vehicle.notes} />
      </View>

      <View className="mt-6 gap-2">
        {lookupVin && activeRole === "staff" ? (
          <Button
            title="Подобрать запчасти по VIN"
            onPress={() => navigation.navigate("ClientVin", { vin: lookupVin })}
            icon={<Wrench size={18} color="#fff" />}
          />
        ) : null}
        <Button
          title="Записаться на осмотр"
          variant={
            lookupVin && activeRole === "staff" ? "secondary" : "primary"
          }
          onPress={() =>
            navigation.navigate("ClientBookingNew", {
              organizationId: vehicle.organization_id,
              vehicleId: vehicle.id,
            })
          }
          icon={
            <CalendarPlus
              size={18}
              color={
                lookupVin && activeRole === "staff" ? colors.brand : "#fff"
              }
            />
          }
        />
        <Button
          title="Редактировать"
          variant="secondary"
          onPress={() =>
            navigation.navigate("ClientVehicleForm", {
              vehicle,
              organizationId: vehicle.organization_id,
            })
          }
        />
        <Button
          title="Удалить автомобиль"
          variant="danger"
          loading={deleting}
          onPress={() => setConfirmDelete(true)}
        />
      </View>

      {historyLoading || history.length > 0 ? (
        <View className="mt-6">
          <SectionHeader title="История записей и заказ-нарядов" />
          {historyLoading ? (
            <Text className="mt-2 text-sm" style={{ color: colors.inkMuted }}>
              Загрузка…
            </Text>
          ) : (
            <View className="mt-2 gap-2">
              {history.map((item) =>
                item.kind === "order" ? (
                  <ListRow
                    key={`o-${item.order.id}`}
                    icon={
                      <IconBubble>
                        <ClipboardList size={18} color={colors.brand} />
                      </IconBubble>
                    }
                    title={
                      item.order.order_number
                        ? `Заказ-наряд №${item.order.order_number}`
                        : "Заказ-наряд"
                    }
                    subtitle={
                      formatDayMonth(item.order.scheduled_at) || undefined
                    }
                    trailing={
                      <Badge
                        title={clientOrderStatusLabel(item.order.status)}
                      />
                    }
                    onPress={() =>
                      navigation.navigate("ClientOrder", {
                        orderId: item.order.id,
                      })
                    }
                  />
                ) : (
                  <ListRow
                    key={`b-${item.booking.id}`}
                    icon={
                      <IconBubble>
                        <CalendarDays size={18} color={colors.brand} />
                      </IconBubble>
                    }
                    title="Запись на осмотр"
                    subtitle={bookingLine(item.booking)}
                    trailing={
                      <Badge
                        title={clientBookingStatusLabel(item.booking.status)}
                        variant={bookingBadgeVariant(item.booking.status)}
                      />
                    }
                    onPress={() =>
                      navigation.navigate("ClientBookingDetail", {
                        bookingId: item.booking.id,
                        preview: item.booking,
                      })
                    }
                  />
                ),
              )}
            </View>
          )}
        </View>
      ) : null}

      <ConfirmDialog
        visible={confirmDelete}
        title="Удалить автомобиль?"
        message="Если к авто привязаны заказ-наряды или записи, удаление будет отклонено."
        confirmLabel="Удалить"
        destructive
        onConfirm={() => void doDelete()}
        onCancel={() => setConfirmDelete(false)}
      />
    </Screen>
  );
}
