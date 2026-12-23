import { useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Image, Pressable, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import {
  CarFront,
  ChevronRight,
  CloudOff,
  ImageOff,
  Search,
  SearchX,
  XCircle,
} from "lucide-react-native";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import {
  DEFAULT_BUYER_MARKUP_PERCENT,
  fetchShopSiteConfig,
  fetchSitePartsCatalog,
  searchShopParts,
  searchUsedParts,
  type ShopPart,
  type UsedPartListItem,
} from "../api/partsShop";
import { useAppRole } from "../auth/roles";
import { describeError } from "../api/errors";
import { Button, Chip, Screen, ScreenHeader, SectionHeader, Sheet } from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { runAfterModalClose } from "../navigation/afterModalClose";
import { useTheme } from "../theme/useTheme";
import { listImageChain } from "../utils/media";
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

type SearchKind = "new" | "used";

type ListItem =
  | { type: "header"; key: string; title: string }
  | { type: "new"; key: string; part: ShopPart }
  | { type: "used"; key: string; part: UsedPartListItem };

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

function NewPartCard({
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
        new Date(b.deliveryEnd ?? b.delivery_end ?? 0).getTime(),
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

/** Карточка б/у запчасти с фото — по образцу сайта. */
export function UsedPartCard({
  part,
  onPress,
}: {
  part: UsedPartListItem;
  onPress?: () => void;
}) {
  const { colors } = useTheme();
  const chain = listImageChain(part.photos?.[0] ?? part.list_photo_url);
  const [imgIdx, setImgIdx] = useState(0);
  const photo = chain[imgIdx] ?? null;

  return (
    <Pressable
      onPress={onPress}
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
          width: 88,
          height: 88,
          borderRadius: 12,
          backgroundColor: colors.surfaceMuted,
        }}
      >
        {photo ? (
          <Image
            source={{ uri: photo }}
            style={{ width: 88, height: 88 }}
            resizeMode="cover"
            onError={() => setImgIdx((i) => i + 1)}
          />
        ) : (
          <ImageOff size={22} color={colors.inkFaint} />
        )}
      </View>
      <View className="min-w-0 flex-1">
        <Text
          className="text-base font-medium"
          style={{ color: colors.ink }}
          numberOfLines={2}
        >
          {part.name || part.article || "Запчасть"}
        </Text>
        <Text className="mt-0.5 text-xs" style={{ color: colors.inkMuted }} numberOfLines={1}>
          {[part.brand, part.article].filter(Boolean).join(" · ")}
        </Text>
        {part.storage_location?.address ? (
          <Text className="mt-0.5 text-xs" style={{ color: colors.inkFaint }} numberOfLines={1}>
            {part.storage_location.address}
          </Text>
        ) : null}
        <View className="mt-1 flex-row items-end justify-between">
          <Text className="text-base font-bold" style={{ color: colors.brand }}>
            {formatMoney(part.price)}
          </Text>
          {(part.quantity ?? 0) > 0 ? (
            <Text className="text-xs" style={{ color: colors.inkFaint }}>
              {part.quantity} шт
            </Text>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

export function ClientSearchScreen() {
  const { activeRole } = useAppRole();
  const { colors } = useTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const markup = useBuyerMarkup();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<SearchKind>("new");
  const [results, setResults] = useState<ShopPart[]>([]);
  const [usedAvailable, setUsedAvailable] = useState<UsedPartListItem[]>([]);
  const [usedAnalogs, setUsedAnalogs] = useState<UsedPartListItem[]>([]);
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

  // В разделе «Б/у» без поискового запроса всегда показываем весь каталог.
  const usedCatalogQuery = useInfiniteQuery({
    queryKey: ["site-parts-catalog"],
    queryFn: ({ pageParam }) => fetchSitePartsCatalog(pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) =>
      last.page * last.page_size < last.total ? last.page + 1 : undefined,
    enabled: kind === "used" && !searched,
    staleTime: 60_000,
    retry: 1,
  });

  const usedCatalogItems = useMemo(
    () => (usedCatalogQuery.data?.pages ?? []).flatMap((p) => p.items),
    [usedCatalogQuery.data],
  );

  const allAnalogs = useMemo(
    () => collectAnalogs(dedupeParts(results)),
    [results],
  );

  const doSearch = async (text?: string, searchKind?: SearchKind) => {
    const q = (text ?? query).trim();
    const targetKind = searchKind ?? kind;
    if (!q) {
      // В разделе «Б/у» пустой запрос возвращает к полному каталогу.
      if (targetKind === "used") {
        setSearched(false);
        setError(null);
        setUsedAvailable([]);
        setUsedAnalogs([]);
      }
      return;
    }
    const vin = normalizeVinForLookupOrNull(q);
    if (vin) {
      navigation.navigate("ClientVin", { vin });
      return;
    }
    setLoading(true);
    setError(null);
    setSearched(true);
    try {
      if (targetKind === "new") {
        const res = await searchShopParts(q);
        const raw = res?.PartsList?.Part;
        const parts = raw ? (Array.isArray(raw) ? raw : [raw]) : [];
        setResults(parts);
      } else {
        const res = await searchUsedParts(q);
        setUsedAvailable(res?.available_parts ?? []);
        setUsedAnalogs(res?.analog_parts ?? []);
      }
    } catch (e) {
      setResults([]);
      setUsedAvailable([]);
      setUsedAnalogs([]);
      setError(describeError(e));
    } finally {
      setLoading(false);
    }
  };

  const switchKind = (next: SearchKind) => {
    if (next === kind) return;
    setKind(next);
    setError(null);
    // Перезапускаем поиск тем же запросом в другом разделе
    if (searched && query.trim() && !normalizeVinForLookupOrNull(query)) {
      void doSearch(undefined, next);
    }
  };

  const openPart = (part: ShopPart) => {
    navigation.navigate("ClientPartDetail", { part });
  };

  const openUsedPart = (part: UsedPartListItem) => {
    navigation.navigate("ClientUsedPart", {
      partId: part.id,
      preview: part,
    });
  };

  const submitVin = () => {
    const vin = normalizeVinForLookupOrNull(vinInput);
    if (!vin) return;
    setVinSheetOpen(false);
    setVinInput("");
    runAfterModalClose(() => navigation.navigate("ClientVin", { vin }));
  };

  const listData = useMemo<ListItem[]>(() => {
    const items: ListItem[] = [];
    if (kind === "new") {
      if (originals.length === 0 && analogs.length === 0 && allAnalogs.length > 0) {
        items.push({ type: "header", key: "h-analogs", title: "Аналоги" });
        for (const part of allAnalogs) {
          items.push({ type: "new", key: `n-${partCardKey(part)}`, part });
        }
        return items;
      }
      for (const part of originals) {
        items.push({ type: "new", key: `n-${partCardKey(part)}`, part });
      }
      if (analogs.length > 0) {
        items.push({ type: "header", key: "h-analogs", title: "Аналоги" });
        for (const part of analogs) {
          items.push({ type: "new", key: `n-${partCardKey(part)}`, part });
        }
      }
      return items;
    }
    if (!searched) {
      for (const part of usedCatalogItems) {
        items.push({ type: "used", key: `uc-${part.id}`, part });
      }
      return items;
    }
    for (const part of usedAvailable) {
      items.push({ type: "used", key: `u-${part.id}`, part });
    }
    if (usedAnalogs.length > 0) {
      items.push({ type: "header", key: "h-used-analogs", title: "Аналоги" });
      for (const part of usedAnalogs) {
        items.push({ type: "used", key: `ua-${part.id}`, part });
      }
    }
    return items;
  }, [kind, searched, originals, analogs, allAnalogs, usedAvailable, usedAnalogs, usedCatalogItems]);

  const renderItem = ({ item }: { item: ListItem }) => {
    if (item.type === "header") {
      return <SectionHeader title={item.title} />;
    }
    if (item.type === "new") {
      return (
        <NewPartCard
          part={item.part}
          markup={markup}
          onPress={() => openPart(item.part)}
        />
      );
    }
    return <UsedPartCard part={item.part} onPress={() => openUsedPart(item.part)} />;
  };

  const emptyResults =
    !loading &&
    !error &&
    listData.length === 0 &&
    (searched || (kind === "used" && usedCatalogQuery.isSuccess));

  return (
    <Screen scroll={false} contentContainerStyle={{ flex: 1 }}>
      <View className="flex-1">
        <ScreenHeader title="Поиск" />
        <View
          className="mb-2 mt-3 flex-row items-center gap-2 px-4"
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

        <View className="mb-3 flex-row gap-2">
          {(
            [
              ["new", "Новые"],
              ["used", "Б/у"],
            ] as const
          ).map(([k, label]) => (
            <Chip
              key={k}
              title={label}
              active={kind === k}
              onPress={() => switchKind(k)}
            />
          ))}
        </View>

        {detectedVin && activeRole === "staff" ? (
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

        {!searched && !loading && kind === "new" ? (
          <View className="flex-1">
            {activeRole === "staff" ? (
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
            ) : null}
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

        {loading || (kind === "used" && !searched && usedCatalogQuery.isLoading) ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator color={colors.brand} />
            <Text className="mt-3 text-sm" style={{ color: colors.inkMuted }}>
              {loading ? "Ищем запчасти…" : "Загружаем каталог…"}
            </Text>
          </View>
        ) : null}

        {kind === "used" && !searched && usedCatalogQuery.isError ? (
          <View className="flex-1 items-center justify-center px-6">
            <CloudOff size={36} color={colors.inkFaint} />
            <Text className="mt-3 text-center text-sm" style={{ color: colors.inkMuted }}>
              Не удалось загрузить каталог б/у запчастей
            </Text>
            <Button
              title="Повторить"
              onPress={() => void usedCatalogQuery.refetch()}
              style={{ marginTop: 16 }}
            />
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

        {emptyResults ? (
          <View className="flex-1 items-center justify-center px-6">
            <SearchX size={40} color={colors.inkFaint} />
            <Text className="mt-3 text-center text-base font-medium" style={{ color: colors.ink }}>
              Ничего не найдено
            </Text>
            <Text className="mt-1 text-center text-sm" style={{ color: colors.inkMuted }}>
              Попробуйте другой артикул или название детали.
            </Text>
          </View>
        ) : null}

        {!loading && !error && listData.length > 0 ? (
          <>
            <FlatList
              data={listData}
              renderItem={renderItem}
              keyExtractor={(item) => item.key}
              className="flex-1"
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              initialNumToRender={12}
              windowSize={11}
              maxToRenderPerBatch={10}
              updateCellsBatchingPeriod={40}
              removeClippedSubviews
              onEndReachedThreshold={0.6}
              onEndReached={() => {
                if (
                  kind === "used" &&
                  !searched &&
                  usedCatalogQuery.hasNextPage &&
                  !usedCatalogQuery.isFetchingNextPage
                ) {
                  void usedCatalogQuery.fetchNextPage();
                }
              }}
              ListFooterComponent={
                usedCatalogQuery.isFetchingNextPage ? (
                  <ActivityIndicator color={colors.brand} style={{ marginVertical: 12 }} />
                ) : undefined
              }
            />
            {searched ? (
              <Button
                title="Найти"
                onPress={() => void doSearch()}
                icon={<Search size={18} color="#fff" />}
                style={{ marginTop: 8 }}
              />
            ) : null}
          </>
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
