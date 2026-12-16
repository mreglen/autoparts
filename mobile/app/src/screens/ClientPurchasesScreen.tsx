import { useCallback, useMemo, useState } from "react";
import { Modal, Pressable, View } from "react-native";
import { ChevronDown, ChevronUp, ReceiptText } from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";
import QRCode from "react-native-qrcode-svg";

import {
  fetchPurchaseNewOrders,
  fetchPurchaseUsedOrders,
  type PurchaseNewOrder,
  type PurchaseUsedOrder,
} from "../api/partsShop";
import { describeError } from "../api/errors";
import {
  Button,
  Chip,
  EmptyState,
  Screen,
  SearchField,
  SkeletonRows,
} from "../components/ui";
import { useTheme } from "../theme/useTheme";
import {
  formatGarageOrderDate,
  garageDeliveryInfo,
  garageStatusLabel,
  isReadyForPickup,
  newOrderBuyerHint,
  usedOrderBuyerHint,
  type PurchaseOrderLike,
} from "../utils/partsShop";
import { formatMoney } from "../utils/format";
import { AppText as Text } from "@sg/shared/components/ui";

type Kind = "new" | "used";

interface UnifiedOrder extends PurchaseOrderLike {
  kind: Kind;
}

function statusColor(code: string): string {
  if (code === "new_received" || code === "delivered" || code === "closed") return "#059669";
  if (code === "rejected" || code === "canceled") return "#dc2626";
  if (code === "ready_for_pickup" || code === "new_ready_for_pickup") return "#0d9488";
  return "#d97706";
}

function OrderCard({ order }: { order: UnifiedOrder }) {
  const { colors } = useTheme();
  const [expanded, setExpanded] = useState(false);
  const [qrFullscreen, setQrFullscreen] = useState(false);
  const isNew = order.kind === "new";
  const statusCode = order.status_code || (isNew ? "new_waiting_confirmation" : "pending");
  const label = garageStatusLabel(statusCode);
  const hint = isNew ? newOrderBuyerHint(statusCode) : usedOrderBuyerHint(statusCode);
  const ready = isReadyForPickup(order);

  return (
    <View
      className="mb-3 px-4 py-3"
      style={{
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: 17,
      }}
    >
      <Pressable onPress={() => setExpanded((v) => !v)}>
        <View className="flex-row items-start justify-between gap-3">
          <View className="min-w-0 flex-1">
            <Text className="text-sm" style={{ color: colors.inkMuted }}>
              №{order.id} · {formatGarageOrderDate(order.created_at)}
            </Text>
            <Text className="mt-0.5 text-base font-medium" style={{ color: colors.ink }} numberOfLines={1}>
              {order.items?.length
                ? order.items
                    .slice(0, 2)
                    .map((i) => i.name)
                    .join(", ") + (order.items.length > 2 ? ` и ещё ${order.items.length - 2}` : "")
                : "Заказ"}
            </Text>
            <Text className="mt-1 text-xs" style={{ color: colors.inkFaint }} numberOfLines={2}>
              {garageDeliveryInfo(order)}
            </Text>
          </View>
          <View className="items-end">
            <Text className="text-base font-semibold" style={{ color: colors.brand }}>
              {formatMoney(order.total_amount)}
            </Text>
            <Text
              className="mt-1 rounded-full px-2 py-0.5 text-xs font-medium"
              style={{ color: statusColor(statusCode), backgroundColor: `${statusColor(statusCode)}18` }}
            >
              {label}
            </Text>
          </View>
        </View>
        <View className="mt-2 flex-row items-center justify-between">
          <Text className="text-xs" style={{ color: colors.inkFaint }}>
            {order.is_paid ? "Оплачено" : "Не оплачено"}
          </Text>
          {expanded ? (
            <ChevronUp size={16} color={colors.inkFaint} />
          ) : (
            <ChevronDown size={16} color={colors.inkFaint} />
          )}
        </View>
      </Pressable>

      {expanded ? (
        <View className="mt-3 border-t pt-3" style={{ borderColor: colors.line }}>
          {(order.items ?? []).map((item) => (
            <View key={item.id} className="flex-row items-center justify-between py-1">
              <Text className="min-w-0 flex-1 text-sm" style={{ color: colors.ink }} numberOfLines={2}>
                {item.name}
                <Text style={{ color: colors.inkFaint }}>
                  {" "}
                  × {item.quantity}
                </Text>
              </Text>
              <Text className="ml-3 text-sm" style={{ color: colors.inkMuted }}>
                {formatMoney(item.price * item.quantity)}
              </Text>
            </View>
          ))}
          {hint ? (
            <Text className="mt-2 text-xs" style={{ color: colors.inkMuted }}>
              {hint}
            </Text>
          ) : null}
        </View>
      ) : null}

      {ready && order.pickup_qr_payload ? (
        <>
          <Pressable
            onPress={() => setQrFullscreen(true)}
            className="mt-3 items-center rounded-xl bg-white p-4"
          >
            <Text className="mb-2 text-sm font-medium" style={{ color: colors.ink }}>
              Код получения: {order.pickup_code || "—"}
            </Text>
            <QRCode value={order.pickup_qr_payload} size={180} />
            <Text className="mt-2 text-xs" style={{ color: colors.inkFaint }}>
              Покажите код продавцу при получении · нажмите для увеличения
            </Text>
          </Pressable>
          <Modal
            visible={qrFullscreen}
            transparent={false}
            animationType="fade"
            onRequestClose={() => setQrFullscreen(false)}
          >
            <Pressable
              onPress={() => setQrFullscreen(false)}
              className="flex-1 items-center justify-center bg-white px-6"
            >
              <Text className="mb-4 text-xl font-bold" style={{ color: "#111827" }}>
                Код получения: {order.pickup_code || "—"}
              </Text>
              <QRCode value={order.pickup_qr_payload} size={300} />
              <Text className="mt-4 text-sm" style={{ color: "#6b7280" }}>
                Покажите экран продавцу · нажмите, чтобы закрыть
              </Text>
            </Pressable>
          </Modal>
        </>
      ) : null}
    </View>
  );
}

