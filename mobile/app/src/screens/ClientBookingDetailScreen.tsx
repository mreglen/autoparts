import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import {
  cancelClientInspectionBooking,
  clientBookingAction,
  deleteClientInspectionBooking,
  fetchMyClientBooking,
  vehicleLabel,
  type ClientBooking,
} from "../api/clientAccount";
import { describeError } from "../api/errors";
import {
  Badge,
  Button,
  ConfirmDialog,
  DetailHeader,
  Screen,
  SkeletonRows,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { runAfterModalClose } from "../navigation/afterModalClose";
import { invalidateEntities } from "../offline";
import { useTheme } from "../theme/useTheme";
import { clientBookingStatusLabel, formatDayMonth } from "../utils/format";
import { AppText as Text } from "@sg/shared/components/ui";

type Props = NativeStackScreenProps<RootStackParamList, "ClientBookingDetail">;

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
        numberOfLines={3}
      >
        {value}
      </Text>
    </View>
  );
}

function statusVariant(
  status?: string | null,
): "success" | "warning" | "danger" | "neutral" {
  if (status === "confirmed") return "success";
  if (status === "cancelled" || status === "declined") return "danger";
  if (status === "new") return "warning";
  return "neutral";
}

export function ClientBookingDetailScreen({ route, navigation }: Props) {
  const { colors } = useTheme();
  const { show } = useToast();
  const { bookingId, preview } = route.params;
  const [booking, setBooking] = useState<ClientBooking | null>(preview ?? null);
  const [loading, setLoading] = useState(!preview);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<"delete" | "cancel" | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetchMyClientBooking(bookingId);
      if (r.data) setBooking(r.data);
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setLoading(false);
    }
  }, [bookingId, show]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- первичная загрузка
    void load();
  }, [load]);

  const runAction = async () => {
    const action = confirm;
    if (!action || !booking) return;
    setBusy(true);
    try {
      if (action === "delete") {
        await deleteClientInspectionBooking(booking.id);
        await invalidateEntities(["bookings"]);
        setConfirm(null);
        show("Заявка удалена", "success");
        runAfterModalClose(() => navigation.goBack());
        return;
      }
      const updated = await cancelClientInspectionBooking(booking.id);
      await invalidateEntities(["bookings"]);
      setBooking(updated);
      setConfirm(null);
      show("Запись отменена", "success");
    } catch (e) {
      show(describeError(e), "error");
      setConfirm(null);
      // Статус мог смениться на сервере (например, сервис успел
      // подтвердить заявку) — перечитываем, чтобы показать верное действие.
      void load();
    } finally {
      setBusy(false);
    }
  };

  if (loading && !booking) {
    return (
      <Screen underHeader scroll={false}>
        <SkeletonRows count={5} />
      </Screen>
    );
  }

  if (!booking) {
    return (
      <Screen underHeader>
        <Text
          className="pt-16 text-center text-base"
          style={{ color: colors.inkMuted }}
        >
          Запись не найдена
        </Text>
      </Screen>
    );
  }

  const date = formatDayMonth(booking.preferred_date);
  const time = booking.preferred_time
    ? String(booking.preferred_time).slice(0, 5)
    : "";
  const dateText = date ? (time ? `${date}, ${time}` : date) : null;
  const vehicleText =
    vehicleLabel(booking.vehicle) ||
    [booking.vehicle_make, booking.vehicle_model]
      .filter(Boolean)
      .join(" ")
      .trim() ||
    null;
  const action = clientBookingAction(booking.status);

  return (
    <Screen underHeader contentContainerStyle={{ paddingTop: 4 }}>
      <DetailHeader title="Запись на осмотр" />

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
        <View className="flex-row items-center justify-between py-2.5">
          <Text className="text-sm" style={{ color: colors.inkMuted }}>
            Статус
          </Text>
          <Badge
            title={clientBookingStatusLabel(booking.status)}
            variant={statusVariant(booking.status)}
          />
        </View>
        <Field label="Автосервис" value={booking.organization_name} />
        <Field label="Дата" value={dateText} />
        <Field label="Автомобиль" value={vehicleText} />
        <Field label="Имя" value={booking.name} />
        <Field label="Телефон" value={booking.phone} />
        <Field label="Комментарий" value={booking.notes} />
      </View>

      {action ? (
        <View className="mt-6">
          <Button
            title={action === "delete" ? "Удалить заявку" : "Отменить запись"}
            variant="danger"
            loading={busy}
            onPress={() => setConfirm(action)}
          />
          <Text
            className="mt-2 text-center"
            style={{ color: colors.inkFaint, fontSize: 11.5 }}
          >
            {action === "delete"
              ? "Заявка ещё не подтверждена — её можно удалить"
              : "Автосервис получит уведомление об отмене"}
          </Text>
        </View>
      ) : null}

      <ConfirmDialog
        visible={confirm != null}
        title={
          confirm === "delete"
            ? "Удалить заявку на осмотр?"
            : "Отменить запись на осмотр?"
        }
        message={
          confirm === "delete"
            ? "Заявка будет удалена без возможности восстановления."
            : "Запись останется в истории со статусом «Отменена»."
        }
        confirmLabel={
          busy
            ? "Подождите…"
            : confirm === "delete"
              ? "Удалить"
              : "Отменить запись"
        }
        destructive
        onConfirm={() => void runAction()}
        onCancel={() => setConfirm(null)}
      />
    </Screen>
  );
}
