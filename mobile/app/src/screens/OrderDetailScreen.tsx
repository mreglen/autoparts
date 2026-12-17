import { useCallback, useEffect, useState } from "react";
import { Linking, Pressable, View } from "react-native";
import {
  ArrowRightCircle,
  CheckCircle2,
  FileText,
  MessageCircle,
  Pencil,
  Phone,
  Trash2,
  XCircle,
} from "lucide-react-native";
import { useNavigation } from "@react-navigation/native";
import type {
  NativeStackNavigationProp,
  NativeStackScreenProps,
} from "@react-navigation/native-stack";

import {
  fetchOrder,
  fetchOrderPayments,
  ORDER_STATUS_ACTIONS,
  orderPaymentStatus,
  PAYMENT_LABELS,
  PAYMENT_METHOD_LABELS,
  patchOrderStatus,
  shareOrderPdf,
  type OrderDetail,
  type OrderPayment,
} from "../api/orders";
import {
  cancelFinanceReceipt,
  createOrderPayment,
  updateFinanceReceipt,
} from "../api/finance";
import { openAutoserviceClientChat } from "../api/chats";
import { PERM, hasPermission } from "../auth/access";
import { usePermissionCodes } from "../auth/permissions";
import { useSession } from "../auth/session";
import { describeError } from "../api/errors";
import {
  Badge,
  Button,
  Chip,
  ConfirmDialog,
  DatePickerField,
  DetailHeader,
  EmptyState,
  Screen,
  SectionHeader,
  Sheet,
  SkeletonRows,
  StaleDataBadge,
  TextField,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { radius } from "../theme/tokens";
import {
  formatClientPhone,
  formatDayMonth,
  formatMoney,
  formatTime,
  normalizeOrderStatus,
  ORDER_STATUS_LABELS,
  toIsoDate,
} from "../utils/format";
import { AppText as Text } from "@sg/shared/components/ui";

type Props = NativeStackScreenProps<RootStackParamList, "OrderDetail">;

function formatDateTime(value?: string | null): string {
  if (!value) return "—";
  const d = formatDayMonth(value);
  const t = formatTime(value);
  return t ? `${d} ${t}` : d || "—";
}

function InfoRow({
  label,
  value,
  highlight,
}: {
  label: string;
  value?: string | null;
  highlight?: boolean;
}) {
  const { colors } = useTheme();
  if (!value) return null;
  return (
    <View className="flex-row items-start justify-between gap-3 py-1">
      <Text style={{ color: colors.inkMuted, fontSize: 12 }}>{label}</Text>
      <Text
        className="flex-1 text-right"
        style={{
          color: highlight ? colors.success : colors.ink,
          fontSize: 13.5,
          fontWeight: highlight ? "700" : "500",
        }}
      >
        {value}
      </Text>
    </View>
  );
}

function SectionCard({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View className="mb-4">
      <SectionHeader title={title} />
      <View
        className="px-4 py-3"
        style={{
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: radius.card,
        }}
      >
        {children}
      </View>
    </View>
  );
}

function MoneyLine({
  label,
  value,
  bold,
  tone,
}: {
  label: string;
  value: string;
  bold?: boolean;
  tone?: "success" | "danger" | "muted";
}) {
  const { colors } = useTheme();
  const color =
    tone === "success"
      ? colors.success
      : tone === "danger"
        ? colors.danger
        : tone === "muted"
          ? colors.inkMuted
          : colors.ink;
  return (
    <View className="flex-row items-center justify-between py-0.5">
      <Text style={{ color: colors.inkMuted, fontSize: 13.5 }}>{label}</Text>
      <Text
        className="tabular-nums"
        style={{ color, fontSize: 13.5, fontWeight: bold ? "800" : "500" }}
      >
        {value}
      </Text>
    </View>
  );
}

function paymentVariant(
  payment: ReturnType<typeof orderPaymentStatus>,
): "success" | "warning" | "danger" {
  if (payment === "paid") return "success";
  if (payment === "partial") return "warning";
  return "danger";
}

function statusBadgeVariant(
  status: string,
): "success" | "warning" | "danger" | "brand" | "neutral" {
  const s = normalizeOrderStatus(status);
  if (s === "completed") return "success";
  if (s === "cancelled") return "danger";
  if (s === "review" || s === "pending") return "warning";
  return "brand";
}


/** Цепочка статусов заказа: создан → в работе → готов → выдан. */
function StatusTimeline({
  order,
  colors,
}: {
  order: OrderDetail;
  colors: ReturnType<typeof useTheme>["colors"];
}) {
  const normalized = normalizeOrderStatus(order.status);
  if (normalized === "cancelled") {
    return (
      <View className="flex-row items-center gap-2 px-1 py-2">
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.danger }} />
        <Text style={{ color: colors.danger, fontSize: 12, fontWeight: "600" }}>
          {`Отменён${order.status_cancelled_at ? ` · ${formatDateTime(order.status_cancelled_at)}` : ""}`}
        </Text>
      </View>
    );
  }
  const steps = [
    { key: "created", label: "Создан", at: order.created_at ?? order.status_pending_at },
    { key: "in_progress", label: "В работе", at: order.status_in_progress_at },
    { key: "done", label: "Готов", at: order.status_done_at },
    { key: "completed", label: "Выдан", at: order.status_completed_at },
  ];
  const order_rank: Record<string, number> = {
    review: 0, pending: 0, accepted: 0, in_progress: 1, done: 2, completed: 3,
  };
  const currentRank = order_rank[normalized] ?? 0;
  return (
    <View className="flex-row items-start px-1 py-1">
      {steps.map((step, idx) => {
        const isCurrent = idx === currentRank;
        const dotColor = idx < currentRank || step.at ? colors.success : isCurrent ? colors.brand : colors.line;
        return (
          <View key={step.key} className="flex-1">
            <View className="flex-row items-center">
              <View
                style={{
                  width: isCurrent ? 12 : 9,
                  height: isCurrent ? 12 : 9,
                  borderRadius: 6,
                  backgroundColor: dotColor,
                  borderWidth: isCurrent ? 2 : 0,
                  borderColor: colors.brandSoft ?? dotColor,
                }}
              />
              {idx < steps.length - 1 ? (
                <View
                  className="flex-1"
                  style={{
                    height: 2,
                    marginHorizontal: 3,
                    backgroundColor: idx < currentRank ? colors.success : colors.line,
                  }}
                />
              ) : null}
            </View>
            <Text
              className="mt-1"
              style={{
                color: isCurrent ? colors.ink : colors.inkMuted,
                fontSize: 10.5,
                fontWeight: isCurrent ? "700" : "500",
              }}
            >
              {step.label}
            </Text>
            {step.at ? (
              <Text style={{ color: colors.inkFaint, fontSize: 9.5, marginTop: 0.5 }} numberOfLines={1}>
                {formatDateTime(step.at)}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

export function OrderDetailScreen({ route }: Props) {
  const { colors } = useTheme();
  const { user } = useSession();
  const { show } = useToast();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { id } = route.params;
  const codes = usePermissionCodes();
  const canFullOrders = hasPermission(user, codes, PERM.orders);
  const canChat = hasPermission(user, codes, PERM.chat);

  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [payments, setPayments] = useState<OrderPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [staleAt, setStaleAt] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionSheet, setActionSheet] = useState(false);
  const [pendingAction, setPendingAction] = useState<{
    status: string;
    label: string;
  } | null>(null);
  const [paySheet, setPaySheet] = useState(false);
  const [payMethod, setPayMethod] = useState<"cash" | "card" | "bank">("cash");
  const [payAmount, setPayAmount] = useState("");
  const [payDate, setPayDate] = useState(() => toIsoDate(new Date()));
  const [payBusy, setPayBusy] = useState(false);
  const [payEditingId, setPayEditingId] = useState<number | null>(null);
  const [payCancelTarget, setPayCancelTarget] = useState<OrderPayment | null>(
    null,
  );
  const [payCancelBusy, setPayCancelBusy] = useState(false);
  const [chatConfirm, setChatConfirm] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await fetchOrder(id);
      setOrder(result.data);
      setStaleAt(result.fromCache ? result.fetchedAt : null);
      setError("");
    } catch (e) {
      setError(describeError(e));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- загрузка карточки по id
    void load();
  }, [load]);

  useEffect(() => {
    if (!canFullOrders) return;
    fetchOrderPayments(id)
      .then(setPayments)
      .catch(() => setPayments([]));
  }, [id, canFullOrders]);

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

  const changeStatus = (status: string, label: string) =>
    runAction(`status-${status}`, async () => {
      await patchOrderStatus(id, status);
      show(`Статус: ${label.toLowerCase()}`, "success");
    });

  const openPdf = () =>
    runAction("pdf", async () => {
      await shareOrderPdf(id);
    });

  const callClient = () => {
    const phone = order?.client?.phone?.replace(/[^\d+]/g, "");
    if (phone) void Linking.openURL(`tel:${phone}`);
  };

  const openClientChat = async () => {
    if (!order) return;
    setChatBusy(true);
    try {
      const chat = await openAutoserviceClientChat({
        repairOrderId: order.id,
      });
      navigation.navigate("ChatThread", {
        chatId: chat.id,
        title:
          order.client?.name ||
          chat.autoservice_context_label ||
          "Клиент автосервиса",
      });
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setChatBusy(false);
    }
  };

  const openPaySheet = () => {
    setPayEditingId(null);
    setPayAmount(
      order?.remaining_amount != null
        ? String(Number(order.remaining_amount))
        : "",
    );
    setPayMethod("cash");
    setPayDate(toIsoDate(new Date()));
    setPaySheet(true);
  };

  const openEditPayment = (p: OrderPayment) => {
    setPayEditingId(p.id);
    setPayAmount(String(Number(p.amount)));
    setPayMethod(
      p.method === "card" || p.method === "bank" ? p.method : "cash",
    );
    setPayDate(p.paid_at ? String(p.paid_at).slice(0, 10) : toIsoDate(new Date()));
    setPaySheet(true);
  };

  const confirmCancelPayment = async () => {
    if (!payCancelTarget) return;
    setPayCancelBusy(true);
    try {
      await cancelFinanceReceipt(payCancelTarget.id);
      show("Оплата отменена", "success");
      setPayCancelTarget(null);
      await load();
      fetchOrderPayments(id)
        .then(setPayments)
        .catch(() => {});
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setPayCancelBusy(false);
    }
  };

  const submitPayment = async () => {
    const amount = Number(String(payAmount).replace(",", "."));
    if (!Number.isFinite(amount) || amount <= 0) {
      show("Укажите сумму оплаты", "error");
      return;
    }
    setPayBusy(true);
    try {
      if (payEditingId) {
        await updateFinanceReceipt(payEditingId, {
          method: payMethod,
          amount,
          paid_at: payDate || undefined,
        });
        show("Оплата обновлена", "success");
      } else {
        await createOrderPayment(id, {
          method: payMethod,
          amount,
          paid_at: payDate || undefined,
        });
        show("Оплата добавлена", "success");
      }
      setPaySheet(false);
      await load();
      fetchOrderPayments(id)
        .then(setPayments)
        .catch(() => {});
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setPayBusy(false);
    }
  };

  if (loading) {
    return (
      <Screen underHeader scroll={false}>
        <DetailHeader
          title="Заказ-наряд"
        />
        <View className="mt-4">
          <SkeletonRows count={6} />
        </View>
      </Screen>
    );
  }

  if (!order) {
    return (
      <Screen underHeader scroll={false}>
        <DetailHeader
          title="Заказ-наряд"
        />
        <EmptyState title={error || "Заказ-наряд не найден"} />
      </Screen>
    );
  }

  const normalized = normalizeOrderStatus(order.status);
  const closed = normalized === "completed" || normalized === "cancelled";
  const allowedActions = canFullOrders
    ? ORDER_STATUS_ACTIONS.filter((a) => {
        if (closed) return false;
        if (normalized === "review") return a.value === "cancelled";
        return a.value !== normalized;
      })
    : [];

  const vehicleLabel = order.vehicle
    ? [
        [order.vehicle.make, order.vehicle.model].filter(Boolean).join(" "),
        order.vehicle.plate,
      ]
        .filter(Boolean)
        .join(" · ")
    : "—";

  const payment = orderPaymentStatus(order);
  const inspectionHighlight = Boolean(order.inspection_scheduled_at) && !closed;

  const outlineBtn = (
    label: string,
    icon: React.ReactNode,
    onPress: () => void,
    disabled?: boolean,
  ) => (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      className="flex-1 flex-row items-center justify-center gap-1.5"
      style={{
        minHeight: 42,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: radius.pill,
        opacity: disabled ? 0.6 : 1,
      }}
    >
      {icon}
      <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "700" }}>
        {label}
      </Text>
    </Pressable>
  );

  const iconBtn = (
    label: string,
    icon: React.ReactNode,
    onPress: () => void,
    disabled?: boolean,
  ) => (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={label}
      className="items-center justify-center"
      style={{
        width: 42,
        minHeight: 42,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: radius.pill,
        opacity: disabled ? 0.6 : 1,
      }}
    >
      {icon}
    </Pressable>
  );

  return (
    <Screen underHeader contentContainerStyle={{ paddingTop: 8 }}>
      <DetailHeader
        title={order.order_number ? `№${order.order_number}` : `#${order.id}`}
        subtitle={order.client?.name ?? "—"}
        right={
          <View className="flex-row items-center gap-1.5">
            <Badge
              title={ORDER_STATUS_LABELS[normalized] ?? order.status}
              variant={statusBadgeVariant(order.status)}
            />
            <Badge
              title={PAYMENT_LABELS[payment]}
              variant={paymentVariant(payment)}
            />
          </View>
        }
      />
      {staleAt ? <StaleDataBadge fetchedAt={staleAt} /> : null}

      <View className="mt-3 flex-row gap-2">
        {order.client?.phone
          ? iconBtn(
              "Позвонить",
              <Phone size={18} color={colors.brand} />,
              callClient,
            )
          : null}
        {!closed
          ? iconBtn(
              "Изменить",
              <Pencil size={18} color={colors.brand} />,
              () => navigation.navigate("OrderForm", { orderId: order.id }),
            )
          : null}
        {outlineBtn(
          busy === "pdf" ? "PDF…" : "PDF",
          <FileText size={14} color={colors.brand} />,
          () => void openPdf(),
          busy === "pdf",
        )}
        {allowedActions.length > 0 ? (
          <Pressable
            onPress={() => setActionSheet(true)}
            className="flex-1 flex-row items-center justify-center gap-1.5"
            style={{
              minHeight: 42,
              backgroundColor: colors.brand,
              borderRadius: radius.pill,
            }}
          >
            <ArrowRightCircle size={14} color="#fff" />
            <Text style={{ color: "#fff", fontSize: 12.5, fontWeight: "700" }}>
              Статус
            </Text>
          </Pressable>
        ) : null}
      </View>

      {canChat ? (
        <Pressable
          onPress={() => setChatConfirm(true)}
          disabled={chatBusy}
          className="mt-2.5 flex-row items-center justify-center gap-1.5"
          style={{
            minHeight: 42,
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.line,
            borderRadius: radius.pill,
            opacity: chatBusy ? 0.6 : 1,
          }}
        >
          <MessageCircle size={14} color={colors.brand} />
          <Text style={{ color: colors.brand, fontSize: 12.5, fontWeight: "700" }}>
            {chatBusy ? "Открытие чата…" : "Написать клиенту"}
          </Text>
        </Pressable>
      ) : null}

      <View
        className="mt-3 px-3 py-2"
        style={{
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 16,
        }}
      >
        <StatusTimeline order={order} colors={colors} />
      </View>

      <View className="mt-4">
        <SectionCard title="Детали">
          <InfoRow label="Клиент" value={order.client?.name} />
          <InfoRow label="Телефон" value={formatClientPhone(order.client?.phone)} />
          <InfoRow label="Автомобиль" value={vehicleLabel} />
          <InfoRow
            label="Пробег, км"
            value={order.mileage_km != null ? String(order.mileage_km) : null}
          />
          <InfoRow label="Рабочая зона" value={order.work_zone?.name} />
          <InfoRow
            label="Дата начала"
            value={formatDateTime(order.scheduled_at)}
          />
          <InfoRow
            label="Дата конца"
            value={
              order.scheduled_end_at
                ? formatDateTime(order.scheduled_end_at)
                : null
            }
          />
          <InfoRow
            label="Дата записи на осмотр"
            value={
              order.inspection_scheduled_at
                ? formatDateTime(order.inspection_scheduled_at)
                : null
            }
            highlight={inspectionHighlight}
          />
          <InfoRow label="Принял" value={order.accepted_by?.name} />
          <InfoRow
            label="Исполнители"
            value={order.assignees?.map((a) => a.name).join(", ")}
          />
          <InfoRow label="Комментарий клиента" value={order.client_comment} />
          <InfoRow label="Комментарий сотрудника" value={order.staff_comment} />
        </SectionCard>

        {order.works.length > 0 ? (
          <SectionCard title={`Работы · ${formatMoney(order.works_total)}`}>
            {order.works.map((work) => (
              <View
                key={work.id}
                className="mb-2 px-3 py-2.5"
                style={{
                  backgroundColor: colors.surfaceSubtle,
                  borderRadius: 12,
                }}
              >
                <View className="flex-row items-start justify-between gap-2">
                  <Text
                    className="flex-1"
                    style={{
                      color: colors.ink,
                      fontSize: 13.5,
                      fontWeight: "600",
                    }}
                  >
                    {work.title}
                  </Text>
                  <Text
                    className="tabular-nums"
                    style={{
                      color: colors.ink,
                      fontSize: 13.5,
                      fontWeight: "700",
                    }}
                  >
                    {formatMoney(work.line_sum)}
                  </Text>
                </View>
                <Text
                  className="mt-0.5"
                  style={{ color: colors.inkMuted, fontSize: 11.5 }}
                >
                  {work.qty} × {formatMoney(work.unit_price)}
                  {work.executors.length > 0
                    ? ` · ${work.executors
                        .map(
                          (e) =>
                            `${e.employee?.name ?? "?"} ${Number(e.percent)}%`,
                        )
                        .join(", ")}`
                    : ""}
                  {work.contractors.length > 0
                    ? ` · подрядчики: ${work.contractors
                        .map((c) => c.contractor?.name ?? "?")
                        .join(", ")}`
                    : ""}
                </Text>
              </View>
            ))}
          </SectionCard>
        ) : null}

        {order.client_parts.length > 0 ? (
          <SectionCard title="Запчасти клиента">
            {order.client_parts.map((part) => (
              <View
                key={part.id}
                className="flex-row items-center justify-between py-1"
              >
                <Text
                  className="flex-1"
                  style={{ color: colors.ink, fontSize: 13.5 }}
                >
                  {part.title}
                </Text>
                <Text style={{ color: colors.inkMuted, fontSize: 13 }}>
                  {part.qty} {part.unit === "pcs" ? "шт" : part.unit}
                </Text>
              </View>
            ))}
          </SectionCard>
        ) : null}

        {order.shop_parts.length > 0 ? (
          <SectionCard
            title={`Запчасти исполнителя · ${formatMoney(order.shop_parts_total)}`}
          >
            {order.shop_parts.map((part) => (
              <View
                key={part.id}
                className="flex-row items-center justify-between py-1"
              >
                <View className="flex-1">
                  <Text style={{ color: colors.ink, fontSize: 13.5 }}>
                    {part.display_name || part.title}
                  </Text>
                  <Text style={{ color: colors.inkMuted, fontSize: 11.5 }}>
                    {Number(part.qty)} {part.unit === "pcs" ? "шт" : part.unit} ×{" "}
                    {formatMoney(part.price_with_markup ?? part.unit_price)}
                  </Text>
                </View>
                <Text
                  className="ml-2 tabular-nums"
                  style={{ color: colors.ink, fontSize: 13.5, fontWeight: "600" }}
                >
                  {formatMoney(part.line_sum)}
                </Text>
              </View>
            ))}
          </SectionCard>
        ) : null}

        {order.deliveries.length > 0 ? (
          <SectionCard
            title={`Доставки · ${formatMoney(order.deliveries_total)}`}
          >
            {order.deliveries.map((d) => (
              <View
                key={d.id}
                className="flex-row items-center justify-between py-1"
              >
                <Text
                  className="flex-1"
                  style={{ color: colors.ink, fontSize: 13.5 }}
                >
                  {d.title}
                </Text>
                <Text style={{ color: colors.inkMuted, fontSize: 13 }}>
                  {formatMoney(d.price)}
                </Text>
              </View>
            ))}
          </SectionCard>
        ) : null}

        <SectionCard title="Итого">
          <MoneyLine
            label="Работы"
            value={formatMoney(order.works_total)}
            tone="muted"
          />
          <MoneyLine
            label="Запчасти"
            value={formatMoney(order.shop_parts_total)}
            tone="muted"
          />
          <MoneyLine
            label="Доставки"
            value={formatMoney(order.deliveries_total)}
            tone="muted"
          />
          {Number(order.discount_percent) > 0 ? (
            <MoneyLine
              label={`Скидка ${Number(order.discount_percent)}%`}
              value=""
              tone="muted"
            />
          ) : null}
          {Number(order.vat_rate) > 0 ? (
            <MoneyLine
              label={`НДС ${Number(order.vat_rate)}% включён`}
              value=""
              tone="muted"
            />
          ) : null}
          <View className="my-1 border-t" style={{ borderColor: colors.line }} />
          <MoneyLine
            label="К оплате"
            value={formatMoney(order.grand_total)}
            bold
          />
          <MoneyLine
            label="Оплачено"
            value={formatMoney(order.paid_amount)}
            tone="success"
          />
          <MoneyLine
            label="Остаток"
            value={formatMoney(order.remaining_amount)}
            bold
            tone={Number(order.remaining_amount) > 0 ? "danger" : "success"}
          />
        </SectionCard>

        {canFullOrders ? (
          <SectionCard title="Оплаты">
            {payments.length === 0 ? (
              <Text style={{ color: colors.inkMuted, fontSize: 13.5 }}>
                Оплат нет
              </Text>
            ) : (
              payments.map((p) => (
                <View
                  key={p.id}
                  className="flex-row items-center justify-between py-1"
                >
                  <View className="flex-1">
                    <Text
                      style={{
                        color: p.is_cancelled ? colors.inkFaint : colors.ink,
                        fontSize: 13.5,
                        textDecorationLine: p.is_cancelled
                          ? "line-through"
                          : "none",
                      }}
                    >
                      {PAYMENT_METHOD_LABELS[p.method] ?? p.method} · №
                      {p.sequential_number}
                    </Text>
                    <Text style={{ color: colors.inkMuted, fontSize: 11.5 }}>
                      {formatDateTime(p.paid_at ?? p.created_at)}
                    </Text>
                  </View>
                  <Text
                    className="tabular-nums"
                    style={{
                      color: p.is_cancelled ? colors.inkFaint : colors.ink,
                      fontSize: 13.5,
                      fontWeight: "600",
                    }}
                  >
                    {formatMoney(p.amount)}
                  </Text>
                  {!p.is_cancelled ? (
                    <View className="flex-row">
                      <Pressable
                        onPress={() => openEditPayment(p)}
                        hitSlop={8}
                        className="p-1.5"
                        accessibilityLabel="Редактировать оплату"
                      >
                        <Pencil size={15} color={colors.brand} />
                      </Pressable>
                      <Pressable
                        onPress={() => setPayCancelTarget(p)}
                        hitSlop={8}
                        className="p-1.5"
                        accessibilityLabel="Отменить оплату"
                      >
                        <Trash2 size={15} color={colors.danger} />
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              ))
            )}
            {!closed && Number(order.remaining_amount ?? 0) > 0 ? (
              <View className="mt-2">
                <Button
                  title={`Добавить оплату · остаток ${formatMoney(order.remaining_amount)}`}
                  variant="secondary"
                  onPress={openPaySheet}
                  style={{ minHeight: 44 }}
                />
              </View>
            ) : null}
          </SectionCard>
        ) : null}
      </View>

      <Sheet
        visible={actionSheet}
        title="Сменить статус"
        onClose={() => setActionSheet(false)}
      >
        <View className="gap-2">
          {allowedActions.map((a) => (
            <Pressable
              key={a.value}
              onPress={() =>
                setPendingAction({ status: a.value, label: a.label })
              }
              className="flex-row items-center gap-3 px-3.5"
              style={{
                minHeight: 50,
                backgroundColor: colors.surfaceSubtle,
                borderRadius: 14,
              }}
            >
              {a.value === "cancelled" ? (
                <XCircle size={18} color={colors.danger} />
              ) : a.value === "completed" ? (
                <CheckCircle2 size={18} color={colors.success} />
              ) : (
                <ArrowRightCircle size={18} color={colors.brand} />
              )}
              <Text style={{ color: colors.ink, fontSize: 14, fontWeight: "600" }}>
                {a.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </Sheet>

      <ConfirmDialog
        visible={pendingAction !== null}
        title={pendingAction?.label ?? ""}
        message={
          pendingAction?.status === "cancelled"
            ? "Заказ-наряд будет отменён, резервы и списания склада вернутся."
            : pendingAction?.status === "completed"
              ? "Заказ-наряд будет закрыт: начислится зарплата и спишутся складские позиции."
              : "Подтвердите смену статуса."
        }
        confirmLabel={pendingAction?.label ?? "Подтвердить"}
        destructive={pendingAction?.status === "cancelled"}
        onConfirm={() => {
          if (pendingAction) {
            void changeStatus(pendingAction.status, pendingAction.label);
          }
        }}
        onCancel={() => setPendingAction(null)}
      />

      <ConfirmDialog
        visible={chatConfirm}
        title="Написать клиенту"
        message={`Открыть чат по заказ-наряду №${order.order_number ?? order.id}?`}
        confirmLabel="Открыть чат"
        onConfirm={() => {
          setChatConfirm(false);
          void openClientChat();
        }}
        onCancel={() => setChatConfirm(false)}
      />

      <Sheet
        visible={paySheet}
        title={payEditingId ? "Редактировать оплату" : "Новая оплата"}
        onClose={() => setPaySheet(false)}
      >
        <View className="gap-3">
          <View>
            <Text
              className="mb-1.5"
              style={{ color: colors.inkMuted, fontSize: 12, fontWeight: "500" }}
            >
              Способ оплаты
            </Text>
            <View className="flex-row gap-1.5">
              {(["cash", "card", "bank"] as const).map((m) => (
                <View key={m} className="flex-1">
                  <Chip
                    title={PAYMENT_METHOD_LABELS[m]}
                    active={payMethod === m}
                    onPress={() => setPayMethod(m)}
                    style={{ alignSelf: "stretch", alignItems: "center" }}
                  />
                </View>
              ))}
            </View>
          </View>
          <TextField
            label="Сумма"
            value={payAmount}
            onChangeText={setPayAmount}
            keyboardType="numeric"
            placeholder="0"
          />
          <DatePickerField
            label="Дата оплаты"
            value={payDate}
            onChange={setPayDate}
          />
          <Button
            title={
              payBusy
                ? "Сохранение…"
                : payEditingId
                  ? "Сохранить изменения"
                  : "Добавить оплату"
            }
            onPress={() => void submitPayment()}
            loading={payBusy}
          />
        </View>
      </Sheet>

      <ConfirmDialog
        visible={!!payCancelTarget}
        title="Отменить оплату?"
        message={
          payCancelTarget
            ? `${PAYMENT_METHOD_LABELS[payCancelTarget.method as "cash" | "card" | "bank"] ?? payCancelTarget.method} · №${payCancelTarget.sequential_number} · ${formatMoney(payCancelTarget.amount)}`
            : undefined
        }
        confirmLabel={payCancelBusy ? "Отмена…" : "Отменить оплату"}
        destructive
        onConfirm={() => void confirmCancelPayment()}
        onCancel={() => setPayCancelTarget(null)}
      />
    </Screen>
  );
}
