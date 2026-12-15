import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import {
  CarFront,
  ChevronRight,
  CloudOff,
  Search,
  SearchX,
  XCircle,
} from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";

import {
  DEFAULT_BUYER_MARKUP_PERCENT,
  fetchShopSiteConfig,
  searchShopParts,
  type ShopPart,
} from "../api/partsShop";
import { describeError } from "../api/errors";
import { Button, Chip, Screen, ScreenHeader, SectionHeader, Sheet } from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import {
  applyMarkup,
  collectAnalogs,
  dedupeParts,
  formatDeliveryText,
  formatMoney,
  getMinPrice,
  getStockCount,
  normalizeArticle,
  partArticle,
  partBrand,
  partDedupeKey,
  partTitle,
  splitOriginalAndAnalogs,
} from "../utils/partsShop";
import { normalizeVinForLookupOrNull, sanitizeVinInput } from "../utils/vehicleLookup";
import { AppText as Text, AppTextInput as TextInput } from "@sg/shared/components/ui";

const QUICK_CHIPS = [
  "тормозные колодки",
  "масляный фильтр",
  "ремень ГРМ",
  "свечи зажигания",
  "фильтр салона",
  "KYB",
];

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

function partCardKey(part: ShopPart): string {
  return partDedupeKey(part) || `${part.brand}|${part.partnumber || part.article}`;
}

