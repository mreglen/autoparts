import { useMemo } from "react";
import { FlatList, Pressable, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useQuery } from "@tanstack/react-query";

import {
  fetchUserChats,
  isAutoserviceChat,
  type ChatListItem,
} from "@sg/shared/api/chats";
import {
  Screen,
  ScreenHeader,
  SkeletonRows,
} from "@sg/shared/components/ui";
import { useTheme } from "@sg/shared/theme/useTheme";
import { formatDayMonth, plural } from "@sg/shared/utils/format";

import { NotificationsBell } from "../components/NotificationsBell";
import type { RootStackParamList } from "../navigation/types";
import { AppText as Text } from "@sg/shared/components/ui";

function chatTitle(chat: ChatListItem): string {
  return (
    chat.title ||
    chat.buyer_name ||
    chat.organization_name ||
    "Покупатель"
  );
}

function chatTimeLabel(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const diffMs = Date.now() - date.getTime();
  if (diffMs < 60_000) return "только что";
  if (diffMs < 3_600_000) {
    const mins = Math.floor(diffMs / 60_000);
    return `${mins} ${plural(mins, "минуту", "минуты", "минут")} назад`;
  }
  if (diffMs < 86_400_000) {
    const hours = Math.floor(diffMs / 3_600_000);
    return `${hours} ${plural(hours, "час", "часа", "часов")} назад`;
  }
  return formatDayMonth(value);
}

export function ChatsScreen() {
  const { colors } = useTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const query = useQuery({
    queryKey: ["user-chats"],
    queryFn: fetchUserChats,
    refetchInterval: 20_000,
  });

  const chats = useMemo(() => {
    const raw = query.data?.data?.chats ?? [];
    return raw
      .filter((c) => !isAutoserviceChat(c))
      .slice()
      .sort(
        (a, b) =>
          new Date(b.updated_at || b.last_message?.created_at || 0).getTime() -
          new Date(a.updated_at || a.last_message?.created_at || 0).getTime(),
      );
  }, [query.data]);

  return (
    <Screen scroll={false} contentContainerStyle={{ padding: 0 }}>
      <View className="px-4 pb-2 pt-3">
        <ScreenHeader
            title="Сообщения"
            right={<NotificationsBell />}
          />
      </View>

      {query.isLoading ? (
        <View className="px-4">
          <SkeletonRows count={6} />
        </View>
      ) : (
        <FlatList
          data={chats}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
          onRefresh={() => void query.refetch()}
          refreshing={query.isRefetching}
          ListEmptyComponent={
            <Text
              className="py-10 text-center text-sm"
              style={{ color: colors.inkMuted }}
            >
              Диалогов с покупателями пока нет
            </Text>
          }
          renderItem={({ item }) => {
            const lastText =
              item.last_message?.message || item.last_message_text || "";
            const lastAt = item.last_message?.created_at || item.updated_at;
            const unread = item.unread_count > 0;
            const initial = (chatTitle(item) || "Ч")
              .charAt(0)
              .toUpperCase();
            return (
              <Pressable
                onPress={() =>
                  navigation.navigate("ChatThread", {
                    chatId: item.id,
                    title: chatTitle(item),
                  })
                }
                className="mb-2 flex-row items-center px-3 py-3"
                style={{
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: 17,
                }}
              >
                <View
                  className="mr-3 h-11 w-11 items-center justify-center rounded-full"
                  style={{ backgroundColor: colors.brandSoft }}
                >
                  <Text
                    className="text-base font-bold"
                    style={{ color: colors.brand }}
                  >
                    {initial}
                  </Text>
                </View>
                <View className="min-w-0 flex-1">
                  <View className="flex-row items-center justify-between">
                    <Text
                      className="flex-1 text-[15px]"
                      style={{
                        color: colors.ink,
                        fontWeight: unread ? "700" : "600",
                      }}
                      numberOfLines={1}
                    >
                      {chatTitle(item)}
                    </Text>
                    <Text
                      className="ml-2 text-[11px]"
                      style={{ color: colors.inkFaint }}
                    >
                      {chatTimeLabel(lastAt)}
                    </Text>
                  </View>
                  <View className="mt-0.5 flex-row items-center">
                    <Text
                      className="flex-1 text-sm"
                      style={{
                        color: unread ? colors.inkSoft : colors.inkMuted,
                      }}
                      numberOfLines={1}
                    >
                      {lastText || "Нет сообщений"}
                    </Text>
                    {unread ? (
                      <View
                        className="ml-2 h-5 min-w-[20px] items-center justify-center rounded-full px-1.5"
                        style={{ backgroundColor: colors.brand }}
                      >
                        <Text
                          className="text-[11px] font-bold"
                          style={{ color: "#fff" }}
                        >
                          {item.unread_count}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              </Pressable>
            );
          }}
        />
      )}
    </Screen>
  );
}
