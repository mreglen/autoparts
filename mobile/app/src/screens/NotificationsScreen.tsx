import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import {
  fetchNotificationFeed,
  markAllNotificationsRead,
  markNotificationRead,
  type UserNotification,
} from "../api/notifications";
import { describeError } from "../api/errors";
import { useAppRole } from "../auth/roles";
import {
  EmptyState,
  FadeSlideIn,
  Screen,
  SearchField,
  SkeletonRows,
  StaleDataBadge,
  useToast,
} from "../components/ui";
import type {
  AppTabsParamList,
  RootStackParamList,
} from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { plural } from "../utils/format";
import { resolveMobileNotificationTarget } from "../utils/notificationTarget";
import { AppText as Text } from "@sg/shared/components/ui";

function timeLabel(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const diffMs = Date.now() - d.getTime();
  if (diffMs < 60_000) return "только что";
  if (diffMs < 3_600_000) {
    const mins = Math.floor(diffMs / 60_000);
    return `${mins} ${plural(mins, "минуту", "минуты", "минут")} назад`;
  }
  if (diffMs < 86_400_000) {
    const hours = Math.floor(diffMs / 3_600_000);
    return `${hours} ${plural(hours, "час", "часа", "часов")} назад`;
  }
  const day = d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" });
  return d.getFullYear() === new Date().getFullYear() ? day : `${day}.${d.getFullYear()}`;
}

