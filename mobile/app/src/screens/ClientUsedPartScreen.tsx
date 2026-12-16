import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  Image,
  ScrollView,
  View,
} from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ImageOff, MapPin, ShoppingCart, Store } from "lucide-react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  addUsedCartItem,
  fetchPublicUsedPart,
  type UsedPartDetail,
  type UsedPartListItem,
} from "../api/partsShop";
import { describeError } from "../api/errors";
import { Button, DetailHeader, Screen, useToast } from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { fullImageChain, type PhotoLike } from "../utils/media";
import { formatMoney } from "../utils/partsShop";
import { AppText as Text } from "@sg/shared/components/ui";

type Props = NativeStackScreenProps<RootStackParamList, "ClientUsedPart">;

const WINDOW_WIDTH = Dimensions.get("window").width;
// Галерея во всю ширину контента (отступы px-4 с двух сторон)
const PHOTO_WIDTH = WINDOW_WIDTH - 32;

function PhotoGallery({ photos }: { photos: PhotoLike[] }) {
  const { colors } = useTheme();
  const chains = useMemo(
    () => photos.map((p) => fullImageChain(p)).filter((c) => c.length > 0),
    [photos],
  );
  const [page, setPage] = useState(0);
  const [errorIdx, setErrorIdx] = useState<Record<number, number>>({});

  if (chains.length === 0) {
    return (
      <View
        className="items-center justify-center"
        style={{
          width: PHOTO_WIDTH,
          height: PHOTO_WIDTH,
          borderRadius: 20,
          backgroundColor: colors.surfaceMuted,
        }}
      >
        <ImageOff size={40} color={colors.inkFaint} />
        <Text className="mt-2 text-xs" style={{ color: colors.inkFaint }}>
          Без фото
        </Text>
      </View>
    );
  }

  return (
    <View>
      <FlatList
        data={chains}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(_, i) => String(i)}
        style={{ borderRadius: 20 }}
        onMomentumScrollEnd={(e) => {
          const idx = Math.round(e.nativeEvent.contentOffset.x / PHOTO_WIDTH);
          setPage(idx);
        }}
        renderItem={({ item, index }) => {
          const errStep = errorIdx[index] ?? 0;
          const uri = item[errStep];
          return (
            <View
              style={{
                width: PHOTO_WIDTH,
                height: PHOTO_WIDTH,
                backgroundColor: colors.surfaceMuted,
                borderRadius: 20,
                overflow: "hidden",
              }}
            >
              {uri ? (
                <Image
                  source={{ uri }}
                  style={{ width: PHOTO_WIDTH, height: PHOTO_WIDTH }}
                  resizeMode="cover"
                  onError={() =>
                    setErrorIdx((prev) => ({
                      ...prev,
                      [index]: (prev[index] ?? 0) + 1,
                    }))
                  }
                />
              ) : (
                <View className="flex-1 items-center justify-center">
                  <ImageOff size={40} color={colors.inkFaint} />
                </View>
              )}
            </View>
          );
        }}
      />
      {chains.length > 1 ? (
        <View className="mt-2 flex-row justify-center gap-1.5">
          {chains.map((_, i) => (
            <View
              key={i}
              style={{
                width: 6,
                height: 6,
                borderRadius: 3,
                backgroundColor: i === page ? colors.brand : colors.lineStrong,
              }}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function InfoRow({ label, value }: { label: string; value?: string | null }) {
  const { colors } = useTheme();
  if (!value) return null;
  return (
    <View className="flex-row justify-between py-2">
      <Text className="text-sm" style={{ color: colors.inkMuted }}>
        {label}
      </Text>
      <Text
        className="ml-4 flex-1 text-right text-sm font-medium"
        style={{ color: colors.ink }}
        numberOfLines={2}
      >
        {value}
      </Text>
    </View>
  );
}

export function ClientUsedPartScreen({ route }: Props) {
  const { colors } = useTheme();
  const { show } = useToast();
  const { partId, preview } = route.params;
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);

  const detailQuery = useQuery({
    queryKey: ["used-part", partId],
    queryFn: () => fetchPublicUsedPart(partId),
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const part: UsedPartDetail | UsedPartListItem | undefined =
    detailQuery.data ?? preview;
  const photos = useMemo<PhotoLike[]>(() => {
    const list = detailQuery.data?.photos ?? part?.photos ?? [];
    return list as PhotoLike[];
  }, [detailQuery.data, part]);

  const addToCart = async () => {
    if (adding) return;
    setAdding(true);
    try {
      await addUsedCartItem(partId, 1);
      await queryClient.invalidateQueries({ queryKey: ["shop-cart"] });
      show("Добавлено в корзину", "success");
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setAdding(false);
    }
  };

  const qty = Number(part?.quantity ?? 0);
  const loading = detailQuery.isLoading && !preview;

  return (
    <Screen underHeader scroll={false} contentContainerStyle={{ flex: 1 }}>
      <View className="flex-1">
        <View className="mt-2">
          <DetailHeader title={part?.name || "Запчасть"} />
        </View>
        {loading ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator color={colors.brand} />
          </View>
        ) : (
          <ScrollView
            className="mt-2 flex-1"
            showsVerticalScrollIndicator={false}
          >
            <PhotoGallery photos={photos} />

            <View className="mt-3 flex-row items-end justify-between">
              <Text className="text-2xl font-bold" style={{ color: colors.brand }}>
                {formatMoney(part?.price)}
              </Text>
              <Text className="text-sm" style={{ color: colors.inkMuted }}>
                {qty > 0 ? `В наличии: ${qty} шт` : "Нет в наличии"}
              </Text>
            </View>

            <View
              className="mt-3 px-4"
              style={{
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: 20,
              }}
            >
              <InfoRow label="Бренд" value={part?.brand || null} />
              <InfoRow label="Артикул" value={part?.article || null} />
              <InfoRow label="Состояние" value={part?.is_new ? "Новая" : "Б/у"} />
            </View>

            {(part as UsedPartDetail | undefined)?.description ? (
              <View
                className="mt-3 px-4 py-3"
                style={{
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: 20,
                }}
              >
                <Text className="text-sm font-semibold" style={{ color: colors.ink }}>
                  Описание
                </Text>
                <Text className="mt-1 text-sm" style={{ color: colors.inkMuted }}>
                  {(part as UsedPartDetail).description}
                </Text>
              </View>
            ) : null}

            {part?.organization?.name || part?.storage_location?.address ? (
              <View
                className="mb-4 mt-3 px-4 py-3"
                style={{
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: 20,
                }}
              >
                {part.organization?.name ? (
                  <View className="flex-row items-center gap-2 py-1">
                    <Store size={16} color={colors.inkMuted} />
                    <Text className="flex-1 text-sm" style={{ color: colors.ink }}>
                      {part.organization.name}
                    </Text>
                  </View>
                ) : null}
                {part.storage_location?.address ? (
                  <View className="flex-row items-center gap-2 py-1">
                    <MapPin size={16} color={colors.inkMuted} />
                    <Text className="flex-1 text-sm" style={{ color: colors.inkMuted }}>
                      {part.storage_location.address}
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : null}
          </ScrollView>
        )}
        <Button
          title={qty > 0 ? "В корзину" : "Нет в наличии"}
          disabled={qty <= 0}
          loading={adding}
          onPress={() => void addToCart()}
          icon={<ShoppingCart size={18} color="#fff" />}
          style={{ marginBottom: 8 }}
        />
      </View>
    </Screen>
  );
}
