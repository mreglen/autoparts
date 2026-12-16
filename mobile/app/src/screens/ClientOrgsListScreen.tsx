import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Building2, ChevronRight, CloudOff, MapPin } from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";

import { describeError } from "../api/errors";
import { fetchPublicAutoservices } from "../api/publicOrgs";
import {
  Button,
  EmptyState,
  Screen,
  SearchField,
  SkeletonRows,
  StaleDataBadge,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { AppText as Text } from "@sg/shared/components/ui";

export function ClientOrgsListScreen() {
  const { colors } = useTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [query, setQuery] = useState("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["public-autoservices"],
    queryFn: async () => {
      const res = await fetchPublicAutoservices();
      return { rows: res.data ?? [], fetchedAt: res.fetchedAt, stale: res.stale };
    },
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const rows = useMemo(() => {
    const all = data?.rows ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter((o) =>
      [o.name, o.address, o.city]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [data, query]);

  if (isLoading) {
    return (
      <Screen underHeader scroll={false}>
        <SkeletonRows count={5} />
      </Screen>
    );
  }

  if (error && !data) {
    return (
      <Screen underHeader scroll={false}>
        <View className="flex-1 items-center justify-center px-6">
          <CloudOff size={36} color={colors.inkFaint} />
          <Text
            className="mt-3 text-center text-sm"
            style={{ color: colors.inkMuted }}
          >
            {describeError(error)}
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

  return (
    <Screen underHeader contentContainerStyle={{ paddingTop: 8 }}>
      {data?.stale ? <StaleDataBadge fetchedAt={data.fetchedAt} /> : null}

      <SearchField
        value={query}
        onChangeText={setQuery}
        placeholder="Название или адрес автосервиса"
        className="mb-3"
      />

      {rows.length === 0 ? (
        <EmptyState
          icon={<Building2 size={26} color={colors.inkFaint} />}
          title="Автосервисы не найдены"
          subtitle="Попробуйте изменить запрос"
        />
      ) : (
        rows.map((org) => (
          <Pressable
            key={org.id}
            onPress={() =>
              navigation.navigate("ClientOrgDetail", { orgId: org.id, org })
            }
            className="mb-2 flex-row items-center gap-3 px-4 py-3"
            style={{
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.line,
              borderRadius: 17,
            }}
          >
            <View className="min-w-0 flex-1">
              <Text
                className="text-base font-semibold"
                style={{ color: colors.ink }}
                numberOfLines={1}
              >
                {org.name}
              </Text>
              {org.address ? (
                <View className="mt-1 flex-row items-center gap-1">
                  <MapPin size={12} color={colors.inkFaint} />
                  <Text
                    className="min-w-0 flex-1 text-xs"
                    style={{ color: colors.inkMuted }}
                    numberOfLines={1}
                  >
                    {org.address}
                  </Text>
                </View>
              ) : null}
            </View>
            <ChevronRight size={16} color={colors.inkFaint} />
          </Pressable>
        ))
      )}
    </Screen>
  );
}
