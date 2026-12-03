import { useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  Text,
  TextInput,
  View,
} from "react-native";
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
  fetchLaximoCategories,
  fetchLaximoFeatures,
  fetchLaximoQuickGroups,
  searchLaximoDetails,
  vinVehicleQuery,
  vinVehicleTitle,
  type LaximoDetail,
} from "../api/laximo";
import { Screen } from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";

type CatalogRoute = RouteProp<RootStackParamList, "ClientVinCatalog">;

export function ClientVinCatalogScreen() {
  const { colors } = useTheme();
  const route = useRoute<CatalogRoute>();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { vehicle } = route.params;
  const vq = vinVehicleQuery(vehicle);

  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<LaximoDetail[] | null>(
    null,
  );
  const [searchError, setSearchError] = useState<string | null>(null);

  const {
    data: features,
    error: featuresError,
    refetch: refetchFeatures,
  } = useQuery({
    queryKey: ["laximo-features", vq?.catalog],
    queryFn: () => fetchLaximoFeatures(vq!.catalog),
    enabled: vq != null,
    staleTime: 10 * 60_000,
  });

  const useGroups = features?.has_quickgroups === true;

  const { data: groups, isLoading: groupsLoading } = useQuery({
    queryKey: ["laximo-quick-groups", vq?.catalog, vq?.vehicle_id, vq?.ssd],
    queryFn: () => fetchLaximoQuickGroups(vq!),
    enabled: vq != null && features != null && useGroups,
    staleTime: 10 * 60_000,
  });

  const { data: categories, isLoading: catsLoading } = useQuery({
    queryKey: [
      "laximo-categories",
      vq?.catalog,
      vq?.vehicle_id,
      vq?.ssd,
      "root",
    ],
    queryFn: () => fetchLaximoCategories(vq!, "-1"),
    enabled: vq != null && features != null && !useGroups,
    staleTime: 10 * 60_000,
  });

  const loading =
    vq != null &&
    (features == null || (useGroups ? groupsLoading : catsLoading));

  const doSearch = async () => {
    const q = query.trim();
    if (vq == null || q.length < 2 || searching) return;
    setSearching(true);
    setSearchError(null);
    try {
      const res = await searchLaximoDetails(vq, q);
      setSearchResults(res.details ?? []);
    } catch (e) {
      setSearchResults([]);
      setSearchError(describeError(e));
    } finally {
      setSearching(false);
    }
  };

  const openDetail = (detail: LaximoDetail) => {
    if (!detail.oem) return;
    navigation.navigate("ClientVinOffers", {
      vehicle,
      oem: detail.oem,
      name: detail.name ?? undefined,
    });
  };

  const canSearch = features?.has_fulltextsearch === true;

  return (
    <Screen>
      <View
        className="mb-4 flex-row items-center gap-3 rounded-xl px-4 py-3"
        style={{ backgroundColor: colors.surfaceSubtle }}
      >
        <Ionicons name="car-sport-outline" size={22} color={colors.brand} />
        <View className="min-w-0 flex-1">
          <Text
            className="text-base font-semibold"
            style={{ color: colors.ink }}
            numberOfLines={2}
          >
            {vinVehicleTitle(vehicle)}
          </Text>
          {vehicle.vin ? (
            <Text
              className="mt-0.5 text-xs tracking-wider"
              style={{ color: colors.inkMuted }}
            >
              {vehicle.vin}
            </Text>
          ) : null}
        </View>
      </View>

      {canSearch ? (
        <View className="mb-4">
          <View
            className="flex-row items-center gap-2 rounded-xl px-4"
            style={{ backgroundColor: colors.surfaceSubtle }}
          >
            <Ionicons name="search" size={18} color={colors.inkMuted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Название детали в этом авто"
              placeholderTextColor={colors.inkFaint}
              returnKeyType="search"
              onSubmitEditing={() => void doSearch()}
              className="flex-1 py-3 text-base"
              style={{ color: colors.ink }}
            />
            {searching ? (
              <ActivityIndicator size="small" color={colors.brand} />
            ) : (
              <Pressable onPress={() => void doSearch()} hitSlop={8}>
                <Ionicons
                  name="arrow-forward-circle"
                  size={22}
                  color={colors.brand}
                />
              </Pressable>
            )}
          </View>
        </View>
      ) : null}

      {searchResults != null ? (
        <View className="mb-4">
          <View className="mb-2 flex-row items-center justify-between">
            <Text
              className="text-xs font-semibold uppercase"
              style={{ color: colors.inkFaint }}
            >
              Найдено в каталоге · {searchResults.length}
            </Text>
            <Pressable onPress={() => setSearchResults(null)} hitSlop={8}>
              <Ionicons name="close" size={18} color={colors.inkMuted} />
            </Pressable>
          </View>
          {searchError ? (
            <Text className="text-sm" style={{ color: colors.danger }}>
              {searchError}
            </Text>
          ) : searchResults.length === 0 ? (
            <Text className="text-sm" style={{ color: colors.inkMuted }}>
              Детали не найдены — попробуйте другое название.
            </Text>
          ) : (
            searchResults.map((d, idx) => (
              <Pressable
                key={`${d.oem}|${idx}`}
                onPress={() => openDetail(d)}
                disabled={!d.oem}
                className="mb-1 flex-row items-center justify-between rounded-xl px-4 py-3"
                style={{ backgroundColor: colors.surfaceSubtle }}
              >
                <View className="min-w-0 flex-1">
                  <Text
                    className="text-base"
                    style={{ color: colors.ink }}
                    numberOfLines={2}
                  >
                    {d.name || "Деталь"}
                  </Text>
                  {d.oem ? (
                    <Text
                      className="mt-0.5 text-xs"
                      style={{ color: colors.inkMuted }}
                    >
                      OEM {d.oem}
                    </Text>
                  ) : null}
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={16}
                  color={colors.inkFaint}
                />
              </Pressable>
            ))
          )}
        </View>
      ) : null}

      {vq == null ? (
        <Text
          className="py-8 text-center text-sm"
          style={{ color: colors.inkMuted }}
        >
          Для этого автомобиля нет каталога запчастей.
        </Text>
      ) : featuresError ? (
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
            {describeError(featuresError)}
          </Text>
          <Pressable
            onPress={() => void refetchFeatures()}
            className="mt-4 rounded-xl px-5 py-2.5"
            style={{ backgroundColor: colors.brand }}
          >
            <Text className="font-semibold text-white">Повторить</Text>
          </Pressable>
        </View>
      ) : loading ? (
        <View className="items-center py-10">
          <ActivityIndicator color={colors.brand} />
        </View>
      ) : useGroups ? (
        <>
          <Text
            className="mb-2 text-xs font-semibold uppercase"
            style={{ color: colors.inkFaint }}
          >
            Группы запчастей
          </Text>
          {(groups?.quick_groups ?? []).length === 0 ? (
            <Text className="text-sm" style={{ color: colors.inkMuted }}>
              {groups?.message || "Группы не найдены."}
            </Text>
          ) : (
            (groups?.quick_groups ?? [])
              .filter((g) => g.quick_group_id)
              .map((g) => (
                <Pressable
                  key={g.quick_group_id}
                  onPress={() =>
                    navigation.navigate("ClientVinDetails", {
                      vehicle,
                      quickGroupId: g.quick_group_id!,
                      title: g.name || "Группа",
                    })
                  }
                  className="mb-1 flex-row items-center gap-3 rounded-xl px-4 py-3"
                  style={{ backgroundColor: colors.surfaceSubtle }}
                >
                  {g.image_url ? (
                    <Image
                      source={{ uri: g.image_url }}
                      style={{ width: 32, height: 32 }}
                      resizeMode="contain"
                    />
                  ) : (
                    <Ionicons
                      name="cube-outline"
                      size={20}
                      color={colors.inkMuted}
                    />
                  )}
                  <Text
                    className="min-w-0 flex-1 text-base"
                    style={{ color: colors.ink }}
                    numberOfLines={2}
                  >
                    {g.name || "Группа"}
                  </Text>
                  <Ionicons
                    name="chevron-forward"
                    size={16}
                    color={colors.inkFaint}
                  />
                </Pressable>
              ))
          )}
        </>
      ) : (
        <>
          <Text
            className="mb-2 text-xs font-semibold uppercase"
            style={{ color: colors.inkFaint }}
          >
            Каталог
          </Text>
          {(categories?.categories ?? []).length === 0 ? (
            <Text className="text-sm" style={{ color: colors.inkMuted }}>
              {categories?.message || "Категории не найдены."}
            </Text>
          ) : (
            (categories?.categories ?? []).map((c) => (
              <Pressable
                key={c.category_id ?? c.code}
                onPress={() =>
                  navigation.push("ClientVinCategory", {
                    vehicle,
                    category: c,
                  })
                }
                className="mb-1 flex-row items-center justify-between rounded-xl px-4 py-3"
                style={{ backgroundColor: colors.surfaceSubtle }}
              >
                <Text
                  className="min-w-0 flex-1 text-base"
                  style={{ color: colors.ink }}
                  numberOfLines={2}
                >
                  {c.name || c.code || "Категория"}
                </Text>
                <Ionicons
                  name="chevron-forward"
                  size={16}
                  color={colors.inkFaint}
                />
              </Pressable>
            ))
          )}
        </>
      )}
    </Screen>
  );
}
