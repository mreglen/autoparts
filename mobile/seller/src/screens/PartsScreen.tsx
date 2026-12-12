import { useEffect, useMemo, useState } from "react";
import { FlatList, Image, Pressable, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useQuery } from "@tanstack/react-query";

import { describeError } from "@sg/shared/api/errors";
import {
  ScreenHeader,
  Screen,
  SearchField,
  SkeletonRows,
  StaleDataBadge,
} from "@sg/shared/components/ui";
import { API_BASE_URL } from "@sg/shared/config/env";
import { useTheme } from "@sg/shared/theme/useTheme";

import {
  fetchMyPendingProducts,
  fetchProducts,
  type Product,
} from "../api/products";
import { NotificationsBell } from "../components/NotificationsBell";
import type { RootStackParamList } from "../navigation/types";
import {
  Package,
  Plus,
  QrCode,
} from "lucide-react-native";
import { AppText as Text } from "@sg/shared/components/ui";

export function photoUrl(p: Product): string | null {
  const first = p.photos?.[0];
  if (!first) return null;
  const raw = typeof first === "string" ? first : first.url;
  if (!raw) return null;
  return raw.startsWith("http") ? raw : `${API_BASE_URL.replace(/\/api\/?$/, "")}${raw}`;
}

function fmtMoney(v?: number | null): string {
  if (v === null || v === undefined) return "—";
  return `${Math.round(v).toLocaleString("ru-RU")} ₽`;
}

export function PartsScreen() {
  const { colors } = useTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 400);
    return () => clearTimeout(t);
  }, [search]);

  const query = useQuery({
    queryKey: ["products", "list", debounced],
    queryFn: () => fetchProducts({ q: debounced || undefined, pageSize: 100 }),
  });
  const pending = useQuery({
    queryKey: ["pending-products", "my"],
    queryFn: fetchMyPendingProducts,
  });

  const items = useMemo(() => query.data?.data?.items ?? [], [query.data]);
  const loading = query.isLoading && items.length === 0;
  const error = query.error ? describeError(query.error) : "";
  const pendingCount = pending.data?.data?.length ?? 0;

  return (
    <Screen scroll={false} contentContainerStyle={{ padding: 0 }}>
      <View className="px-4 pb-2 pt-3">
        <ScreenHeader
              title="Запчасти"
              right={<View className="flex-row items-center gap-2">
            <NotificationsBell />
            <Pressable
            onPress={() => navigation.navigate("Scan")}
            className="items-center justify-center"
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.line,
            }}
            hitSlop={8}
          >
            <QrCode size={20} color={colors.inkMuted} />
          </Pressable>
          </View>}
            />
        <SearchField
          value={search}
          onChangeText={setSearch}
          placeholder="Название, артикул, бренд"
        />
        <View className="flex-row items-center justify-between">
          <Text className="text-xs" style={{ color: colors.inkMuted }}>
            {query.data?.data ? `Всего: ${query.data.data.total}` : ""}
          </Text>
          <Pressable onPress={() => navigation.navigate("PendingParts")}>
            <Text className="text-xs font-semibold" style={{ color: colors.brand }}>
              На модерации{pendingCount ? ` (${pendingCount})` : ""}
            </Text>
          </Pressable>
        </View>
        {query.data?.stale ? (
          <View className="mt-2">
            <StaleDataBadge fetchedAt={query.data.fetchedAt} />
          </View>
        ) : null}
        {error ? (
          <Text className="mt-2 text-xs" style={{ color: colors.danger }}>
            {error}
          </Text>
        ) : null}
      </View>

      {loading ? (
        <View className="px-4">
          <SkeletonRows count={6} />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 96 }}
          refreshing={query.isRefetching}
          onRefresh={() => void query.refetch()}
          ListEmptyComponent={
            <Text
              className="py-10 text-center text-sm"
              style={{ color: colors.inkMuted }}
            >
              Запчастей пока нет
            </Text>
          }
          renderItem={({ item }) => {
            const url = photoUrl(item);
            return (
              <Pressable
                onPress={() => navigation.navigate("PartDetail", { id: item.id })}
                className="mb-2 flex-row items-center px-3 py-2.5"
                style={{
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: 17,
                }}
              >
                {url ? (
                  <Image
                    source={{ uri: url }}
                    className="mr-3 h-12 w-12 rounded-xl"
                  />
                ) : (
                  <View
                    className="mr-3 h-12 w-12 items-center justify-center rounded-xl"
                    style={{ backgroundColor: colors.brandSoft }}
                  >
                    <Package
                      size={20}
                      color={colors.brand}
                     />
                  </View>
                )}
                <View className="min-w-0 flex-1">
                  <Text
                    className="text-sm font-semibold"
                    style={{ color: colors.ink }}
                    numberOfLines={1}
                  >
                    {item.name}
                  </Text>
                  <Text
                    className="mt-0.5 text-xs"
                    style={{ color: colors.inkMuted }}
                    numberOfLines={1}
                  >
                    {[item.brand, item.article].filter(Boolean).join(" · ") ||
                      "—"}
                  </Text>
                </View>
                <View className="ml-2 items-end">
                  <Text
                    className="text-sm font-bold"
                    style={{ color: colors.ink }}
                  >
                    {fmtMoney(item.price)}
                  </Text>
                  <Text className="text-xs" style={{ color: colors.inkMuted }}>
                    {item.quantity ?? 0} шт
                  </Text>
                </View>
              </Pressable>
            );
          }}
        />
      )}

      <Pressable
        onPress={() => navigation.navigate("PartCreate")}
        className="absolute bottom-6 right-5 h-14 w-14 items-center justify-center rounded-full"
        style={{ backgroundColor: colors.brand }}
      >
        <Plus size={28} color="#fff"  />
      </Pressable>
    </Screen>
  );
}