export function NotificationsScreen() {
  const { colors } = useTheme();
  const { show } = useToast();
  const { activeRole } = useAppRole();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [items, setItems] = useState<UserNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [stale, setStale] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightId, setHighlightId] = useState<number | null>(null);
  const seenIdsRef = useRef<Set<number> | null>(null);

  // Сотрудник автосервиса видит только категорию autoservice; клиент — все.
  const categories = activeRole === "staff" ? "autoservice" : null;

  const load = useCallback(
    async (isRefresh = false, silent = false) => {
      if (isRefresh && !silent) setRefreshing(true);
      else if (!isRefresh) setLoading(true);
      try {
        const r = await fetchNotificationFeed(100, categories);
        const next = r.data?.items ?? [];
        if (seenIdsRef.current !== null) {
          const fresh = next.filter((n) => !seenIdsRef.current!.has(n.id));
          if (fresh.length > 0 && !fresh.every((n) => n.is_read)) {
            show(fresh[0].title, "info");
          }
        }
        seenIdsRef.current = new Set(next.map((n) => n.id));
        setItems(next);
        setUnread(r.data?.unread_count ?? 0);
        setStale(r.stale ? r.fetchedAt : null);
      } catch (e) {
        show(describeError(e), "error");
      } finally {
        setLoading(false);
        if (!silent) setRefreshing(false);
      }
    },
    [categories, show],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- первичная загрузка
    void load();
    const timer = setInterval(() => void load(true, true), 20_000);
    return () => clearInterval(timer);
  }, [load]);

  // Автоочистка подсветки через 2 секунды
  useEffect(() => {
    if (highlightId !== null) {
      const t = setTimeout(() => setHighlightId(null), 2000);
      return () => clearTimeout(t);
    }
  }, [highlightId]);

  // Сброс подсветки при уходе с экрана
  useFocusEffect(
    useCallback(() => {
      return () => {
        setHighlightId(null);
      };
    }, []),
  );

  const openItem = async (item: UserNotification) => {
    setHighlightId(item.id);
    if (!item.is_read) {
      setItems((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, is_read: true } : n)),
      );
      setUnread((prev) => Math.max(0, prev - 1));
      try {
        await markNotificationRead(item.id);
      } catch {
        // read-флаг уже обновлён оптимистично
      }
    }
    const target = resolveMobileNotificationTarget(item, activeRole === "client");
    if (target) {
      const { screen, params } = target;
      if (screen === "Tab") {
        navigation.navigate("Main", {
          screen: params.tab! as keyof AppTabsParamList,
        });
      } else if (screen === "ChatThread") {
        navigation.navigate("ChatThread", { chatId: params.chatId!, title: params.title });
      } else if (screen === "BookingDetail") {
        navigation.navigate("BookingDetail", { id: params.id! });
      } else if (screen === "OrderDetail") {
        navigation.navigate("OrderDetail", { id: params.id! });
      } else if (screen === "ClientOrder") {
        navigation.navigate("ClientOrder", { orderId: params.orderId! });
      }
    }
  };

  const readAll = async () => {
    setBusy(true);
    try {
      await markAllNotificationsRead();
      setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnread(0);
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const q = query.trim().toLowerCase();
  const visibleItems = q
    ? items.filter((n) =>
        `${n.title} ${n.body ?? ""}`.toLowerCase().includes(q),
      )
    : items;

  return (
    <Screen underHeader scroll={false}>
      <View className="flex-row items-center justify-between">
        <Text style={{ color: colors.inkMuted, fontSize: 12.5 }}>
          {unread > 0 ? `Непрочитанных: ${unread}` : "Все прочитаны"}
        </Text>
        {unread > 0 ? (
          <Pressable onPress={() => void readAll()} disabled={busy} hitSlop={8}>
            <Text
              style={{
                color: colors.brand,
                fontSize: 12.5,
                fontWeight: "700",
                opacity: busy ? 0.5 : 1,
              }}
            >
              Прочитать все
            </Text>
          </Pressable>
        ) : null}
      </View>

      {items.length > 0 ? (
        <View className="mt-3">
          <SearchField
            value={query}
            onChangeText={setQuery}
            placeholder="Поиск по уведомлениям"
          />
        </View>
      ) : null}
      {stale != null ? <StaleDataBadge fetchedAt={stale} /> : null}

      <ScrollView
        className="mt-2.5 flex-1"
        contentContainerStyle={{ paddingBottom: 12 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void load(true)}
            tintColor={colors.brand}
          />
        }
      >
        {loading ? (
          <SkeletonRows count={6} />
        ) : visibleItems.length === 0 ? (
          <EmptyState
            title={q ? "Ничего не найдено" : "Уведомлений нет"}
          />
        ) : (
          visibleItems.map((n, i) => (
            <FadeSlideIn key={n.id} index={i} style={{ marginBottom: 8 }}>
              <Pressable
                onPress={() => void openItem(n)}
                className="flex-row px-4 py-3"
                style={{
                  backgroundColor:
                    highlightId === n.id ? colors.brandSoft : colors.surface,
                  borderWidth: 1,
                  borderColor:
                    highlightId === n.id ? colors.brand : colors.line,
                  borderRadius: 14,
                }}
              >
                <View className="min-w-0 flex-1">
                  <Text
                    style={{
                      color: n.is_read ? colors.inkMuted : colors.ink,
                      fontSize: 13.5,
                      lineHeight: 18,
                      fontWeight: n.is_read ? "500" : "700",
                    }}
                    numberOfLines={2}
                  >
                    {n.title}
                  </Text>
                  {n.body ? (
                    <Text
                      className="mt-0.5"
                      style={{
                        color: colors.inkMuted,
                        fontSize: 12.5,
                        lineHeight: 17,
                      }}
                      numberOfLines={3}
                    >
                      {n.body}
                    </Text>
                  ) : null}
                  <Text
                    className="mt-1"
                    style={{ color: colors.inkFaint, fontSize: 11 }}
                  >
                    {timeLabel(n.created_at)}
                  </Text>
                </View>
                {!n.is_read ? (
                  <View
                    className="ml-2 mt-1.5"
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: colors.brand,
                    }}
                  />
                ) : null}
              </Pressable>
            </FadeSlideIn>
          ))
        )}
      </ScrollView>
    </Screen>
  );
}
