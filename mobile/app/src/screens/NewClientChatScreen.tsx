import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useQuery } from "@tanstack/react-query";

import {
  fetchChatClientTopics,
  openAutoserviceClientChat,
  searchChatClients,
  type AutoserviceChatClient,
} from "../api/chats";
import { describeError } from "../api/errors";
import {
  Button,
  DetailHeader,
  EmptyState,
  Screen,
  SearchField,
  SkeletonRows,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { formatDayMonth, formatTime } from "../utils/format";
import { AppText as Text } from "@sg/shared/components/ui";

type Topic =
  | { type: "general" }
  | { type: "booking"; id: number }
  | { type: "order"; id: number };

const BOOKING_STATUS: Record<string, string> = {
  new: "Новая",
  confirmed: "Подтверждена",
  in_progress: "В работе",
  done: "Выполнена",
  cancelled: "Отменена",
  processed: "Обработана",
};

const ORDER_STATUS: Record<string, string> = {
  pending: "Ожидание",
  in_progress: "В работе",
  done: "Выполнен",
  completed: "Закрыт",
  cancelled: "Отменён",
  review: "На проверке",
};

function bookingDateLabel(booking: { preferred_date: string; preferred_time?: string | null }) {
  const date = formatDayMonth(booking.preferred_date);
  const time = booking.preferred_time ? formatTime(booking.preferred_time) : "";
  return [date, time].filter(Boolean).join(", ");
}

export function NewClientChatScreen() {
  const { colors } = useTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { show } = useToast();
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [client, setClient] = useState<AutoserviceChatClient | null>(null);
  const [topic, setTopic] = useState<Topic>({ type: "general" });
  const [opening, setOpening] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setDebounced(search), 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [search]);

  const clientsQuery = useQuery({
    queryKey: ["chat-clients", debounced],
    queryFn: () => searchChatClients(debounced),
    enabled: !client,
  });

  const topicsQuery = useQuery({
    queryKey: ["chat-client-topics", client?.id],
    queryFn: () => fetchChatClientTopics(client!.id),
    enabled: Boolean(client),
  });

  const handleSelectClient = (c: AutoserviceChatClient) => {
    setClient(c);
    setTopic({ type: "general" });
  };

  const handleOpen = async () => {
    if (!client || opening) return;
    setOpening(true);
    try {
      const chat = await openAutoserviceClientChat({
        clientId: client.id,
        bookingId: topic.type === "booking" ? topic.id : null,
        repairOrderId: topic.type === "order" ? topic.id : null,
      });
      navigation.replace("ChatThread", {
        chatId: chat.id,
        title: chat.title || client.name,
      });
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setOpening(false);
    }
  };

  const topicButton = (
    active: boolean,
    title: string,
    subtitle?: string,
    onPress?: () => void,
  ) => (
    <Pressable
      key={title}
      onPress={onPress}
      className="mb-2 px-4 py-3"
      style={{
        backgroundColor: active ? colors.brandSoft : colors.surface,
        borderWidth: 1,
        borderColor: active ? colors.brand : colors.line,
        borderRadius: 16,
      }}
    >
      <Text style={{ color: colors.ink, fontSize: 14, fontWeight: "700" }}>
        {title}
      </Text>
      {subtitle ? (
        <Text
          className="mt-0.5"
          style={{ color: colors.inkMuted, fontSize: 11.5 }}
          numberOfLines={1}
        >
          {subtitle}
        </Text>
      ) : null}
    </Pressable>
  );

  return (
    <Screen scroll={false}>
      {!client ? (
        <DetailHeader
          title="Написать клиенту"
          subtitle="Начать диалог с клиентом сервиса"
          onBack={() => navigation.goBack()}
        />
      ) : (
        <DetailHeader
          title={`Чат с ${client.name}`}
          subtitle="Выберите тему переписки"
          onBack={() => setClient(null)}
        />
      )}

      {!client ? (
        <>
          <View className="mt-3">
            <SearchField
              value={search}
              onChangeText={setSearch}
              placeholder="Имя или телефон клиента"
            />
          </View>
          {clientsQuery.isLoading ? (
            <View className="mt-3">
              <SkeletonRows count={6} />
            </View>
          ) : (
            <ScrollView
              className="mt-2.5 flex-1"
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {(clientsQuery.data ?? []).length === 0 ? (
                <EmptyState title="Клиенты не найдены" />
              ) : (
                (clientsQuery.data ?? []).map((c) => {
                  const hasAccount = Boolean(c.user_id);
                  return (
                    <Pressable
                      key={c.id}
                      disabled={!hasAccount}
                      onPress={() => handleSelectClient(c)}
                      className="mb-2 flex-row items-center justify-between px-4"
                      style={{
                        minHeight: 58,
                        backgroundColor: colors.surface,
                        borderWidth: 1,
                        borderColor: colors.line,
                        borderRadius: 16,
                        opacity: hasAccount ? 1 : 0.55,
                      }}
                    >
                      <View className="min-w-0 flex-1">
                        <Text
                          style={{
                            color: colors.ink,
                            fontSize: 14,
                            fontWeight: "700",
                          }}
                          numberOfLines={1}
                        >
                          {c.name}
                        </Text>
                        <Text
                          style={{ color: colors.inkMuted, fontSize: 11.5 }}
                          numberOfLines={1}
                        >
                          {c.phone}
                        </Text>
                      </View>
                      {!hasAccount ? (
                        <Text
                          className="ml-2"
                          style={{ color: colors.inkFaint, fontSize: 11 }}
                        >
                          нет аккаунта
                        </Text>
                      ) : (
                        <ChevronRight size={16} color={colors.inkFaint} />
                      )}
                    </Pressable>
                  );
                })
              )}
            </ScrollView>
          )}
        </>
      ) : (
        <ScrollView
          className="mt-3 flex-1"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Text
            className="mb-2"
            style={{
              color: colors.inkMuted,
              fontSize: 11.5,
              fontWeight: "700",
              letterSpacing: 0.5,
            }}
          >
            ТЕМА ПЕРЕПИСКИ
          </Text>
          {topicButton(topic.type === "general", "Общая переписка", "без привязки к заказу", () =>
            setTopic({ type: "general" }),
          )}
          {topicsQuery.isLoading ? (
            <SkeletonRows count={3} />
          ) : (
            <>
              {(topicsQuery.data?.bookings?.length ?? 0) > 0 ? (
                <>
                  <Text
                    className="mb-2 mt-3"
                    style={{
                      color: colors.inkMuted,
                      fontSize: 11.5,
                      fontWeight: "700",
                      letterSpacing: 0.5,
                    }}
                  >
                    ЗАПИСИ НА ОСМОТР
                  </Text>
                  {topicsQuery.data!.bookings.map((b) =>
                    topicButton(
                      topic.type === "booking" && topic.id === b.id,
                      `Запись №${b.id} · ${bookingDateLabel(b)}`,
                      [b.vehicle_label, BOOKING_STATUS[b.status] || b.status].filter(Boolean).join(" · "),
                      () => setTopic({ type: "booking", id: b.id }),
                    ),
                  )}
                </>
              ) : null}
              {(topicsQuery.data?.orders?.length ?? 0) > 0 ? (
                <>
                  <Text
                    className="mb-2 mt-3"
                    style={{
                      color: colors.inkMuted,
                      fontSize: 11.5,
                      fontWeight: "700",
                      letterSpacing: 0.5,
                    }}
                  >
                    ЗАКАЗ-НАРЯДЫ
                  </Text>
                  {topicsQuery.data!.orders.map((o) =>
                    topicButton(
                      topic.type === "order" && topic.id === o.id,
                      `Заказ-наряд №${o.order_number || o.id}`,
                      [o.vehicle_label, ORDER_STATUS[o.status] || o.status].filter(Boolean).join(" · "),
                      () => setTopic({ type: "order", id: o.id }),
                    ),
                  )}
                </>
              ) : null}
            </>
          )}
          <View className="mb-8 mt-4">
            <Button
              title={opening ? "Открытие…" : "Открыть чат"}
              onPress={() => void handleOpen()}
              loading={opening}
            />
          </View>
        </ScrollView>
      )}
    </Screen>
  );
}
