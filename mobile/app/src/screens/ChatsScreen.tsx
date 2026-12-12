import { useMemo, useState } from "react";
import { FlatList, Modal, Pressable, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, MessageSquare, Plus } from "lucide-react-native";

import {
  fetchAutoserviceChats,
  fetchUserChats,
  isAutoserviceChat,
  openClientAutoserviceChat,
  type ChatListItem,
} from "../api/chats";
import { describeError } from "../api/errors";
import { useAppRole } from "../auth/roles";
import { hasPermission, PERM } from "../auth/access";
import { currentPermissionCodes } from "../auth/permissions";
import { useSession } from "../auth/session";
import {
  Chip,
  EmptyState,
  ListRow,
  Screen,
  ScreenHeader,
  SkeletonRows,
  useToast,
} from "../components/ui";
import { NotificationsBell } from "../components/NotificationsBell";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { formatDayMonth, plural } from "../utils/format";
import { AppText as Text } from "@sg/shared/components/ui";

function chatTitle(chat: ChatListItem, isClient: boolean): string {
  if (isClient) return chat.organization_name || "Автосервис";
  return chat.title || chat.buyer_name || "Клиент автосервиса";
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

type ChatFilter = "all" | "unread" | "orders";

export function ChatsScreen() {
  const { colors } = useTheme();
  const { user } = useSession();
  const { activeRole, clientOrgs } = useAppRole();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { show } = useToast();
  const [opening, setOpening] = useState(false);
  const [orgPickerOpen, setOrgPickerOpen] = useState(false);
  const [filter, setFilter] = useState<ChatFilter>("all");

  const isClient = activeRole === "client";
  const codes = currentPermissionCodes();
  const canStaffChat = !isClient && hasPermission(user, codes, PERM.chat);

  const staffQuery = useQuery({
    queryKey: ["autoservice-chats"],
    queryFn: fetchAutoserviceChats,
    enabled: canStaffChat,
    refetchInterval: 20_000,
  });
  const clientQuery = useQuery({
    queryKey: ["user-chats"],
    queryFn: fetchUserChats,
    enabled: isClient,
    refetchInterval: 20_000,
  });

  const chats = useMemo(() => {
    const raw = isClient
      ? (clientQuery.data?.data?.chats ?? [])
      : (staffQuery.data ?? []);
    return raw
      .filter((c) =>
        isClient ? isAutoserviceChat(c) : c.chat_type === "autoservice",
      )
      .slice()
      .sort(
        (a, b) =>
          new Date(b.updated_at || b.last_message?.created_at || 0).getTime() -
          new Date(a.updated_at || a.last_message?.created_at || 0).getTime(),
      );
  }, [isClient, clientQuery.data, staffQuery.data]);

  const visibleChats = useMemo(() => {
    if (filter === "unread") return chats.filter((c) => c.unread_count > 0);
    if (filter === "orders")
      return chats.filter((c) => Boolean(c.autoservice_context_label));
    return chats;
  }, [chats, filter]);

  const loading = isClient ? clientQuery.isLoading : staffQuery.isLoading;

  const openThread = (chat: ChatListItem) => {
    navigation.navigate("ChatThread", {
      chatId: chat.id,
      title: chatTitle(chat, isClient),
    });
  };

  const handleWriteToService = async (organizationId?: string | null) => {
    if (opening) return;
    setOpening(true);
    try {
      const chat = await openClientAutoserviceChat(organizationId);
      openThread(chat);
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setOpening(false);
      setOrgPickerOpen(false);
    }
  };

  const handleNewChat = () => {
    if (isClient) {
      if (clientOrgs.length > 1) {
        setOrgPickerOpen(true);
      } else {
        void handleWriteToService(clientOrgs[0]?.organization_id ?? null);
      }
    } else {
      navigation.navigate("NewClientChat");
    }
  };

  const showNewChat = isClient || canStaffChat;

  return (
    <Screen scroll={false}>
      <ScreenHeader
        title="Сообщения"
        subtitle={
          isClient
            ? "Диалоги с автосервисами"
            : "Клиентские диалоги с контекстом заказа и записи"
        }
        right={
          <View className="ml-3 mt-1 flex-row items-center gap-2">
            <NotificationsBell />
            {showNewChat ? (
              <Pressable
                onPress={handleNewChat}
                disabled={opening}
                accessibilityLabel={
                  isClient ? "Написать автосервису" : "Новый чат клиенту"
                }
                hitSlop={10}
                className="p-1"
              >
                <Plus size={26} color={colors.ink} />
              </Pressable>
            ) : null}
          </View>
        }
      />

      <View className="mb-3 mt-4 flex-row gap-2">
        <Chip
          title="Все"
          active={filter === "all"}
          onPress={() => setFilter("all")}
        />
        <Chip
          title="Непрочитанные"
          active={filter === "unread"}
          onPress={() => setFilter("unread")}
        />
        <Chip
          title={isClient ? "По сервисам" : "По заказам"}
          active={filter === "orders"}
          onPress={() => setFilter("orders")}
        />
      </View>

      {loading ? (
        <SkeletonRows count={6} />
      ) : (
        <FlatList
          data={visibleChats}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={{ paddingBottom: 32, gap: 8 }}
          onRefresh={() => {
            if (isClient) void clientQuery.refetch();
            else void staffQuery.refetch();
          }}
          refreshing={
            isClient ? clientQuery.isRefetching : staffQuery.isRefetching
          }
          ListEmptyComponent={
            <EmptyState
              icon={<MessageSquare size={36} color={colors.inkFaint} />}
              title={
                filter !== "all"
                  ? "Ничего не найдено"
                  : isClient
                    ? "Чатов с автосервисом пока нет"
                    : "Клиентских чатов пока нет"
              }
              subtitle={
                filter === "all" && showNewChat
                  ? isClient
                    ? "Напишите автосервису — иконка «+» сверху"
                    : "Начните диалог с клиентом — иконка «+» сверху"
                  : undefined
              }
            />
          }
          renderItem={({ item }) => {
            const lastText =
              item.last_message?.message || item.last_message_text || "";
            const lastAt = item.last_message?.created_at || item.updated_at;
            const unread = item.unread_count > 0;
            const initial = (chatTitle(item, isClient) || "Ч")
              .charAt(0)
              .toUpperCase();
            return (
              <Pressable
                onPress={() => openThread(item)}
                className="flex-row items-center px-3 py-3"
                style={{
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: 18,
                }}
              >
                <View
                  className="h-11 w-11 items-center justify-center rounded-full"
                  style={{ backgroundColor: colors.brandSoft }}
                >
                  <Text
                    style={{
                      color: colors.brand,
                      fontSize: 15,
                      lineHeight: 19,
                      fontWeight: "800",
                    }}
                  >
                    {initial}
                  </Text>
                </View>
                <View className="ml-3 min-w-0 flex-1">
                  <View className="flex-row items-center justify-between">
                    <Text
                      className="flex-1"
                      style={{
                        color: colors.ink,
                        fontSize: 14,
                        lineHeight: 19,
                        fontWeight: "800",
                      }}
                      numberOfLines={1}
                    >
                      {chatTitle(item, isClient)}
                    </Text>
                    <Text
                      className="ml-2"
                      style={{
                        color: colors.inkMuted,
                        fontSize: 10.5,
                        lineHeight: 14,
                        fontWeight: "600",
                      }}
                    >
                      {chatTimeLabel(lastAt)}
                    </Text>
                  </View>
                  <Text
                    className="mt-0.5"
                    style={{
                      color: unread ? colors.inkSoft : colors.inkMuted,
                      fontSize: 11.7,
                      lineHeight: 17,
                    }}
                    numberOfLines={1}
                  >
                    {lastText || "Нет сообщений"}
                  </Text>
                  {item.autoservice_context_label ? (
                    <View
                      className="mt-1.5 self-start px-2"
                      style={{
                        backgroundColor: colors.brandSoft,
                        borderRadius: 12,
                        height: 24,
                        justifyContent: "center",
                      }}
                    >
                      <Text
                        style={{
                          color: colors.brand,
                          fontSize: 10.2,
                          lineHeight: 14,
                          fontWeight: "800",
                        }}
                        numberOfLines={1}
                      >
                        {item.autoservice_context_label}
                      </Text>
                    </View>
                  ) : null}
                </View>
                {unread ? (
                  <View
                    className="ml-2 h-6 min-w-[24px] items-center justify-center px-1.5"
                    style={{
                      backgroundColor: colors.brandSoft,
                      borderRadius: 12,
                    }}
                  >
                    <Text
                      style={{
                        color: colors.brand,
                        fontSize: 11,
                        lineHeight: 14,
                        fontWeight: "800",
                      }}
                    >
                      {item.unread_count}
                    </Text>
                  </View>
                ) : null}
                <ChevronRight
                  size={18}
                  color={colors.inkMuted}
                  style={{ marginLeft: 6 }}
                />
              </Pressable>
            );
          }}
        />
      )}

      <Modal
        visible={orgPickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setOrgPickerOpen(false)}
      >
        <Pressable
          className="flex-1 items-center justify-center bg-black/40 p-6"
          onPress={() => setOrgPickerOpen(false)}
        >
          <Pressable
            className="w-full max-w-sm p-2"
            style={{
              backgroundColor: colors.surface,
              borderRadius: 24,
              borderWidth: 1,
              borderColor: colors.line,
            }}
            onPress={(e) => e.stopPropagation()}
          >
            <Text
              className="px-3 pb-2 pt-1"
              style={{
                color: colors.ink,
                fontSize: 16.5,
                lineHeight: 21,
                fontWeight: "800",
              }}
            >
              Выберите автосервис
            </Text>
            {clientOrgs.map((org) => (
              <ListRow
                key={org.organization_id}
                title={org.organization_name ?? org.organization_id}
                onPress={() => void handleWriteToService(org.organization_id)}
              />
            ))}
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}
