import { useMemo, useState } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, View } from "react-native";
import {
  useNavigation,
  type NavigationProp,
  type ParamListBase,
} from "@react-navigation/native";
import {
  ImageOff,
  Minus,
  Pencil,
  Plus,
  ShoppingCart,
  SquareArrowRight,
  Trash2,
} from "lucide-react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  checkoutUsedOrder,
  createShopBasket,
  deleteShopBasket,
  fetchPublicUsedPart,
  fetchShopCart,
  moveShopCartItems,
  removeShopCartItem,
  removeUsedCartItem,
  renameShopBasket,
  updateShopCartItemQty,
  updateUsedCartItemQuantity,
  type ShopBasket,
  type ShopCartItem,
  type UsedCartItem,
} from "../api/partsShop";
import { describeError } from "../api/errors";
import { fetchMyProfile } from "../api/profile";
import { listImageChain } from "../utils/media";
import {
  Button,
  Chip,
  ConfirmDialog,
  EmptyState,
  Screen,
  ScreenHeader,
  Sheet,
  SkeletonRows,
  useToast,
} from "../components/ui";
import { runAfterModalClose } from "../navigation/afterModalClose";
import { useTheme } from "../theme/useTheme";
import { AppText as Text, AppTextInput as TextInput } from "@sg/shared/components/ui";
import {
  cartTotal,
  formatDeliveryText,
  formatMoney,
  formatPhoneInput,
  normalizeFullName,
  truncateRubles,
  validateFullName,
  validatePhone,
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
      className="mb-2 px-4 py-3"
      style={{
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: 17,
      }}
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
            <SquareArrowRight size={18} color={colors.inkMuted} />
          </Pressable>
          <Pressable onPress={onRemove} disabled={busy} hitSlop={8}>
            <Trash2 size={18} color={colors.danger} />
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
            style={{
              backgroundColor: colors.surfaceMuted,
              borderWidth: 1,
              borderColor: colors.line,
            }}
          >
            <Minus size={16} color={colors.ink} />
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
              <Plus size={16} color="#fff" />
            )}
          </Pressable>
        </View>
      </View>
    </View>
  );
}

