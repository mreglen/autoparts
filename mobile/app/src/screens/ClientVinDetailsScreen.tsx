import { ActivityIndicator, Pressable, Text, View } from "react-native";
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";

import {
  fetchLaximoQuickGroupDetails,
  fetchLaximoUnitDetails,
  vinVehicleQuery,
  type LaximoDetail,
} from "../api/laximo";
import { Screen } from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";

type DetailsRoute = RouteProp<RootStackParamList, "ClientVinDetails">;

interface DetailSection {
  title?: string;
  details: LaximoDetail[];
}

export function ClientVinDetailsScreen() {
  const { colors } = useTheme();
  const route = useRoute<DetailsRoute>();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { vehicle, unitId, quickGroupId, title } = route.params;
  const vq = vinVehicleQuery(vehicle);

  const { data: unitData, isLoading: unitLoading } = useQuery({
    queryKey: [
      "laximo-unit-details",
      vq?.catalog,
      vq?.vehicle_id,
      vq?.ssd,
      unitId,
    ],
    queryFn: () => fetchLaximoUnitDetails(vq!, unitId!),
    enabled: vq != null && unitId != null && quickGroupId == null,
    staleTime: 10 * 60_000,
  });

  const { data: groupData, isLoading: groupLoading } = useQuery({
    queryKey: [
      "laximo-group-details",
      vq?.catalog,
      vq?.vehicle_id,
      vq?.ssd,
      quickGroupId,
    ],
    queryFn: () => fetchLaximoQuickGroupDetails(vq!, quickGroupId!),
    enabled: vq != null && quickGroupId != null,
    staleTime: 10 * 60_000,
  });

  const sections: DetailSection[] =
    quickGroupId != null
      ? [
          ...(groupData?.units ?? [])
            .filter((u) => (u.details ?? []).length > 0)
            .map((u) => ({
              title: u.name || u.code || undefined,
              details: u.details,
            })),
          ...((groupData?.details ?? []).length > 0 &&
          (groupData?.units ?? []).length === 0
            ? [{ details: groupData!.details }]
            : []),
        ]
      : [{ details: unitData?.details ?? [] }];

  const total = sections.reduce((s, sec) => s + sec.details.length, 0);
  const loading = unitId ? unitLoading : groupLoading;

  const openDetail = (detail: LaximoDetail) => {
    if (!detail.oem) return;
    navigation.navigate("ClientVinOffers", {
      vehicle,
      oem: detail.oem,
      name: detail.name ?? undefined,
    });
  };

  const renderDetail = (d: LaximoDetail, idx: number) => (
    <Pressable
      key={`${d.oem}|${d.detail_id ?? ""}|${idx}`}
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
        <Text
          className="mt-0.5 text-xs"
          style={{ color: colors.inkMuted }}
          numberOfLines={1}
        >
          {[d.oem ? `OEM ${d.oem}` : null, d.code_on_image]
            .filter(Boolean)
            .join(" · ")}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={colors.inkFaint} />
    </Pressable>
  );

  return (
    <Screen>
      <Text
        className="mb-3 text-base font-semibold"
        style={{ color: colors.ink }}
      >
        {title}
      </Text>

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
          <Text className="mt-3 text-sm" style={{ color: colors.inkMuted }}>
            Загружаем детали…
          </Text>
        </View>
      ) : total === 0 ? (
        <Text
          className="py-8 text-center text-sm"
          style={{ color: colors.inkMuted }}
        >
          {(unitData ?? groupData)?.message || "В этом узле нет деталей."}
        </Text>
      ) : (
        sections.map((sec, sIdx) => (
          <View key={sIdx}>
            {sec.title ? (
              <Text
                className="mb-2 mt-3 text-xs font-semibold uppercase"
                style={{ color: colors.inkFaint }}
              >
                {sec.title}
              </Text>
            ) : null}
            {sec.details.map(renderDetail)}
          </View>
        ))
      )}
    </Screen>
  );
}
