import { useCallback, useState } from "react";
import { Linking, Pressable, View } from "react-native";
import {
  CheckCircle2,
  ChevronRight,
  MessageCircle,
  Pencil,
  Phone,
  Wrench,
  XCircle,
} from "lucide-react-native";
import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import {
  BOOKING_SOURCE_LABELS,
  bookingStatusLabel,
  bookingVehicleLabel,
  fetchBookings,
  patchBooking,
  sendBookingSms,
  type InspectionBooking,
} from "../api/bookings";
import { openAutoserviceClientChat } from "../api/chats";
import { canAccessSection, PERM, hasPermission } from "../auth/access";
import { usePermissionCodes } from "../auth/permissions";
import { useSession } from "../auth/session";
import { describeError } from "../api/errors";
import {
  Badge,
  Button,
  ConfirmDialog,
  DetailHeader,
  EmptyState,
  Screen,
  Sheet,
  SkeletonRows,
  StaleDataBadge,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { runAfterModalClose } from "../navigation/afterModalClose";
import { useTheme } from "../theme/useTheme";
import { radius } from "../theme/tokens";
import { formatDayMonth } from "../utils/format";
import { AppText as Text } from "@sg/shared/components/ui";

type Props = NativeStackScreenProps<RootStackParamList, "BookingDetail">;

const NEXT_ACTIONS: { status: string; label: string }[] = [
  { status: "confirmed", label: "Подтвердить" },
  { status: "processed", label: "Отметить обработанной" },
  { status: "cancelled", label: "Отменить запись" },
];

function statusVariant(
  status: string,
): "success" | "warning" | "danger" | "brand" | "neutral" {
  if (status === "confirmed" || status === "processed") return "success";
  if (status === "cancelled") return "danger";
  return "warning";
}

export function BookingDetailScreen({ route, navigation }: Props) {
  const { colors } = useTheme();
  const { user } = useSession();
  const { show } = useToast();
  const { id } = route.params;
  const codes = usePermissionCodes();
  const canConfirm = hasPermission(user, codes, PERM.inspectionsConfirm);
  const canOrders = canAccessSection(user, codes, "orders");
  const canChat = hasPermission(user, codes, PERM.chat);

  const [booking, setBooking] = useState<InspectionBooking | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [staleAt, setStaleAt] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionSheet, setActionSheet] = useState(false);
  const [pendingAction, setPendingAction] = useState<{
    status: string;
    label: string;
  } | null>(null);
  const [chatConfirm, setChatConfirm] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await fetchBookings({ sort_by: "created_at" });
      const found = result.data.find((b) => b.id === id) ?? null;
      setBooking(found);
      setStaleAt(result.fromCache ? result.fetchedAt : null);
      setError(found ? "" : "Запись не найдена");
    } catch (e) {
      setError(describeError(e));
    } finally {
      setLoading(false);
    }
  }, [id]);

  // По фокусу (в т.ч. при возврате из редактирования) — перезагрузка записи.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
      await load();
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setBusy(null);
      setActionSheet(false);
      setPendingAction(null);
    }
  };

  const confirmBooking = () =>
    runAction("confirm", async () => {
      await patchBooking(id, { status: "confirmed" });
      show("Запись подтверждена", "success");
    });

  const changeStatus = (status: string, label: string) =>
    runAction(`status-${status}`, async () => {
      await patchBooking(id, { status });
      show(
        status === "cancelled"
          ? "Запись отменена"
          : `Статус: ${label.toLowerCase()}`,
        "success",
      );
    });

  const openClientChat = async () => {
    setChatBusy(true);
    try {
      const chat = await openAutoserviceClientChat({ bookingId: id });
      navigation.navigate("ChatThread", {
        chatId: chat.id,
        title: booking?.name || chat.autoservice_context_label || "Клиент",
      });
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setChatBusy(false);
    }
  };

  const sendSms = () =>
    runAction("sms", async () => {
      const result = await sendBookingSms(id);
      if (result?.status === "sent") {
        const cost =
          result.cost != null ? ` · ${Number(result.cost).toFixed(2)} ₽` : "";
        show(`SMS отправлено${cost}`, "success");
      } else {
        show(result?.error_message || "SMS не отправлено", "error");
      }
    });

  if (loading) {
    return (
      <Screen underHeader scroll={false}>
        <DetailHeader title="Запись" />
        <View className="mt-4">
          <SkeletonRows count={5} />
        </View>
      </Screen>
    );
  }

  if (!booking) {
    return (
      <Screen underHeader scroll={false}>
        <DetailHeader title="Запись" />
        <EmptyState title={error || "Запись не найдена"} />
      </Screen>
    );
  }

  const vehicleLabel = bookingVehicleLabel(booking);

  const dateTimeLabel =
    formatDayMonth(booking.preferred_date) +
    (booking.preferred_time
      ? ` · ${String(booking.preferred_time).slice(0, 5)}`
      : "");

  const rows: { label: string; value: string }[] = [
    { label: "Клиент", value: booking.name },
    ...(booking.phone ? [{ label: "Телефон", value: booking.phone }] : []),
    { label: "Дата и время", value: dateTimeLabel },
    { label: "Автомобиль", value: vehicleLabel },
    {
      label: "Источник",
      value:
        BOOKING_SOURCE_LABELS[booking.source ?? ""] ?? booking.source ?? "—",
    },
    ...(booking.notes ? [{ label: "Комментарий", value: booking.notes }] : []),
  ];

  const allowedActions = NEXT_ACTIONS.filter((a) => {
    if (booking.status === "cancelled") return false;
    if (a.status === "confirmed") return booking.status === "new" && canConfirm;
    if (a.status === "processed") return booking.status !== "processed";
    return booking.status !== "cancelled";
  });

  const actionIcons: Record<string, React.ReactNode> = {
    confirmed: <CheckCircle2 size={18} color={colors.success} />,
    processed: <Wrench size={18} color={colors.brand} />,
    cancelled: <XCircle size={18} color={colors.danger} />,
  };

  return (
    <Screen underHeader scroll={false}>
      <DetailHeader
        title={booking.name}
        subtitle={
          vehicleLabel === "—"
            ? dateTimeLabel
            : `${dateTimeLabel} · ${vehicleLabel}`
        }
        right={
          <Badge
            title={bookingStatusLabel(booking.status)}
            variant={statusVariant(booking.status)}
          />
        }
      />
      {staleAt ? <StaleDataBadge fetchedAt={staleAt} /> : null}

      <View
        className="mt-4 px-4 py-1"
        style={{
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: radius.card,
        }}
      >
        {rows.map((row, i) => (
          <View
            key={row.label}
            className={`flex-row justify-between py-2.5 ${i > 0 ? "border-t" : ""}`}
            style={{ borderColor: colors.line }}
          >
            <Text style={{ color: colors.inkMuted, fontSize: 13 }}>
              {row.label}
            </Text>
            <Text
              className="max-w-[60%] text-right"
              style={{ color: colors.ink, fontSize: 13, fontWeight: "600" }}
            >
              {row.value}
            </Text>
          </View>
        ))}
      </View>

      <View className="mt-4 gap-2.5">
        <View className="flex-row gap-2.5">
          {booking.phone ? (
            <Pressable
              onPress={() => void Linking.openURL(`tel:${booking.phone}`)}
              className="flex-1 flex-row items-center justify-center gap-2"
              style={{
                minHeight: 44,
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: radius.pill,
              }}
            >
              <Phone size={15} color={colors.brand} />
              <Text
                style={{ color: colors.brand, fontSize: 13, fontWeight: "700" }}
              >
                Позвонить
              </Text>
            </Pressable>
          ) : null}
          {canChat ? (
            <Pressable
              onPress={() => setChatConfirm(true)}
              disabled={chatBusy}
              className="flex-1 flex-row items-center justify-center gap-2"
              style={{
                minHeight: 44,
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: radius.pill,
              }}
            >
              <MessageCircle size={15} color={colors.brand} />
              <Text
                style={{ color: colors.brand, fontSize: 13, fontWeight: "700" }}
              >
                {chatBusy ? "Открытие…" : "Написать"}
              </Text>
            </Pressable>
          ) : null}
        </View>

        {allowedActions.length > 0 || booking.phone ? (
          <View className="flex-row gap-2.5">
            <Pressable
              onPress={() => setActionSheet(true)}
              className="flex-1 flex-row items-center justify-center"
              style={{
                minHeight: 44,
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: radius.pill,
              }}
            >
              <Text
                style={{ color: colors.ink, fontSize: 13, fontWeight: "700" }}
              >
                Действия
              </Text>
              <ChevronRight
                size={14}
                color={colors.inkMuted}
                style={{ marginLeft: 4 }}
              />
            </Pressable>
            {booking.phone ? (
              <Pressable
                onPress={() => void sendSms()}
                disabled={busy !== null}
                className="flex-1 items-center justify-center"
                style={{
                  minHeight: 44,
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: radius.pill,
                  opacity: busy ? 0.6 : 1,
                }}
              >
                <Text
                  style={{ color: colors.ink, fontSize: 13, fontWeight: "700" }}
                >
                  {busy === "sms" ? "Отправка…" : "Отправить SMS"}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {booking.status === "new" && canConfirm ? (
          <Button
            title={busy === "confirm" ? "Подтверждение…" : "Подтвердить запись"}
            onPress={() => void confirmBooking()}
            loading={busy === "confirm"}
            style={{ minHeight: 48, backgroundColor: colors.success }}
          />
        ) : null}
      </View>

      <Sheet
        visible={actionSheet}
        title="Действия"
        onClose={() => setActionSheet(false)}
      >
        <View className="gap-2">
          {/* Редактируются только записи, созданные самим автосервисом;
              заявки клиента/с сайта — только смена статуса. */}
          {booking.source === "staff" ? (
            <Pressable
              onPress={() => {
                setActionSheet(false);
                runAfterModalClose(() =>
                  navigation.navigate("BookingNew", { booking }),
                );
              }}
              className="flex-row items-center gap-3 px-3.5"
              style={{
                minHeight: 50,
                backgroundColor: colors.surfaceSubtle,
                borderRadius: 14,
              }}
            >
              <Pencil size={18} color={colors.brand} />
              <Text
                style={{ color: colors.ink, fontSize: 14, fontWeight: "600" }}
              >
                Редактировать
              </Text>
            </Pressable>
          ) : null}
          {canOrders ? (
            <Pressable
              onPress={() => {
                setActionSheet(false);
                runAfterModalClose(() =>
                  navigation.navigate("OrderForm", { bookingId: id }),
                );
              }}
              className="flex-row items-center gap-3 px-3.5"
              style={{
                minHeight: 50,
                backgroundColor: colors.surfaceSubtle,
                borderRadius: 14,
              }}
            >
              <Wrench size={18} color={colors.brand} />
              <Text
                style={{ color: colors.ink, fontSize: 14, fontWeight: "600" }}
              >
                Создать заказ-наряд
              </Text>
            </Pressable>
          ) : null}
          {NEXT_ACTIONS.filter((a) => allowedActions.includes(a)).map((a) => (
            <Pressable
              key={a.status}
              onPress={() => {
                setActionSheet(false);
                setPendingAction({ status: a.status, label: a.label });
              }}
              className="flex-row items-center gap-3 px-3.5"
              style={{
                minHeight: 50,
                backgroundColor: colors.surfaceSubtle,
                borderRadius: 14,
              }}
            >
              {actionIcons[a.status]}
              <Text
                style={{ color: colors.ink, fontSize: 14, fontWeight: "600" }}
              >
                {a.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </Sheet>

      <ConfirmDialog
        visible={chatConfirm}
        title="Написать клиенту"
        message="Открыть чат по этой записи на осмотр?"
        confirmLabel="Открыть чат"
        onConfirm={() => {
          setChatConfirm(false);
          void openClientChat();
        }}
        onCancel={() => setChatConfirm(false)}
      />

      <ConfirmDialog
        visible={pendingAction !== null}
        title={
          pendingAction?.status === "cancelled"
            ? "Отменить запись?"
            : (pendingAction?.label ?? "")
        }
        message={
          pendingAction?.status === "cancelled"
            ? "Запись будет отменена без возможности восстановления."
            : "Изменить статус записи?"
        }
        confirmLabel={
          pendingAction?.status === "cancelled"
            ? "Отменить запись"
            : "Подтвердить"
        }
        destructive={pendingAction?.status === "cancelled"}
        onConfirm={() => {
          const action = pendingAction;
          setPendingAction(null);
          if (action) void changeStatus(action.status, action.label);
        }}
        onCancel={() => setPendingAction(null)}
      />
    </Screen>
  );
}
