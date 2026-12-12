import { useMemo, useState } from "react";
import { FlatList, Modal, Pressable, View } from "react-native";
import { useRoute, type RouteProp } from "@react-navigation/native";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { describeError } from "@sg/shared/api/errors";
import {
  Screen,
  SkeletonRows,
  useToast,
} from "@sg/shared/components/ui";
import { useTheme } from "@sg/shared/theme/useTheme";
import { formatDayMonth } from "@sg/shared/utils/format";

import {
  applyAvitoTransition,
  fetchAvitoOrders,
  fetchAvitoTransitions,
  fetchNewPartsOrders,
  fetchOrderStatuses,
  fetchUsedOrders,
  invalidateOrderCaches,
  updateNewPartsOrderItemStatus,
  updateNewPartsOrderStatus,
  updateUsedOrderItemStatus,
  updateUsedOrderStatus,
  type NewPartsOrder,
  type UsedOrder,
} from "../api/sales";
import type { RootStackParamList } from "../navigation/types";
import { AppText as Text } from "@sg/shared/components/ui";

const STATUS_LABELS: Record<string, string> = {
  pending: "Ожидает",
  confirmed: "Подтверждён",
  processing: "В работе",
  assembling: "Комплектуется",
  ready: "Готов",
  shipped: "Отправлен",
  delivered: "Доставлен",
  completed: "Завершён",
  closed: "Закрыт",
  cancelled: "Отменён",
  returned: "Возврат",
  on_confirmation: "На подтверждении",
};

function fmtMoney(v?: number | null): string {
  return `${Math.round(v ?? 0).toLocaleString("ru-RU")} ₽`;
}

