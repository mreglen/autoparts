import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import {
  CheckCircle2,
  Minus,
  Plus,
  ShoppingCart,
  SquareArrowRight,
} from "lucide-react-native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  addShopPartToCart,
  createShopBasket,
  DEFAULT_BUYER_MARKUP_PERCENT,
  ensureShopBasketByName,
  fetchShopCart,
  fetchShopSiteConfig,
  removeShopCartItem,
  updateShopCartItemQty,
  type AddShopCartItemPayload,
  type ShopBasket,
  type ShopCartItem,
} from "../api/partsShop";
import { describeError } from "../api/errors";
import {
  DetailHeader,
  Screen,
  SectionHeader,
  Sheet,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { AppText as Text, AppTextInput as TextInput } from "@sg/shared/components/ui";
import {
  applyMarkup,
  collectAnalogs,
  formatDeliveryText,
  formatMoney,
  inStockStocks,
  partArticle,
  partBrand,
  partTitle,
  type ShopStockData,
} from "../utils/partsShop";

type DetailRoute = RouteProp<RootStackParamList, "ClientPartDetail">;

function useBuyerMarkup(): number {
  const { data } = useQuery({
    queryKey: ["shop-markup"],
    queryFn: fetchShopSiteConfig,
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const value = Number(data?.new_parts_markup_percent);
  return Number.isFinite(value) && value >= 0
    ? value
    : DEFAULT_BUYER_MARKUP_PERCENT;
}

function cartQtyFor(cartItems: ShopCartItem[], stockId: string): ShopCartItem | null {
  return (
    cartItems.find(
      (i) => i.stock_id && String(i.stock_id) === stockId && i.available !== false,
    ) ?? null
  );
}

export function ClientPartDetailScreen() {
  const { colors } = useTheme();
  const { show } = useToast();
  const route = useRoute<DetailRoute>();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { part, basketName } = route.params;
  const queryClient = useQueryClient();
  const markup = useBuyerMarkup();
  const [busy, setBusy] = useState<string | null>(null);
  const [pickerFor, setPickerFor] = useState<ShopStockData | null>(null);
  const [newBasketName, setNewBasketName] = useState("");

  const { data: cart } = useQuery({
    queryKey: ["shop-cart"],
    queryFn: fetchShopCart,
    staleTime: 15_000,
  });
  const baskets = cart?.new_parts_baskets ?? [];
  // Позиция может лежать в любой корзине — степпер ищет её по всем.
  const cartItems =
    baskets.length > 0
      ? baskets.flatMap((b) => b.items ?? [])
      : (cart?.new_parts_items ?? []);

  const stocks = useMemo(() => {
    const mapped = inStockStocks(part);
    return mapped
      .map((s) => ({ ...s, buyer_price: applyMarkup(s.price, markup) }))
      .sort((a, b) => {
        if (a.is_preferred !== b.is_preferred) return a.is_preferred ? -1 : 1;
        if (a.buyer_price !== b.buyer_price) return a.buyer_price - b.buyer_price;
        return a.available_count - b.available_count;
      });
  }, [part, markup]);

  const analogs = useMemo(() => collectAnalogs([part]), [part]);

  const refreshCart = () =>
    queryClient.invalidateQueries({ queryKey: ["shop-cart"] });

  const buildPayload = (stock: ShopStockData): AddShopCartItemPayload => ({
    brand: partBrand(part) || "—",
    partnumber: partArticle(part) || "—",
    name: partTitle(part) || partArticle(part) || "Запчасть",
    quantity: 1,
    price: applyMarkup(stock.price, markup),
    supplier_unit_price: stock.price,
    stock_id: stock.stock_id,
    max_quantity: stock.available_count,
    guid: part.guid,
    delivery_start: stock.delivery_start ?? undefined,
    delivery_end: stock.delivery_end ?? undefined,
  });

  const addToBasket = async (
    stock: ShopStockData,
    basket: ShopBasket | null,
  ) => {
    setBusy(stock.stock_id);
    try {
      await addShopPartToCart({
        ...buildPayload(stock),
        basket_id: basket && !basket.is_default ? basket.id : undefined,
      });
      await refreshCart();
      show(
        basket && !basket.is_default
          ? `Добавлено в корзину «${basket.name}»`
          : "Добавлено в корзину",
        "success",
      );
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setBusy(null);
    }
  };

  const changeQty = async (stock: ShopStockData, delta: number) => {
    const existing = cartQtyFor(cartItems, stock.stock_id);
    const key = stock.stock_id;
    setBusy(key);
    try {
      if (!existing) {
        if (delta <= 0) return;
        // Из VIN-каталога — в корзину под этот автомобиль (как на сайте).
        const target = basketName
          ? await ensureShopBasketByName(basketName)
          : null;
        setBusy(null);
        await addToBasket(stock, target);
        return;
      }
      const next = existing.quantity + delta;
      if (next <= 0) {
        await removeShopCartItem(existing.id);
      } else {
        await updateShopCartItemQty(existing.id, Math.min(next, stock.available_count));
      }
      await refreshCart();
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setBusy(null);
    }
  };

  const addToNewBasket = async (stock: ShopStockData, name: string) => {
    try {
      const basket = await createShopBasket(name);
      await refreshCart();
      await addToBasket(stock, basket);
    } catch (e) {
      show(describeError(e), "error");
    }
  };

  const submitNewBasket = () => {
    const stock = pickerFor;
    const name = newBasketName.trim();
    if (!stock || !name) return;
    setPickerFor(null);
    void addToNewBasket(stock, name);
  };

  const minBuyerPrice = stocks.length
    ? Math.min(...stocks.map((s) => s.buyer_price))
    : 0;

  return (
    <Screen>
      <DetailHeader
        title={partTitle(part) || partArticle(part) || "Запчасть"}
        onBack={() => navigation.goBack()}
      />
      <View
        className="mb-4 mt-3 px-4 py-4"
        style={{
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 20,
        }}
      >
        <Text className="text-sm" style={{ color: colors.inkMuted }}>
          {[partBrand(part), partArticle(part)].filter(Boolean).join(" · ")}
        </Text>
        <Text className="mt-1 text-lg font-bold" style={{ color: colors.ink }}>
          {partTitle(part) || partArticle(part) || "Запчасть"}
        </Text>
        {minBuyerPrice > 0 ? (
          <Text className="mt-2 text-xl font-bold" style={{ color: colors.brand }}>
            {formatMoney(minBuyerPrice)}
            <Text className="text-sm font-normal" style={{ color: colors.inkMuted }}>
              {" "}
              · от поставщика, с доставкой
            </Text>
          </Text>
        ) : null}
      </View>

      {stocks.length === 0 ? (
        <Text className="py-8 text-center text-sm" style={{ color: colors.inkMuted }}>
          Сейчас нет предложений с доставкой. Попробуйте позже.
        </Text>
      ) : (
        stocks.map((stock) => {
          const existing = cartQtyFor(cartItems, stock.stock_id);
          const qty = existing?.quantity ?? 0;
          const isBusy = busy === stock.stock_id;
          return (
            <View
              key={stock.stock_id}
              className="mb-2 px-4 py-3"
              style={{
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: 17,
              }}
            >
              <View className="flex-row items-center justify-between">
                <View className="min-w-0 flex-1">
                  <Text className="text-base font-semibold" style={{ color: colors.ink }}>
                    {formatMoney(stock.buyer_price)}
                  </Text>
                  <Text className="mt-0.5 text-xs" style={{ color: colors.inkMuted }}>
                    {[
                      `Доступно: ${stock.available_count}`,
                      formatDeliveryText(stock.delivery_start, stock.delivery_end),
                    ].join(" · ")}
                  </Text>
                </View>
                {qty > 0 ? (
                  <View className="flex-row items-center gap-3">
                    <Pressable
                      onPress={() => void changeQty(stock, -1)}
                      disabled={isBusy}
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
                      {qty}
                    </Text>
                    <Pressable
                      onPress={() => void changeQty(stock, 1)}
                      disabled={isBusy || qty >= stock.available_count}
                      className="h-8 w-8 items-center justify-center rounded-full"
                      style={{
                        backgroundColor:
                          qty >= stock.available_count ? colors.line : colors.brand,
                      }}
                    >
                      {isBusy ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : (
                        <Plus size={16} color="#fff" />
                      )}
                    </Pressable>
                  </View>
                ) : (
                  <View className="flex-row items-center gap-2">
                    <Pressable
                      onPress={() => void changeQty(stock, 1)}
                      disabled={isBusy}
                      className="items-center justify-center px-4"
                      style={{
                        height: 36,
                        borderRadius: 18,
                        backgroundColor: colors.brand,
                      }}
                    >
                      {isBusy ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : (
                        <Text className="font-semibold text-white">В корзину</Text>
                      )}
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        setNewBasketName("");
                        setPickerFor(stock);
                      }}
                      disabled={isBusy}
                      className="h-9 w-9 items-center justify-center"
                      style={{
                        backgroundColor: colors.surfaceMuted,
                        borderWidth: 1,
                        borderColor: colors.line,
                        borderRadius: 14,
                      }}
                    >
                      <SquareArrowRight size={18} color={colors.ink} />
                    </Pressable>
                  </View>
                )}
              </View>
            </View>
          );
        })
      )}

      {analogs.length > 0 ? (
        <>
          <View className="mt-5"><SectionHeader title="Аналоги" /></View>
          {analogs.slice(0, 8).map((a) => {
            const aMin = inStockStocks(a)[0];
            return (
              <View
                key={String(a.guid || `${a.brand}|${a.partnumber}`)}
                className="mb-1 flex-row items-center justify-between px-4 py-3"
                style={{
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: 14,
                }}
              >
                <View className="min-w-0 flex-1">
                  <Text className="text-sm" style={{ color: colors.inkMuted }} numberOfLines={1}>
                    {[partBrand(a), partArticle(a)].filter(Boolean).join(" · ")}
                  </Text>
                  <Text className="text-base" style={{ color: colors.ink }} numberOfLines={1}>
                    {partTitle(a) || partArticle(a) || "Запчасть"}
                  </Text>
                </View>
                {aMin ? (
                  <Text className="ml-3 text-sm font-medium" style={{ color: colors.brand }}>
                    {formatMoney(applyMarkup(aMin.price, markup))}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </>
      ) : null}

      <Sheet
        visible={pickerFor != null}
        title="В какую корзину добавить?"
        onClose={() => setPickerFor(null)}
      >
        {baskets.map((b) => (
          <Pressable
            key={b.id}
            onPress={() => {
              const stock = pickerFor;
              setPickerFor(null);
              if (stock) void addToBasket(stock, b);
            }}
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
        ))}
        <View
          className="mt-2 flex-row items-center gap-2 px-4"
          style={{
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.line,
            borderRadius: 14,
            minHeight: 48,
          }}
        >
          <Plus size={18} color={colors.inkMuted} />
          <TextInput
            value={newBasketName}
            onChangeText={setNewBasketName}
            placeholder="Новая корзина"
            placeholderTextColor={colors.inkFaint}
            returnKeyType="done"
            onSubmitEditing={submitNewBasket}
            className="flex-1 py-3 text-base"
            style={{ color: colors.ink }}
          />
          <Pressable
            onPress={submitNewBasket}
            disabled={!newBasketName.trim()}
            hitSlop={8}
          >
            <CheckCircle2
              size={24}
              color={newBasketName.trim() ? colors.brand : colors.inkFaint}
            />
          </Pressable>
        </View>
      </Sheet>
    </Screen>
  );
}
