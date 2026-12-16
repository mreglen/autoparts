import { useMemo } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, View } from "react-native";
import { useRoute, type RouteProp } from "@react-navigation/native";
import {
  CloudOff,
  MapPin,
  Navigation,
  Package,
  Phone,
} from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";

import { describeError } from "../api/errors";
import { fetchPublicOrg, type PublicOrg } from "../api/publicOrgs";
import { OrgMap } from "../components/OrgMap";
import { Button, Screen } from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { AppText as Text } from "@sg/shared/components/ui";

type DetailRoute = RouteProp<RootStackParamList, "ClientOrgDetail">;

function openInMaps(lat: number, lon: number, name: string) {
  const label = encodeURIComponent(name || "Автосервис");
  // geo: даёт выбор навигатора на Android; на iOS откроется в установленных картах.
  void Linking.openURL(`geo:${lat},${lon}?q=${lat},${lon}(${label})`).catch(
    () =>
      void Linking.openURL(
        `https://yandex.ru/maps/?pt=${lon},${lat}&z=16&l=map`,
      ),
  );
}

export function ClientOrgDetailScreen() {
  const { colors } = useTheme();
  const route = useRoute<DetailRoute>();
  const { orgId, org: prefill } = route.params;

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["public-org", orgId],
    queryFn: () => fetchPublicOrg(orgId),
    staleTime: 5 * 60_000,
    retry: 1,
  });

  // Координаты/город берём из detail, но если их там нет — из данных списка.
  const org: PublicOrg | null = useMemo(() => {
    const base = data ?? prefill ?? null;
    if (!base) return null;
    return {
      ...base,
      latitude: base.latitude ?? prefill?.latitude ?? null,
      longitude: base.longitude ?? prefill?.longitude ?? null,
      city: base.city ?? prefill?.city ?? null,
    };
  }, [data, prefill]);

  if (!org && isLoading) {
    return (
      <Screen underHeader scroll={false}>
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={colors.brand} />
        </View>
      </Screen>
    );
  }

  if (!org) {
    return (
      <Screen underHeader scroll={false}>
        <View className="flex-1 items-center justify-center px-6">
          <CloudOff size={36} color={colors.inkFaint} />
          <Text
            className="mt-3 text-center text-sm"
            style={{ color: colors.inkMuted }}
          >
            {error ? describeError(error) : "Автосервис не найден"}
          </Text>
          <Button
            title="Повторить"
            onPress={() => void refetch()}
            style={{ marginTop: 16 }}
          />
        </View>
      </Screen>
    );
  }

  const hasCoords =
    typeof org.latitude === "number" && typeof org.longitude === "number";

  return (
    <Screen underHeader scroll={false} contentContainerStyle={{ paddingTop: 8 }}>
      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 12 }}
      >
      <View
        className="mb-3 px-4 py-4"
        style={{
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 20,
        }}
      >
        <Text className="text-lg font-bold" style={{ color: colors.ink }}>
          {org.name}
        </Text>
        {org.city ? (
          <Text className="mt-0.5 text-sm" style={{ color: colors.inkMuted }}>
            {org.city}
          </Text>
        ) : null}

        {org.address ? (
          <View className="mt-3 flex-row items-start gap-2">
            <MapPin size={16} color={colors.inkMuted} style={{ marginTop: 2 }} />
            <Text className="min-w-0 flex-1 text-sm" style={{ color: colors.ink }}>
              {org.address}
            </Text>
          </View>
        ) : null}

        {org.phone ? (
          <Pressable
            onPress={() => void Linking.openURL(`tel:${org.phone}`)}
            className="mt-2 flex-row items-center gap-2"
          >
            <Phone size={16} color={colors.brand} />
            <Text className="text-sm font-medium" style={{ color: colors.brand }}>
              {org.phone}
            </Text>
          </Pressable>
        ) : null}

        {org.description ? (
          <Text
            className="mt-3 text-sm"
            style={{ color: colors.inkMuted, lineHeight: 20 }}
          >
            {org.description}
          </Text>
        ) : null}

        {org.has_catalog_items ? (
          <View className="mt-3 flex-row items-center gap-2">
            <Package size={15} color={colors.inkMuted} />
            <Text className="text-xs" style={{ color: colors.inkMuted }}>
              У сервиса есть запчасти в каталоге
            </Text>
          </View>
        ) : null}
      </View>

      {hasCoords ? (
        <OrgMap latitude={org.latitude!} longitude={org.longitude!} />
      ) : (
        <Text className="text-sm" style={{ color: colors.inkMuted }}>
          Точное расположение сервиса пока не указано.
        </Text>
      )}
      </ScrollView>

      {hasCoords ? (
        <Button
          title="Построить маршрут"
          variant="secondary"
          onPress={() => openInMaps(org.latitude!, org.longitude!, org.name)}
          icon={<Navigation size={17} color={colors.brand} />}
          style={{ marginTop: 8, minHeight: 46 }}
        />
      ) : null}
    </Screen>
  );
}
