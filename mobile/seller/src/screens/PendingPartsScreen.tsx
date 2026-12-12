import { FlatList, Pressable, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useQuery } from "@tanstack/react-query";

import { describeError } from "@sg/shared/api/errors";
import {
  ScreenHeader,
  Screen,
  SkeletonRows,
  StaleDataBadge,
} from "@sg/shared/components/ui";
import { useTheme } from "@sg/shared/theme/useTheme";
import { formatDayMonth } from "@sg/shared/utils/format";

import { fetchMyPendingProducts } from "../api/products";
import type { RootStackParamList } from "../navigation/types";
import { AppText as Text } from "@sg/shared/components/ui";

export function PendingPartsScreen() {
  const { colors } = useTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const query = useQuery({
    queryKey: ["pending-products", "my"],
    queryFn: fetchMyPendingProducts,
  });
  const items = query.data?.data ?? [];

  return (
    <Screen scroll={false} contentContainerStyle={{ padding: 0 }}>
      <View className="px-4 pt-3">
        <ScreenHeader title="Новые запчасти" subtitle="Ожидают модерации" />
      </View>
      {query.data?.stale ? (
        <View className="px-4 pt-3">
          <StaleDataBadge fetchedAt={query.data.fetchedAt} />
        </View>
      ) : null}
      {query.error ? (
        <Text
          className="px-4 pt-3 text-xs"
          style={{ color: colors.danger }}
        >
          {describeError(query.error)}
        </Text>
      ) : null}

      {query.isLoading && items.length === 0 ? (
        <View className="px-4 pt-3">
          <SkeletonRows count={5} />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
          refreshing={query.isRefetching}
          onRefresh={() => void query.refetch()}
          ListEmptyComponent={
            <Text
              className="py-10 text-center text-sm"
              style={{ color: colors.inkMuted }}
            >
              Черновиков на модерации нет
            </Text>
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() =>
                navigation.navigate("PendingPartDetail", { id: item.id })
              }
              className="mb-2 px-3.5 py-3"
              style={{
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: 17,
              }}
            >
              <Text
                className="text-sm font-semibold"
                style={{ color: colors.ink }}
                numberOfLines={1}
              >
                {item.name || "Без названия"}
              </Text>
              <Text
                className="mt-0.5 text-xs"
                style={{ color: colors.inkMuted }}
                numberOfLines={1}
              >
                {[item.brand, item.article].filter(Boolean).join(" · ") || "—"}
              </Text>
              <View className="mt-1 flex-row items-center justify-between">
                <Text className="text-xs" style={{ color: colors.inkFaint }}>
                  {formatDayMonth(item.created_at)} ·{" "}
                  {item.internal_code || ""}
                </Text>
                <Text
                  className="text-xs font-medium"
                  style={{
                    color:
                      item.status === "rejected"
                        ? colors.danger
                        : colors.brand,
                  }}
                >
                  {item.status === "rejected"
                    ? "Отклонено"
                    : "На модерации"}
                </Text>
              </View>
            </Pressable>
          )}
        />
      )}
    </Screen>
  );
}
