import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  useNavigation,
  type NavigationProp,
  type ParamListBase,
} from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  createShopBasket,
  deleteShopBasket,
  fetchShopCart,
  moveShopCartItems,
  removeShopCartItem,
  renameShopBasket,
  updateShopCartItemQty,
  type ShopBasket,
  type ShopCartItem,
} from "../api/partsShop";
import { describeError } from "../api/errors";
import {
  ConfirmDialog,
  Screen,
  Sheet,
  SkeletonRows,
  useToast,
} from "../components/ui";
import { useTheme } from "../theme/useTheme";
import {
  cartTotal,
  formatDeliveryText,
  formatMoney,
  truncateRubles,
} from "../utils/partsShop";

function CartRow({
  item,
  onQty,
  onRemove,
  onMove,
  busy,
}: {
  item: ShopCartItem;
  onQty: (delta: number) => void;
  onRemove: () => void;
  onMove: () => void;
  busy: boolean;
}) {
  const { colors } = useTheme();
  const unit = truncateRubles(Number(item.price ?? 0));
  const sum = unit * item.quantity;
  const unavailable = item.available === false;

  return (
    <View
      className="mb-2 rounded-xl px-4 py-3"
      style={{ backgroundColor: colors.surfaceSubtle }}
    >
      <View className="flex-row items-start justify-between gap-3">
        <View className="min-w-0 flex-1">
          <Text className="text-base font-medium" style={{ color: colors.ink }} numberOfLines={2}>
            {item.name || [item.brand, item.partnumber].filter(Boolean).join(" ") || "Запчасть"}
          </Text>
          <Text className="mt-0.5 text-xs" style={{ color: colors.inkMuted }} numberOfLines={1}>
            {[item.brand, item.partnumber].filter(Boolean).join(" · ")}
          </Text>
          <Text className="mt-1 text-xs" style={{ color: colors.inkFaint }}>
            {[
              formatDeliveryText(item.delivery_start, item.delivery_end),
              unavailable ? "Нет в наличии" : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </View>
        <View className="flex-row items-center gap-4">
          <Pressable onPress={onMove} disabled={busy} hitSlop={8}>
            <Ionicons
              name="file-tray-stacked-outline"
              size={18}
              color={colors.inkMuted}
            />
          </Pressable>
          <Pressable onPress={onRemove} disabled={busy} hitSlop={8}>
            <Ionicons name="trash-outline" size={18} color={colors.danger} />
          </Pressable>
        </View>
      </View>
      <View className="mt-3 flex-row items-center justify-between">
        <Text className="text-sm" style={{ color: colors.inkMuted }}>
          {formatMoney(unit)} × {item.quantity} ={" "}
          <Text className="font-semibold" style={{ color: colors.ink }}>
            {formatMoney(sum)}
          </Text>
        </Text>
        <View className="flex-row items-center gap-3">
          <Pressable
            onPress={() => onQty(-1)}
            disabled={busy}
            className="h-8 w-8 items-center justify-center rounded-full"
            style={{ backgroundColor: colors.line }}
          >
            <Ionicons name="remove" size={16} color={colors.ink} />
          </Pressable>
          <Text className="w-6 text-center text-base font-semibold" style={{ color: colors.ink }}>
            {item.quantity}
          </Text>
          <Pressable
            onPress={() => onQty(1)}
            disabled={busy || (item.max_quantity != null && item.quantity >= item.max_quantity)}
            className="h-8 w-8 items-center justify-center rounded-full"
            style={{
              backgroundColor:
                item.max_quantity != null && item.quantity >= item.max_quantity
                  ? colors.line
                  : colors.brand,
            }}
          >
            {busy ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Ionicons name="add" size={16} color="#fff" />
            )}
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export function ClientCartScreen() {
  const { colors } = useTheme();
  const { show } = useToast();
  const navigation = useNavigation<NavigationProp<ParamListBase>>();
  const queryClient = useQueryClient();

  const [activeBasketId, setActiveBasketId] = useState<number | null>(null);
  const [nameSheet, setNameSheet] = useState<
    { mode: "create" } | { mode: "rename"; basket: ShopBasket } | null
  >(null);
  const [nameValue, setNameValue] = useState("");
  const [moveItem, setMoveItem] = useState<ShopCartItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ShopBasket | null>(null);
  const [deleting, setDeleting] = useState(false);

  const { data, isLoading, isRefetching, refetch } = useQuery({
    queryKey: ["shop-cart"],
    queryFn: fetchShopCart,
    staleTime: 15_000,
  });

  const baskets = data?.new_parts_baskets ?? [];
  const fallbackItems =
    baskets.length === 0 ? (data?.new_parts_items ?? []) : [];

  const refreshCart = () =>
    queryClient.invalidateQueries({ queryKey: ["shop-cart"] });

  // Активная корзина: выбранная, иначе дефолтная; исчезнувшая — fallback на дефолтную.
  const active =
    baskets.find((b) => b.id === activeBasketId) ??
    baskets.find((b) => b.is_default) ??
    baskets[0] ??
    null;

  const items = active?.items ?? fallbackItems;

  const qtyMutation = useMutation({
    mutationFn: ({ id, qty }: { id: number; qty: number }) =>
      updateShopCartItemQty(id, qty),
    onSuccess: refreshCart,
    onError: (e) => show(describeError(e), "error"),
  });

  const removeMutation = useMutation({
    mutationFn: (id: number) => removeShopCartItem(id),
    onSuccess: refreshCart,
    onError: (e) => show(describeError(e), "error"),
  });

  const moveMutation = useMutation({
    mutationFn: ({ ids, basketId }: { ids: number[]; basketId: number }) =>
      moveShopCartItems(ids, basketId),
    onSuccess: () => {
      setMoveItem(null);
      refreshCart();
    },
    onError: (e) => show(describeError(e), "error"),
  });

  const nameMutation = useMutation({
    mutationFn: () => {
      const name = nameValue.trim();
      if (nameSheet?.mode === "rename") {
        return renameShopBasket(nameSheet.basket.id, name);
      }
      return createShopBasket(name || undefined);
    },
    onSuccess: () => {
      setNameSheet(null);
      setNameValue("");
      refreshCart();
    },
    onError: (e) => show(describeError(e), "error"),
  });

  const total = cartTotal(items);
  const busy = qtyMutation.isPending || removeMutation.isPending;

  const changeQty = (item: ShopCartItem, delta: number) => {
    const next = item.quantity + delta;
    if (next <= 0) {
      removeMutation.mutate(item.id);
      return;
    }
    const cap = item.max_quantity ?? Number.POSITIVE_INFINITY;
    qtyMutation.mutate({ id: item.id, qty: Math.min(next, cap) });
  };

  const handleDeleteBasket = async () => {
    const target = deleteTarget;
    if (!target || deleting) return;
    setDeleting(true);
    try {
      for (const item of target.items ?? []) {
        await removeShopCartItem(item.id);
      }
      await deleteShopBasket(target.id);
      if (activeBasketId === target.id) setActiveBasketId(null);
      setDeleteTarget(null);
      await refreshCart();
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setDeleting(false);
    }
  };

  const moveTargets = baskets.filter(
    (b) => active && b.id !== active.id,
  );

  const basketChips = (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      className="mb-3"
      contentContainerStyle={{ gap: 8, paddingRight: 8 }}
    >
      {baskets.map((b) => {
        const selected = active?.id === b.id;
        return (
          <Pressable
            key={b.id}
            onPress={() => setActiveBasketId(b.id)}
            onLongPress={() => {
              if (b.is_default) return;
              setNameValue(b.name);
              setNameSheet({ mode: "rename", basket: b });
            }}
            className="flex-row items-center gap-1.5 rounded-full px-4 py-2"
            style={{
              backgroundColor: selected ? colors.brand : colors.surfaceSubtle,
            }}
          >
            <Text
              className="text-sm font-medium"
              style={{ color: selected ? "#fff" : colors.ink }}
              numberOfLines={1}
            >
              {b.name || "Корзина"}
            </Text>
            <Text
              className="text-xs"
              style={{ color: selected ? "#fff" : colors.inkFaint }}
            >
              {b.item_count ?? b.items?.length ?? 0}
            </Text>
          </Pressable>
        );
      })}
      <Pressable
        onPress={() => {
          setNameValue("");
          setNameSheet({ mode: "create" });
        }}
        className="flex-row items-center gap-1 rounded-full px-4 py-2"
        style={{ borderWidth: 1, borderColor: colors.line }}
      >
        <Ionicons name="add" size={16} color={colors.brand} />
        <Text className="text-sm font-medium" style={{ color: colors.brand }}>
          Новая
        </Text>
      </Pressable>
    </ScrollView>
  );

  if (isLoading) {
    return (
      <Screen scroll={false}>
        <SkeletonRows count={3} />
      </Screen>
    );
  }

  return (
    <Screen onRefresh={() => void refetch()} refreshing={isRefetching}>
      {basketChips}

      {active && !active.is_default ? (
        <View className="mb-3 flex-row items-center gap-4">
          <Pressable
            onPress={() => {
              setNameValue(active.name);
              setNameSheet({ mode: "rename", basket: active });
            }}
            className="flex-row items-center gap-1"
            hitSlop={8}
          >
            <Ionicons name="pencil-outline" size={14} color={colors.inkMuted} />
            <Text className="text-xs" style={{ color: colors.inkMuted }}>
              Переименовать
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setDeleteTarget(active)}
            className="flex-row items-center gap-1"
            hitSlop={8}
          >
            <Ionicons name="trash-outline" size={14} color={colors.danger} />
            <Text className="text-xs" style={{ color: colors.danger }}>
              Удалить корзину
            </Text>
          </Pressable>
        </View>
      ) : null}

      {items.length === 0 ? (
        <View className="items-center pt-12">
          <Ionicons name="cart-outline" size={44} color={colors.inkFaint} />
          <Text className="mt-3 text-base font-medium" style={{ color: colors.ink }}>
            Корзина пуста
          </Text>
          <Text className="mt-1 text-center text-sm" style={{ color: colors.inkMuted }}>
            Найдите запчасть по артикулу или VIN — привезём под заказ.
          </Text>
          <Pressable
            onPress={() => navigation.navigate("ClientSearch")}
            className="mt-6 rounded-xl px-6 py-3"
            style={{ backgroundColor: colors.brand }}
          >
            <Text className="font-semibold text-white">Перейти к поиску</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {items.map((item) => (
            <CartRow
              key={item.id}
              item={item}
              busy={busy}
              onQty={(d) => changeQty(item, d)}
              onRemove={() => removeMutation.mutate(item.id)}
              onMove={() => setMoveItem(item)}
            />
          ))}

          <View
            className="mt-4 rounded-xl px-4 py-4"
            style={{ backgroundColor: colors.surfaceSubtle }}
          >
            <View className="flex-row items-center justify-between">
              <Text className="text-base" style={{ color: colors.inkMuted }}>
                Итого
              </Text>
              <Text className="text-xl font-bold" style={{ color: colors.brand }}>
                {formatMoney(total)}
              </Text>
            </View>
            <Text className="mt-2 text-xs" style={{ color: colors.inkFaint }}>
              Самовывоз · оплата после подтверждения наличия
            </Text>
            <Pressable
              onPress={() =>
                navigation.navigate("ClientCheckout", {
                  basketId: active?.id,
                })
              }
              className="mt-4 items-center rounded-xl py-3.5"
              style={{ backgroundColor: colors.brand }}
            >
              <Text className="text-base font-semibold text-white">
                {active && !active.is_default
                  ? `Оформить «${active.name}»`
                  : "Оформить заказ"}
              </Text>
            </Pressable>
          </View>
        </>
      )}

      <Sheet
        visible={moveItem != null}
        title="Переместить в корзину"
        onClose={() => setMoveItem(null)}
      >
        {moveTargets.length === 0 ? (
          <Text className="py-2 text-sm" style={{ color: colors.inkMuted }}>
            Нет других корзин — создайте новую кнопкой «+ Новая».
          </Text>
        ) : (
          moveTargets.map((b) => (
            <Pressable
              key={b.id}
              onPress={() => {
                if (moveItem) {
                  moveMutation.mutate({
                    ids: [moveItem.id],
                    basketId: b.id,
                  });
                }
              }}
              disabled={moveMutation.isPending}
              className="mb-1 flex-row items-center gap-3 rounded-xl px-4 py-3"
              style={{ backgroundColor: colors.surfaceSubtle }}
            >
              <Ionicons name="cart-outline" size={18} color={colors.brand} />
              <Text
                className="min-w-0 flex-1 text-base"
                style={{ color: colors.ink }}
                numberOfLines={1}
              >
                {b.name || "Корзина"}
              </Text>
              <Text className="text-xs" style={{ color: colors.inkFaint }}>
                {b.item_count ?? b.items?.length ?? 0} поз.
              </Text>
            </Pressable>
          ))
        )}
      </Sheet>

      <Sheet
        visible={nameSheet != null}
        title={nameSheet?.mode === "rename" ? "Переименовать корзину" : "Новая корзина"}
        onClose={() => setNameSheet(null)}
      >
        <TextInput
          value={nameValue}
          onChangeText={setNameValue}
          placeholder="Название корзины"
          placeholderTextColor={colors.inkFaint}
          autoFocus
          returnKeyType="done"
          onSubmitEditing={() => {
            if (nameValue.trim()) nameMutation.mutate();
          }}
          className="rounded-xl px-4 py-3 text-base"
          style={{ backgroundColor: colors.surfaceSubtle, color: colors.ink }}
        />
        <Pressable
          onPress={() => nameMutation.mutate()}
          disabled={nameMutation.isPending}
          className="mt-3 items-center rounded-xl py-3.5"
          style={{ backgroundColor: colors.brand }}
        >
          {nameMutation.isPending ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text className="font-semibold text-white">
              {nameSheet?.mode === "rename" ? "Сохранить" : "Создать"}
            </Text>
          )}
        </Pressable>
      </Sheet>

      <ConfirmDialog
        visible={deleteTarget != null}
        title={`Удалить корзину «${deleteTarget?.name ?? ""}»?`}
        message={
          (deleteTarget?.items?.length ?? 0) > 0
            ? "Все позиции из неё будут удалены."
            : undefined
        }
        confirmLabel={deleting ? "Удаление…" : "Удалить"}
        destructive
        onConfirm={() => void handleDeleteBasket()}
        onCancel={() => setDeleteTarget(null)}
      />
    </Screen>
  );
}
