import { ActivityIndicator, Pressable, View } from "react-native";
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { ChevronRight } from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";

import {
  fetchLaximoCategories,
  fetchLaximoUnits,
  vinVehicleQuery,
} from "../api/laximo";
import { DetailHeader, Screen, SectionHeader } from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { AppText as Text } from "@sg/shared/components/ui";

type CategoryRoute = RouteProp<RootStackParamList, "ClientVinCategory">;

export function ClientVinCategoryScreen() {
  const { colors } = useTheme();
  const route = useRoute<CategoryRoute>();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { vehicle, category } = route.params;
  const vq = vinVehicleQuery(vehicle);
  const categoryId = category.category_id ?? "-1";

  const { data: children, isLoading: childrenLoading } = useQuery({
    queryKey: [
      "laximo-categories",
      vq?.catalog,
      vq?.vehicle_id,
      vq?.ssd,
      categoryId,
    ],
    queryFn: () => fetchLaximoCategories(vq!, categoryId),
    enabled: vq != null && category.has_children === true,
    staleTime: 10 * 60_000,
  });

  const { data: units, isLoading: unitsLoading } = useQuery({
    queryKey: [
      "laximo-units",
      vq?.catalog,
      vq?.vehicle_id,
      vq?.ssd,
      categoryId,
    ],
    queryFn: () => fetchLaximoUnits(vq!, categoryId),
    enabled: vq != null,
    staleTime: 10 * 60_000,
  });

  const subcategories = children?.categories ?? [];
  const unitList = (units?.units ?? []).filter((u) => u.unit_id);
  const loading =
    vq != null && ((category.has_children && childrenLoading) || unitsLoading);

  return (
    <Screen>
      <DetailHeader
        title={category.name || "Категория"}
        onBack={() => navigation.goBack()}
      />
      <View className="mt-3" />

      {vq == null ? (
        <Text
          className="py-8 text-center text-sm"
          style={{ color: colors.inkMuted }}
        >
          Для этого автомобиля нет каталога запчастей.
        </Text>
      ) : loading ? (
        <View className="items-center py-10">
          <ActivityIndicator color={colors.brand} />
        </View>
      ) : (
        <>
          {subcategories.length > 0 ? (
            <>
<SectionHeader title="Разделы" />
              {subcategories.map((c) => (
                <Pressable
                  key={c.category_id ?? c.code}
                  onPress={() =>
                    navigation.push("ClientVinCategory", {
                      vehicle,
                      category: c,
                    })
                  }
                  className="mb-1 flex-row items-center justify-between px-4 py-3"
                  style={{
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.line,
                    borderRadius: 14,
                  }}
                >
                  <Text
                    className="min-w-0 flex-1 text-base"
                    style={{ color: colors.ink }}
                    numberOfLines={2}
                  >
                    {c.name || c.code || "Раздел"}
                  </Text>
                  <ChevronRight size={16} color={colors.inkFaint} />
                </Pressable>
              ))}
            </>
          ) : null}

          {unitList.length > 0 ? (
            <>
<SectionHeader title="Узлы" />
              {unitList.map((u) => (
                <Pressable
                  key={u.unit_id}
                  onPress={() =>
                    navigation.navigate("ClientVinDetails", {
                      vehicle,
                      unitId: u.unit_id!,
                      title: u.name || u.code || "Узел",
                    })
                  }
                  className="mb-1 flex-row items-center justify-between px-4 py-3"
                  style={{
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.line,
                    borderRadius: 14,
                  }}
                >
                  <View className="min-w-0 flex-1">
                    <Text
                      className="text-base"
                      style={{ color: colors.ink }}
                      numberOfLines={2}
                    >
                      {u.name || "Узел"}
                    </Text>
                    {u.code ? (
                      <Text
                        className="mt-0.5 text-xs"
                        style={{ color: colors.inkMuted }}
                      >
                        {u.code}
                      </Text>
                    ) : null}
                  </View>
                  <ChevronRight size={16} color={colors.inkFaint} />
                </Pressable>
              ))}
            </>
          ) : null}

          {subcategories.length === 0 && unitList.length === 0 ? (
            <Text
              className="py-8 text-center text-sm"
              style={{ color: colors.inkMuted }}
            >
              В этом разделе ничего не найдено.
            </Text>
          ) : null}
        </>
      )}
    </Screen>
  );
}