/** Строка б/у позиции корзины: фото подгружается по product_id (кэш react-query). */
function UsedCartRow({
  item,
  onQty,
  onRemove,
  busy,
}: {
  item: UsedCartItem;
  onQty: (delta: number) => void;
  onRemove: () => void;
  busy: boolean;
}) {
  const { colors } = useTheme();
  const productQuery = useQuery({
    queryKey: ["used-part", item.product_id],
    queryFn: () => fetchPublicUsedPart(Number(item.product_id)),
    enabled: item.product_id != null,
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const chain = listImageChain(
    productQuery.data?.photos?.[0] ?? productQuery.data?.list_photo_url,
  );
  const [imgIdx, setImgIdx] = useState(0);
  const photo = chain[imgIdx] ?? null;

  const unit = Number(item.price ?? 0);
  const sum = unit * item.quantity;

  return (
    <View
      className="mb-2 flex-row gap-3 px-3 py-3"
      style={{
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: 17,
      }}
    >
      <View
        className="items-center justify-center overflow-hidden"
        style={{
          width: 64,
          height: 64,
          borderRadius: 12,
          backgroundColor: colors.surfaceMuted,
        }}
      >
        {photo ? (
          <Image
            source={{ uri: photo }}
            style={{ width: 64, height: 64 }}
            resizeMode="cover"
            onError={() => setImgIdx((i) => i + 1)}
          />
        ) : (
          <ImageOff size={20} color={colors.inkFaint} />
        )}
      </View>
      <View className="min-w-0 flex-1">
        <View className="flex-row items-start justify-between gap-2">
          <View className="min-w-0 flex-1">
            <Text
              className="text-base font-medium"
              style={{ color: colors.ink }}
              numberOfLines={2}
            >
              {item.name ||
                [item.brand, item.partnumber].filter(Boolean).join(" ") ||
                "Б/у запчасть"}
            </Text>
            <Text
              className="mt-0.5 text-xs"
              style={{ color: colors.inkMuted }}
              numberOfLines={1}
            >
              {[item.brand, item.partnumber].filter(Boolean).join(" · ")}
            </Text>
          </View>
          <Pressable onPress={onRemove} disabled={busy} hitSlop={8}>
            <Trash2 size={18} color={colors.danger} />
          </Pressable>
        </View>
        <View className="mt-2 flex-row items-center justify-between">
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
              style={{
                backgroundColor: colors.surfaceMuted,
                borderWidth: 1,
                borderColor: colors.line,
              }}
            >
              <Minus size={15} color={colors.ink} />
            </Pressable>
            <Text
              className="min-w-5 text-center text-base font-semibold"
              style={{ color: colors.ink }}
            >
              {item.quantity}
            </Text>
            <Pressable
              onPress={() => onQty(1)}
              disabled={
                busy ||
                (item.max_quantity != null && item.quantity >= item.max_quantity)
              }
              className="h-8 w-8 items-center justify-center rounded-full"
              style={{
                backgroundColor: colors.surfaceMuted,
                borderWidth: 1,
                borderColor: colors.line,
              }}
            >
              <Plus size={15} color={colors.ink} />
            </Pressable>
          </View>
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
  const usedItems = useMemo(
    () => data?.used_parts_items ?? [],
    [data?.used_parts_items],
  );

  const { data: profile } = useQuery({
    queryKey: ["my-profile"],
    queryFn: fetchMyProfile,
    staleTime: 5 * 60_000,
    retry: 1,
  });

  // Оформление б/у
  const [usedCheckoutOpen, setUsedCheckoutOpen] = useState(false);
  const [ucName, setUcName] = useState<string | null>(null);
  const [ucPhone, setUcPhone] = useState<string | null>(null);
  const [ucDelivery, setUcDelivery] = useState<"pickup" | "transport">("pickup");
  const [ucRegion, setUcRegion] = useState("");
  const [ucCompany, setUcCompany] = useState("");
  const [ucAddress, setUcAddress] = useState("");
  const [ucComment, setUcComment] = useState("");
  const [ucError, setUcError] = useState("");
  const [ucBusy, setUcBusy] = useState(false);

  // Как на сайте: показываем только основную корзину и именные корзины с позициями —
  // пустые (в т.ч. удалённые после оформления заказа) не отображаются.
  const rawBaskets = data?.new_parts_baskets;
  const visibleBaskets = useMemo(
    () =>
      (rawBaskets ?? [])
        .filter(
          (b) =>
            b.is_default || (b.item_count ?? 0) > 0 || (b.items?.length ?? 0) > 0,
        )
        .sort((a, b) => {
          if (a.is_default) return -1;
          if (b.is_default) return 1;
          return (a.name || "").localeCompare(b.name || "", "ru");
        }),
    [rawBaskets],
  );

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

  const usedQtyMutation = useMutation({
    mutationFn: ({ id, qty }: { id: number; qty: number }) =>
      updateUsedCartItemQuantity(id, qty),
    onSuccess: refreshCart,
    onError: (e) => show(describeError(e), "error"),
  });

  const usedRemoveMutation = useMutation({
    mutationFn: (id: number) => removeUsedCartItem(id),
    onSuccess: refreshCart,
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

  const changeUsedQty = (item: UsedCartItem, delta: number) => {
    const next = item.quantity + delta;
    if (next <= 0) {
      usedRemoveMutation.mutate(item.id);
      return;
    }
    const cap = item.max_quantity ?? Number.POSITIVE_INFINITY;
    usedQtyMutation.mutate({ id: item.id, qty: Math.min(next, cap) });
  };

  const usedTotal = usedItems.reduce(
    (sum, item) => sum + Number(item.price ?? 0) * item.quantity,
    0,
  );
  const usedBusy = usedQtyMutation.isPending || usedRemoveMutation.isPending;

  const profileName = profile
    ? [profile.last_name, profile.first_name, profile.patronymic]
        .filter(Boolean)
        .join(" ")
    : "";
  const ucNameValue = ucName ?? profileName;
  const ucPhoneValue =
    ucPhone ?? (profile?.phone ? formatPhoneInput(profile.phone) : "");

  const submitUsedCheckout = async () => {
    setUcError("");
    const nameErr = validateFullName(ucNameValue);
    const phoneErr = validatePhone(ucPhoneValue);
    if (nameErr || phoneErr) {
      setUcError(nameErr || phoneErr);
      return;
    }
    if (ucDelivery === "transport" && !ucAddress.trim()) {
      setUcError("Укажите адрес доставки");
      return;
    }
    if (usedItems.length === 0) {
      setUcError("Корзина б/у пуста");
      return;
    }
    setUcBusy(true);
    try {
      await checkoutUsedOrder({
        recipient_name: normalizeFullName(ucNameValue),
        recipient_phone: ucPhoneValue,
        delivery_type: ucDelivery,
        delivery_address:
          ucDelivery === "transport" ? ucAddress.trim() : undefined,
        delivery_region_name:
          ucDelivery === "transport" ? ucRegion.trim() || undefined : undefined,
        transport_company:
          ucDelivery === "transport" ? ucCompany.trim() || undefined : undefined,
        total_amount: usedTotal,
        buyer_comment: ucComment.trim() || undefined,
        used_cart_item_ids: usedItems.map((i) => i.id),
        items: usedItems.map((i) => ({
          product_id: i.product_id ?? undefined,
          name: i.name || "Б/у запчасть",
          brand: i.brand ?? undefined,
          partnumber: i.partnumber ?? undefined,
          quantity: i.quantity,
          price: Number(i.price ?? 0),
        })),
      });
      setUsedCheckoutOpen(false);
      show("Заказ оформлен — продавец подтвердит его", "success");
      await refreshCart();
      runAfterModalClose(() => navigation.navigate("ClientPurchases"));
    } catch (e) {
      setUcError(describeError(e));
    } finally {
      setUcBusy(false);
    }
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
      {visibleBaskets.map((b) => {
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
            className="flex-row items-center gap-1.5 px-4"
            style={{
              height: 32,
              borderRadius: 16,
              backgroundColor: selected ? colors.brand : colors.surfaceMuted,
              borderWidth: selected ? 0 : 1,
              borderColor: colors.line,
            }}
          >
            <Text
              className="text-xs font-medium"
              style={{ color: selected ? "#fff" : colors.ink }}
              numberOfLines={1}
            >
              {b.name || "Корзина"}
            </Text>
            <Text
              className="text-xs"
              style={{ color: selected ? "#dbeafe" : colors.inkFaint }}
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
        className="flex-row items-center gap-1 px-4"
        style={{
          height: 32,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: colors.line,
          backgroundColor: colors.surface,
        }}
      >
        <Plus size={15} color={colors.brand} />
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
      <ScreenHeader title="Корзина" subtitle="Запчасти под заказ" />
      <View className="mt-3">{basketChips}</View>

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
            <Pencil size={14} color={colors.inkMuted} />
            <Text className="text-xs" style={{ color: colors.inkMuted }}>
              Переименовать
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setDeleteTarget(active)}
            className="flex-row items-center gap-1"
            hitSlop={8}
          >
            <Trash2 size={14} color={colors.danger} />
            <Text className="text-xs" style={{ color: colors.danger }}>
              Удалить корзину
            </Text>
          </Pressable>
        </View>
      ) : null}

      {items.length === 0 && usedItems.length === 0 ? (
        <View className="items-center pt-12">
          <EmptyState
            icon={<ShoppingCart size={30} color={colors.inkFaint} />}
            title="Корзина пуста"
            subtitle="Найдите запчасть по артикулу или VIN — привезём под заказ"
          />
          <Button
            title="Перейти к поиску"
            onPress={() => navigation.navigate("ClientSearch")}
            style={{ marginTop: 24, alignSelf: "center" }}
          />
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

          {usedItems.length > 0 ? (
            <View className="mt-4">
              <Text
                className="mb-2 text-base font-bold"
                style={{ color: colors.ink }}
              >
                Б/у запчасти
              </Text>
              {usedItems.map((item) => (
                <UsedCartRow
                  key={`used-${item.id}`}
                  item={item}
                  busy={usedBusy}
                  onQty={(d) => changeUsedQty(item, d)}
                  onRemove={() => usedRemoveMutation.mutate(item.id)}
                />
              ))}
              <View
                className="mt-2 px-4 py-4"
                style={{
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: 20,
                }}
              >
                <View className="flex-row items-center justify-between">
                  <Text className="text-base" style={{ color: colors.inkMuted }}>
                    Итого б/у
                  </Text>
                  <Text
                    className="text-xl font-bold"
                    style={{ color: colors.brand }}
                  >
                    {formatMoney(usedTotal)}
                  </Text>
                </View>
                <Text className="mt-2 text-xs" style={{ color: colors.inkFaint }}>
                  Продавец подтвердит заказ и сообщит о готовности
                </Text>
                <Button
                  title="Оформить б/у заказ"
                  onPress={() => {
                    setUcError("");
                    setUsedCheckoutOpen(true);
                  }}
                  style={{ marginTop: 16 }}
                />
              </View>
            </View>
          ) : null}

          {items.length > 0 ? (
          <View
            className="mt-4 px-4 py-4"
            style={{
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.line,
              borderRadius: 20,
            }}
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
            <Button
              title={
                active && !active.is_default
                  ? `Оформить «${active.name}»`
                  : "Оформить заказ"
              }
              onPress={() =>
                navigation.navigate("ClientCheckout", {
                  basketId: active?.id,
                })
              }
              style={{ marginTop: 16 }}
            />
          </View>
          ) : null}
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
              className="mb-1 flex-row items-center gap-3 px-4 py-3"
              style={{ backgroundColor: colors.surfaceSubtle, borderRadius: 14 }}
            >
              <ShoppingCart size={18} color={colors.brand} />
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
          className="px-3.5 text-sm"
          style={{
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.line,
            borderRadius: 14,
            color: colors.ink,
            minHeight: 48,
          }}
        />
        <Button
          title={nameSheet?.mode === "rename" ? "Сохранить" : "Создать"}
          onPress={() => nameMutation.mutate()}
          loading={nameMutation.isPending}
          style={{ marginTop: 12 }}
        />
      </Sheet>

      <Sheet
        visible={usedCheckoutOpen}
        title="Оформление б/у заказа"
        onClose={() => setUsedCheckoutOpen(false)}
      >
        <Text className="mb-1.5 text-xs font-medium" style={{ color: colors.inkMuted }}>
          Получатель
        </Text>
        <TextInput
          value={ucNameValue}
          onChangeText={(t: string) => setUcName(t)}
          placeholder="Фамилия Имя Отчество"
          placeholderTextColor={colors.inkFaint}
          autoCapitalize="words"
          className="mb-3 px-3.5 text-sm"
          style={{
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.line,
            borderRadius: 14,
            color: colors.ink,
            minHeight: 48,
          }}
        />
        <Text className="mb-1.5 text-xs font-medium" style={{ color: colors.inkMuted }}>
          Телефон
        </Text>
        <TextInput
          value={ucPhoneValue}
          onChangeText={(t: string) => setUcPhone(formatPhoneInput(t))}
          placeholder="+7 (___) ___-__-__"
          placeholderTextColor={colors.inkFaint}
          keyboardType="phone-pad"
          className="mb-3 px-3.5 text-sm"
          style={{
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.line,
            borderRadius: 14,
            color: colors.ink,
            minHeight: 48,
          }}
        />

        <Text className="mb-1.5 text-xs font-medium" style={{ color: colors.inkMuted }}>
          Способ получения
        </Text>
        <View className="mb-3 flex-row gap-2">
          <Chip
            title="Самовывоз"
            active={ucDelivery === "pickup"}
            onPress={() => setUcDelivery("pickup")}
          />
          <Chip
            title="Транспортная компания"
            active={ucDelivery === "transport"}
            onPress={() => setUcDelivery("transport")}
          />
        </View>

        {ucDelivery === "transport" ? (
          <>
            <TextInput
              value={ucRegion}
              onChangeText={setUcRegion}
              placeholder="Регион / город доставки"
              placeholderTextColor={colors.inkFaint}
          className="mb-3 px-3.5 text-sm"
          style={{
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.line,
            borderRadius: 14,
            color: colors.ink,
            minHeight: 48,
          }}
            />
            <TextInput
              value={ucCompany}
              onChangeText={setUcCompany}
              placeholder="Транспортная компания (СДЭК, Деловые Линии…)"
              placeholderTextColor={colors.inkFaint}
          className="mb-3 px-3.5 text-sm"
          style={{
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.line,
            borderRadius: 14,
            color: colors.ink,
            minHeight: 48,
          }}
            />
            <TextInput
              value={ucAddress}
              onChangeText={setUcAddress}
              placeholder="Адрес доставки"
              placeholderTextColor={colors.inkFaint}
          className="mb-3 px-3.5 text-sm"
          style={{
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.line,
            borderRadius: 14,
            color: colors.ink,
            minHeight: 48,
          }}
            />
          </>
        ) : (
          <Text className="mb-3 text-xs" style={{ color: colors.inkFaint }}>
            Продавец сообщит адрес и время выдачи после подтверждения заказа.
          </Text>
        )}

        <TextInput
          value={ucComment}
          onChangeText={setUcComment}
          placeholder="Комментарий к заказу (необязательно)"
          placeholderTextColor={colors.inkFaint}
          className="mb-3 px-3.5 text-sm"
          style={{
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.line,
            borderRadius: 14,
            color: colors.ink,
            minHeight: 48,
          }}
        />

        {ucError ? (
          <Text className="mb-2 text-sm" style={{ color: colors.danger }}>
            {ucError}
          </Text>
        ) : null}

        <View className="mb-3 flex-row items-center justify-between">
          <Text className="text-base" style={{ color: colors.inkMuted }}>
            Итого
          </Text>
          <Text className="text-xl font-bold" style={{ color: colors.brand }}>
            {formatMoney(usedTotal)}
          </Text>
        </View>

        <Button
          title="Оформить заказ"
          loading={ucBusy}
          onPress={() => void submitUsedCheckout()}
        />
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