export function OrderDetailScreen() {
  const { colors } = useTheme();
  const { show } = useToast();
  const queryClient = useQueryClient();
  const route =
    useRoute<RouteProp<RootStackParamList, "OrderDetail">>();
  const { kind, id } = route.params;

  const used = useQuery({
    queryKey: ["sales", "used"],
    queryFn: fetchUsedOrders,
    enabled: kind === "used",
  });
  const fresh = useQuery({
    queryKey: ["sales", "new"],
    queryFn: fetchNewPartsOrders,
    enabled: kind === "new",
  });
  const avito = useQuery({
    queryKey: ["sales", "avito"],
    queryFn: fetchAvitoOrders,
    enabled: kind === "avito",
  });
  const statuses = useQuery({
    queryKey: ["sales", "statuses"],
    queryFn: fetchOrderStatuses,
  });
  const transitions = useQuery({
    queryKey: ["avito-transitions", id],
    queryFn: () => fetchAvitoTransitions(id),
    enabled: kind === "avito",
  });

  const order = useMemo(() => {
    if (kind === "used")
      return (used.data?.data ?? []).find((o) => o.id === id) ?? null;
    if (kind === "new")
      return (fresh.data?.data ?? []).find((o) => o.id === id) ?? null;
    return (avito.data?.data ?? []).find((o) => o.id === id) ?? null;
  }, [kind, id, used.data, fresh.data, avito.data]);

  const [statusPicker, setStatusPicker] = useState<{
    itemId?: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = () => {
    void invalidateOrderCaches();
    void queryClient.invalidateQueries({ queryKey: ["sales"] });
  };

  const applyStatus = async (statusCode: string, itemId?: number) => {
    setBusy(true);
    try {
      if (kind === "used") {
        if (itemId) await updateUsedOrderItemStatus(id, itemId, statusCode);
        else await updateUsedOrderStatus(id, statusCode);
      } else if (kind === "new") {
        if (itemId) await updateNewPartsOrderItemStatus(id, itemId, statusCode);
        else await updateNewPartsOrderStatus(id, statusCode);
      }
      show("Статус обновлён", "success");
      refresh();
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setBusy(false);
      setStatusPicker(null);
    }
  };

  const applyTransition = async (code: string) => {
    setBusy(true);
    try {
      await applyAvitoTransition(id, code);
      show("Статус Avito обновлён", "success");
      refresh();
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const loading =
    !order && (used.isLoading || fresh.isLoading || avito.isLoading);

  if (loading) {
    return (
      <Screen>
        <SkeletonRows count={6} />
      </Screen>
    );
  }
  if (!order) {
    return (
      <Screen>
        <Text className="py-10 text-center" style={{ color: colors.inkMuted }}>
          Заказ не найден
        </Text>
      </Screen>
    );
  }

  if (kind === "avito") {
    const avitoOrder = order as NonNullable<typeof order>;
    const data = (avitoOrder as { avito_data?: Record<string, unknown> })
      .avito_data;
    return (
      <Screen>
        <Text className="text-lg font-bold" style={{ color: colors.ink }}>
          Avito №{(avitoOrder as { avito_order_id?: string }).avito_order_id}
        </Text>
        <Text className="mt-1 text-sm" style={{ color: colors.inkMuted }}>
          {formatDayMonth((order as { created_at: string }).created_at)} ·{" "}
          {fmtMoney((order as { total_amount?: number }).total_amount)} ·{" "}
          {(order as { is_paid?: boolean }).is_paid ? "Оплачен" : "Не оплачен"}
        </Text>
        <Text
          className="mt-1 text-sm font-medium"
          style={{ color: colors.brand }}
        >
          Статус:{" "}
          {STATUS_LABELS[
            (avitoOrder as { avito_status_code?: string }).avito_status_code ||
              ""
          ] ||
            (avitoOrder as { avito_status_code?: string }).avito_status_code ||
            "—"}
        </Text>
        {data?.items ? (
          <View className="mt-4">
            {(data.items as { name?: string; price?: number; count?: number }[]).map(
              (it, idx) => (
                <View
                  key={idx}
                  className="mb-2 px-3.5 py-3"
                  style={{
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.line,
                    borderRadius: 17,
                  }}
                >
                  <Text className="text-sm" style={{ color: colors.ink }}>
                    {it.name || "Позиция"}
                  </Text>
                  <Text
                    className="mt-0.5 text-xs"
                    style={{ color: colors.inkMuted }}
                  >
                    {it.count ?? 1} шт · {fmtMoney(it.price)}
                  </Text>
                </View>
              ),
            )}
          </View>
        ) : null}
        {(transitions.data ?? []).length > 0 ? (
          <View className="mt-4 gap-2">
            <Text
              className="text-sm font-semibold"
              style={{ color: colors.ink }}
            >
              Действия
            </Text>
            {(transitions.data ?? []).map((t) => (
              <Pressable
                key={t.code}
                disabled={busy}
                onPress={() => void applyTransition(t.code)}
                className="items-center rounded-xl py-3"
                style={{ backgroundColor: colors.brandSoft }}
              >
                <Text
                  className="text-sm font-semibold"
                  style={{ color: colors.brand }}
                >
                  {t.name || t.code}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </Screen>
    );
  }

  const garageOrder = order as UsedOrder | NewPartsOrder;
  const statusList = (statuses.data?.data ?? []).length
    ? (statuses.data?.data ?? []).map((s) => ({ code: s.code, name: s.name }))
    : Object.entries(STATUS_LABELS).map(([code, name]) => ({ code, name }));

  return (
    <Screen>
      <Text className="text-lg font-bold" style={{ color: colors.ink }}>
        Заказ №{garageOrder.id}
      </Text>
      <Text className="mt-1 text-sm" style={{ color: colors.inkMuted }}>
        {formatDayMonth(garageOrder.created_at)} ·{" "}
        {garageOrder.delivery_type === "pickup" ? "Самовывоз" : "Доставка"}
        {garageOrder.delivery_region_name
          ? ` · ${garageOrder.delivery_region_name}`
          : ""}
      </Text>

      <View
        className="mt-3 px-4 py-3"
        style={{
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 17,
        }}
      >
        <Text className="text-base font-semibold" style={{ color: colors.ink }}>
          {garageOrder.buyer_name}
        </Text>
        <Text className="mt-0.5 text-sm" style={{ color: colors.inkMuted }}>
          {garageOrder.buyer_phone}
        </Text>
        {garageOrder.delivery_address ? (
          <Text className="mt-1 text-sm" style={{ color: colors.inkMuted }}>
            {garageOrder.delivery_address}
          </Text>
        ) : null}
        {(garageOrder as UsedOrder).buyer_comment ? (
          <Text
            className="mt-1 text-sm italic"
            style={{ color: colors.inkMuted }}
          >
            {(garageOrder as UsedOrder).buyer_comment}
          </Text>
        ) : null}
      </View>

      <View className="mt-4 flex-row items-center justify-between">
        <Text className="text-sm font-semibold" style={{ color: colors.ink }}>
          Статус:{" "}
          {STATUS_LABELS[garageOrder.status_code] || garageOrder.status_code}
        </Text>
        <Pressable
          onPress={() => setStatusPicker({})}
          className="rounded-lg px-3 py-1.5"
          style={{ backgroundColor: colors.brandSoft }}
        >
          <Text
            className="text-sm font-semibold"
            style={{ color: colors.brand }}
          >
            Изменить
          </Text>
        </Pressable>
      </View>

      <Text className="mb-2 mt-5 text-sm font-semibold" style={{ color: colors.ink }}>
        Позиции ({garageOrder.items.length})
      </Text>
      {garageOrder.items.map((item) => (
        <View
          key={item.id}
          className="mb-2 px-3.5 py-3"
          style={{
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.line,
            borderRadius: 17,
          }}
        >
          <View className="flex-row items-start justify-between">
            <View className="min-w-0 flex-1">
              <Text className="text-sm" style={{ color: colors.ink }}>
                {item.name}
              </Text>
              <Text
                className="mt-0.5 text-xs"
                style={{ color: colors.inkMuted }}
              >
                {[item.brand, item.partnumber].filter(Boolean).join(" · ") ||
                  "—"}
              </Text>
            </View>
            <Text
              className="ml-3 text-sm font-semibold"
              style={{ color: colors.ink }}
            >
              {item.quantity} × {fmtMoney(item.price)}
            </Text>
          </View>
          <View className="mt-2 flex-row items-center justify-between">
            <Text
              className="text-xs font-medium"
              style={{ color: colors.brand }}
            >
              {STATUS_LABELS[item.status_code] || item.status_code}
            </Text>
            <View className="flex-row items-center gap-2">
              {(item as { is_paid?: boolean }).is_paid ? (
                <Text className="text-xs" style={{ color: colors.success }}>
                  Оплачено
                </Text>
              ) : null}
              <Pressable
                onPress={() => setStatusPicker({ itemId: item.id })}
                className="rounded-lg px-2.5 py-1"
                style={{ backgroundColor: colors.brandSoft }}
              >
                <Text
                  className="text-xs font-semibold"
                  style={{ color: colors.brand }}
                >
                  Статус
                </Text>
              </Pressable>
            </View>
          </View>
          {(item as { storage_addresses?: string[] }).storage_addresses
            ?.length ? (
            <Text
              className="mt-1.5 text-xs"
              style={{ color: colors.inkFaint }}
            >
              {(item as { storage_addresses?: string[] }).storage_addresses!.join(
                " · ",
              )}
            </Text>
          ) : null}
        </View>
      ))}

      <View className="mt-2 flex-row items-center justify-between rounded-xl px-3.5 py-3">
        <Text className="text-base font-bold" style={{ color: colors.ink }}>
          Итого
        </Text>
        <Text className="text-base font-bold" style={{ color: colors.ink }}>
          {fmtMoney(garageOrder.total_amount)}
        </Text>
      </View>

      <Modal
        visible={statusPicker !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setStatusPicker(null)}
      >
        <Pressable
          className="flex-1 items-center justify-center bg-black/40 p-6"
          onPress={() => setStatusPicker(null)}
        >
          <Pressable
            className="w-full max-w-sm rounded-2xl p-2"
            style={{ backgroundColor: colors.surface }}
            onPress={(e) => e.stopPropagation()}
          >
            <Text
              className="px-3 pb-2 pt-1 text-base font-semibold"
              style={{ color: colors.ink }}
            >
              Новый статус
            </Text>
            <FlatList
              data={statusList}
              keyExtractor={(s) => s.code}
              style={{ maxHeight: 420 }}
              renderItem={({ item: s }) => (
                <Pressable
                  disabled={busy}
                  onPress={() =>
                    void applyStatus(s.code, statusPicker?.itemId)
                  }
                  className="rounded-xl px-3.5 py-3"
                >
                  <Text className="text-base" style={{ color: colors.ink }}>
                    {s.name}
                  </Text>
                </Pressable>
              )}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}