function PartCard({
  part,
  markup,
  onPress,
}: {
  part: ShopPart;
  markup: number;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const minPrice = getMinPrice(part);
  const price = applyMarkup(minPrice, markup);
  const stocks = Array.isArray(part.stocks?.stock)
    ? part.stocks.stock
    : part.stocks?.stock
      ? [part.stocks.stock]
      : [];
  const deliverable = stocks.filter(
    (s) => s && (s.deliveryStart ?? s.delivery_start) && (s.deliveryEnd ?? s.delivery_end),
  );
  const earliestStock = deliverable
    .slice()
    .sort(
      (a, b) =>
        new Date(a.deliveryStart ?? a.delivery_start ?? 0).getTime() -
        new Date(b.deliveryStart ?? b.delivery_start ?? 0).getTime(),
    )[0];
  const deliveryText = earliestStock
    ? formatDeliveryText(
        earliestStock.deliveryStart ?? earliestStock.delivery_start,
        earliestStock.deliveryEnd ?? earliestStock.delivery_end,
      )
    : null;
  const count = getStockCount(part);

  return (
    <Pressable
      onPress={onPress}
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
          <Text className="text-sm" style={{ color: colors.inkMuted }} numberOfLines={1}>
            {[partBrand(part), partArticle(part)].filter(Boolean).join(" · ")}
          </Text>
          <Text className="mt-0.5 text-base font-medium" style={{ color: colors.ink }} numberOfLines={2}>
            {partTitle(part) || partArticle(part) || "Запчасть"}
          </Text>
          <Text className="mt-1 text-xs" style={{ color: colors.inkFaint }}>
            {[
              count > 0 ? `В наличии: ${count}` : null,
              deliveryText ? `Поставка: ${deliveryText}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </View>
        <View className="items-end">
          <Text className="text-base font-semibold" style={{ color: colors.brand }}>
            {price > 0 ? formatMoney(price) : "—"}
          </Text>
          <ChevronRight size={16} color={colors.inkFaint} style={{ marginTop: 4 }} />
        </View>
      </View>
    </Pressable>
  );
}

export function ClientSearchScreen() {
  const { colors } = useTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const markup = useBuyerMarkup();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ShopPart[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [vinSheetOpen, setVinSheetOpen] = useState(false);
  const [vinInput, setVinInput] = useState("");



  const { originals, analogs } = useMemo(() => {
    const deduped = dedupeParts(results);
    return splitOriginalAndAnalogs(deduped, normalizeArticle(query));
  }, [results, query]);

  const detectedVin = useMemo(
    () => normalizeVinForLookupOrNull(query),
    [query],
  );

  const allAnalogs = useMemo(
    () => collectAnalogs(dedupeParts(results)),
    [results],
  );

  const doSearch = async (text?: string) => {
    const q = (text ?? query).trim();
    if (!q) return;
    const vin = normalizeVinForLookupOrNull(q);
    if (vin) {
      navigation.navigate("ClientVin", { vin });
      return;
    }
    setLoading(true);
    setError(null);
    setSearched(true);
    try {
      const res = await searchShopParts(q);
      const raw = res?.PartsList?.Part;
      const parts = raw ? (Array.isArray(raw) ? raw : [raw]) : [];
      setResults(parts);
    } catch (e) {
      setResults([]);
      setError(describeError(e));
    } finally {
      setLoading(false);
    }
  };

  const openPart = (part: ShopPart) => {
    navigation.navigate("ClientPartDetail", { part });
  };

  const submitVin = () => {
    const vin = normalizeVinForLookupOrNull(vinInput);
    if (!vin) return;
    setVinSheetOpen(false);
    setVinInput("");
    navigation.navigate("ClientVin", { vin });
  };

  return (
    <Screen scroll={false} contentContainerStyle={{ flex: 1 }}>
      <View className="flex-1">
        <ScreenHeader title="Поиск" />
        <View
          className="mb-3 mt-3 flex-row items-center gap-2 px-4"
          style={{
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.line,
            borderRadius: 14,
            height: 48,
          }}
        >
          <Search size={18} color={colors.inkMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Артикул, название или VIN"
            placeholderTextColor={colors.inkFaint}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={() => void doSearch()}
            className="flex-1 py-3 text-base"
            style={{ color: colors.ink }}
          />
          {query ? (
            <Pressable onPress={() => setQuery("")} hitSlop={8}>
              <XCircle size={18} color={colors.inkFaint} />
            </Pressable>
          ) : null}
        </View>

        {detectedVin ? (
          <Pressable
            onPress={() =>
              navigation.navigate("ClientVin", { vin: detectedVin })
            }
            className="mb-3 flex-row items-center gap-3 px-4 py-3"
            style={{ backgroundColor: colors.brand, borderRadius: 17 }}
          >
            <CarFront size={20} color="#fff" />
            <Text className="flex-1 text-sm font-semibold text-white">
              Похоже на VIN — подобрать каталог для {detectedVin}
            </Text>
            <ChevronRight size={16} color="#fff" />
          </Pressable>
        ) : null}

        {!searched && !loading ? (
          <View className="flex-1">
            <Pressable
              onPress={() => setVinSheetOpen(true)}
              className="mb-4 flex-row items-center gap-3 px-4 py-3"
              style={{
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: 17,
              }}
            >
              <CarFront size={20} color={colors.brand} />
              <View className="min-w-0 flex-1">
                <Text className="text-base font-semibold" style={{ color: colors.ink }}>
                  Подбор по VIN
                </Text>
                <Text className="mt-0.5 text-xs" style={{ color: colors.inkMuted }}>
                  Каталог запчастей точно для вашего автомобиля
                </Text>
              </View>
              <ChevronRight size={16} color={colors.inkFaint} />
            </Pressable>
            <Text className="mb-3 text-sm" style={{ color: colors.inkMuted }}>
              Например:
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {QUICK_CHIPS.map((chip) => (
                <Chip
                  key={chip}
                  title={chip}
                  onPress={() => {
                    setQuery(chip);
                    void doSearch(chip);
                  }}
                />
              ))}
            </View>
          </View>
        ) : null}

        {loading ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator color={colors.brand} />
            <Text className="mt-3 text-sm" style={{ color: colors.inkMuted }}>
              Ищем запчасти…
            </Text>
          </View>
        ) : null}

        {error ? (
          <View className="flex-1 items-center justify-center px-6">
            <CloudOff size={36} color={colors.inkFaint} />
            <Text className="mt-3 text-center text-sm" style={{ color: colors.inkMuted }}>
              {error}
            </Text>
            <Button
              title="Повторить"
              onPress={() => void doSearch()}
              style={{ marginTop: 16 }}
            />
          </View>
        ) : null}

        {searched && !loading && !error ? (
          originals.length + analogs.length === 0 && allAnalogs.length === 0 ? (
            <View className="flex-1 items-center justify-center px-6">
              <SearchX size={40} color={colors.inkFaint} />
              <Text className="mt-3 text-center text-base font-medium" style={{ color: colors.ink }}>
                Ничего не найдено
              </Text>
              <Text className="mt-1 text-center text-sm" style={{ color: colors.inkMuted }}>
                Попробуйте другой артикул или название детали.
              </Text>
            </View>
          ) : (
            <View className="flex-1">
              <View className="flex-1">
                {originals.map((part) => (
                  <PartCard
                    key={partCardKey(part)}
                    part={part}
                    markup={markup}
                    onPress={() => openPart(part)}
                  />
                ))}
                {analogs.length > 0 ? (
                  <SectionHeader title="Аналоги" />
                ) : null}
                {analogs.map((part) => (
                  <PartCard
                    key={partCardKey(part)}
                    part={part}
                    markup={markup}
                    onPress={() => openPart(part)}
                  />
                ))}
                {originals.length === 0 && analogs.length === 0 && allAnalogs.length > 0 ? (
                  <>
                    <SectionHeader title="Аналоги" />
                    {allAnalogs.map((part) => (
                      <PartCard
                        key={partCardKey(part)}
                        part={part}
                        markup={markup}
                        onPress={() => openPart(part)}
                      />
                    ))}
                  </>
                ) : null}
              </View>
            </View>
          )
        ) : null}

        {searched && !loading && !error && (originals.length + analogs.length > 0 || allAnalogs.length > 0) ? (
          <Button
            title="Найти"
            onPress={() => void doSearch()}
            icon={<Search size={18} color="#fff" />}
            style={{ marginTop: 8 }}
          />
        ) : null}
      </View>

      <Sheet
        visible={vinSheetOpen}
        title="Подбор по VIN"
        onClose={() => setVinSheetOpen(false)}
      >
        <Text className="mb-2 text-sm" style={{ color: colors.inkMuted }}>
          Введите VIN автомобиля (17 символов) — покажем каталог запчастей именно для него.
        </Text>
        <View
          className="mb-3 flex-row items-center gap-2 px-4"
          style={{
            backgroundColor: colors.surfaceMuted,
            borderWidth: 1,
            borderColor: colors.line,
            borderRadius: 14,
            height: 48,
          }}
        >
          <CarFront size={18} color={colors.inkMuted} />
          <TextInput
            value={vinInput}
            onChangeText={(t: string) => setVinInput(sanitizeVinInput(t))}
            placeholder="Например, XTA21150064293902"
            placeholderTextColor={colors.inkFaint}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={17}
            returnKeyType="search"
            onSubmitEditing={submitVin}
            className="flex-1 py-3 text-base"
            style={{ color: colors.ink }}
          />
          {vinInput ? (
            <Pressable onPress={() => setVinInput("")} hitSlop={8}>
              <XCircle size={18} color={colors.inkFaint} />
            </Pressable>
          ) : null}
        </View>
        <Button
          title="Подобрать запчасти"
          onPress={submitVin}
          disabled={!normalizeVinForLookupOrNull(vinInput)}
          icon={<CarFront size={18} color="#fff" />}
        />
      </Sheet>
    </Screen>
  );
}
