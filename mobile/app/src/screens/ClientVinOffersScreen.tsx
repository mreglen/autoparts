import { useMemo } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";

import { describeError } from "../api/errors";
import {
  DEFAULT_BUYER_MARKUP_PERCENT,
  fetchShopSiteConfig,
  searchShopParts,
  type ShopPart,
} from "../api/partsShop";
import { vinVehicleTitle } from "../api/laximo";
import { Screen } from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { buildVinBasketName } from "../utils/vinBasket";
import {
  applyMarkup,
  dedupeParts,
  formatDeliveryText,
  formatMoney,
  getMinPrice,
  getStockCount,
  partArticle,
  partBrand,
  partTitle,
} from "../utils/partsShop";

type OffersRoute = RouteProp<RootStackParamList, "ClientVinOffers">;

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

export function ClientVinOffersScreen() {
  const { colors } = useTheme();
  const route = useRoute<OffersRoute>();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { vehicle, oem, name } = route.params;
  const markup = useBuyerMarkup();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["shop-vin-offers", oem],
    queryFn: () => searchShopParts(oem),
    staleTime: 60_000,
  });

  const parts = useMemo(() => {
    const raw = data?.PartsList?.Part;
    const list = raw ? (Array.isArray(raw) ? raw : [raw]) : [];
    return dedupeParts(list);
  }, [data]);

  const basketName = vehicle ? buildVinBasketName(vehicle) : undefined;

  const openPart = (part: ShopPart) => {
    navigation.navigate("ClientPartDetail", { part, basketName });
  };

  return (
    <Screen>
      <View
        className="mb-4 rounded-xl px-4 py-3"
        style={{ backgroundColor: colors.surfaceSubtle }}
      >
        <Text className="text-sm" style={{ color: colors.inkMuted }}>
          OEM {oem}
        </Text>
        <Text
          className="mt-0.5 text-base font-semibold"
          style={{ color: colors.ink }}
          numberOfLines={2}
        >
          {name || "Предложения"}
        </Text>
        {vehicle ? (
          <View className="mt-2 flex-row items-center gap-2">
            <Ionicons name="car-outline" size={14} color={colors.inkFaint} />
            <Text
              className="text-xs"
              style={{ color: colors.inkFaint }}
              numberOfLines={1}
            >
              {vinVehicleTitle(vehicle)}
            </Text>
          </View>
        ) : null}
      </View>

      {isLoading ? (
        <View className="items-center py-10">
          <ActivityIndicator color={colors.brand} />
          <Text className="mt-3 text-sm" style={{ color: colors.inkMuted }}>
            Ищем предложения…
          </Text>
        </View>
      ) : error ? (
        <View className="items-center py-10 px-6">
          <Ionicons
            name="cloud-offline-outline"
            size={36}
            color={colors.inkFaint}
          />
          <Text
            className="mt-3 text-center text-sm"
            style={{ color: colors.inkMuted }}
          >
            {describeError(error)}
          </Text>
          <Pressable
            onPress={() => void refetch()}
            className="mt-4 rounded-xl px-5 py-2.5"
            style={{ backgroundColor: colors.brand }}
          >
            <Text className="font-semibold text-white">Повторить</Text>
          </Pressable>
        </View>
      ) : parts.length === 0 ? (
        <View className="items-center py-10 px-6">
          <Ionicons name="search-outline" size={36} color={colors.inkFaint} />
          <Text
            className="mt-3 text-center text-sm"
            style={{ color: colors.inkMuted }}
          >
            По этому OEM-номеру нет предложений.
          </Text>
        </View>
      ) : (
        parts.map((part) => {
          const stocks = Array.isArray(part.stocks?.stock)
            ? part.stocks.stock
            : part.stocks?.stock
              ? [part.stocks.stock]
              : [];
          const deliverable = stocks.filter(
            (s) =>
              s &&
              (s.deliveryStart ?? s.delivery_start) &&
              (s.deliveryEnd ?? s.delivery_end),
          );
          const earliest = deliverable
            .slice()
            .sort(
              (a, b) =>
                new Date(a.deliveryStart ?? a.delivery_start ?? 0).getTime() -
                new Date(b.deliveryStart ?? b.delivery_start ?? 0).getTime(),
            )[0];
          const deliveryText = earliest
            ? formatDeliveryText(
                earliest.deliveryStart ?? earliest.delivery_start,
                earliest.deliveryEnd ?? earliest.delivery_end,
              )
            : null;
          const count = getStockCount(part);
          const price = applyMarkup(getMinPrice(part), markup);
          return (
            <Pressable
              key={`${partBrand(part)}|${partArticle(part)}`}
              onPress={() => openPart(part)}
              className="mb-2 rounded-xl px-4 py-3"
              style={{ backgroundColor: colors.surfaceSubtle }}
            >
              <View className="flex-row items-start justify-between gap-3">
                <View className="min-w-0 flex-1">
                  <Text
                    className="text-sm"
                    style={{ color: colors.inkMuted }}
                    numberOfLines={1}
                  >
                    {[partBrand(part), partArticle(part)]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                  <Text
                    className="mt-0.5 text-base font-medium"
                    style={{ color: colors.ink }}
                    numberOfLines={2}
                  >
                    {partTitle(part) || partArticle(part) || "Запчасть"}
                  </Text>
                  <Text
                    className="mt-1 text-xs"
                    style={{ color: colors.inkFaint }}
                  >
                    {[
                      count > 0 ? `В наличии: ${count}` : null,
                      deliveryText ? `Поставка: ${deliveryText}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                </View>
                <View className="items-end">
                  <Text
                    className="text-base font-semibold"
                    style={{ color: colors.brand }}
                  >
                    {price > 0 ? formatMoney(price) : "—"}
                  </Text>
                  <Ionicons
                    name="chevron-forward"
                    size={16}
                    color={colors.inkFaint}
                  />
                </View>
              </View>
            </Pressable>
          );
        })
      )}
    </Screen>
  );
}