export function ClientPurchasesScreen() {
  const { colors } = useTheme();
  const [kind, setKind] = useState<Kind>("new");
  const [query, setQuery] = useState("");

  const newQuery = useQuery({
    queryKey: ["shop-purchases-new"],
    queryFn: fetchPurchaseNewOrders,
  });
  const usedQuery = useQuery({
    queryKey: ["shop-purchases-used"],
    queryFn: async () => {
      const rows = await fetchPurchaseUsedOrders();
      return Array.isArray(rows) ? rows : [];
    },
  });

  const active = kind === "new" ? newQuery : usedQuery;

  const orders = useMemo<UnifiedOrder[]>(() => {
    if (kind === "new") {
      return ((newQuery.data ?? []) as PurchaseNewOrder[]).map((o) => ({
        ...o,
        kind: "new" as const,
      }));
    }
    return ((usedQuery.data ?? []) as PurchaseUsedOrder[]).map((o) => ({
      ...o,
      kind: "used" as const,
    }));
  }, [kind, newQuery.data, usedQuery.data]);

  const q = query.trim().toLowerCase();
  const visibleOrders = q
    ? orders.filter((o) =>
        (o.items ?? [])
          .map((i) => i.name)
          .join(" ")
          .toLowerCase()
          .includes(q),
      )
    : orders;

  const refresh = useCallback(() => {
    void newQuery.refetch();
    void usedQuery.refetch();
  }, [newQuery, usedQuery]);

  if (active.isLoading && !active.data) {
    return (
      <Screen underHeader scroll={false}>
        <SkeletonRows count={4} />
      </Screen>
    );
  }

  const error = active.error ? describeError(active.error) : null;

  return (
    <Screen underHeader onRefresh={refresh} refreshing={active.isRefetching}>
      <View className="mb-4 mt-3 flex-row gap-2">
        {(
          [
            ["new", "Новые запчасти"],
            ["used", "Б/у запчасти"],
          ] as const
        ).map(([k, label]) => (
          <Chip
            key={k}
            title={label}
            active={kind === k}
            onPress={() => setKind(k)}
          />
        ))}
      </View>

      {orders.length > 0 ? (
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Название запчасти"
          className="mb-3"
        />
      ) : null}

      {error ? (
        <View className="items-center py-8">
          <Text className="text-sm" style={{ color: colors.danger }}>
            {error}
          </Text>
          <Button
            title="Повторить"
            onPress={() => void active.refetch()}
            style={{ marginTop: 12 }}
          />
        </View>
      ) : visibleOrders.length === 0 ? (
        <EmptyState
          icon={<ReceiptText size={26} color={colors.inkFaint} />}
          title={q ? "Ничего не найдено" : "Заказов пока нет"}
          subtitle={
            q
              ? undefined
              : kind === "new"
                ? "Найдите запчасть в поиске и оформите заказ"
                : "Заказы б/у запчастей появятся здесь после покупки"
          }
        />
      ) : (
        visibleOrders.map((order) => <OrderCard key={`${order.kind}-${order.id}`} order={order} />)
      )}
    </Screen>
  );
}
