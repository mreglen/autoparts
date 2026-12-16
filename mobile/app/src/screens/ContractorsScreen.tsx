import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  View,
} from "react-native";
import { ChevronRight, Plus } from "lucide-react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import {
  fetchContractors,
  type Contractor,
  type PageResponse,
} from "../api/directory";
import { describeError } from "../api/errors";
import { canAccessSection } from "../auth/access";
import { usePermissionCodes } from "../auth/permissions";
import { useSession } from "../auth/session";
import {
  EmptyState,
  Screen,
  SearchField,
  SkeletonRows,
  StaleDataBadge,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { AppText as Text } from "@sg/shared/components/ui";

type Props = NativeStackScreenProps<RootStackParamList, "Contractors">;

export function ContractorsScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const { show } = useToast();
  const { user } = useSession();
  const permissionCodes = usePermissionCodes();
  const canManage = canAccessSection(user, permissionCodes, "settings");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Contractor[]>([]);
  const [page, setPage] = useState<PageResponse<Contractor> | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [stale, setStale] = useState<number | null>(null);
  const offsetRef = useRef(0);
  const hasMoreRef = useRef(false);
  const [hasMore, setHasMore] = useState(false);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const r = await fetchContractors({ q: query || undefined, limit: 50 });
        setRows(r.data.items);
        setPage(r.data);
        setStale(r.stale ? r.fetchedAt : null);
        offsetRef.current = r.data.items.length;
        hasMoreRef.current = r.data.has_more;
        setHasMore(r.data.has_more);
      } catch (e) {
        show(describeError(e), "error");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [query, show],
  );

  useEffect(() => {
    const t = setTimeout(() => void load(), 400);
    return () => clearTimeout(t);
  }, [query]); // eslint-disable-line react-hooks/exhaustive-deps

  // После редактирования на экране подрядчика список обновляется при возврате.
  useFocusEffect(
    useCallback(() => {
      void load(true);
    }, [load]),
  );

  const loadMore = async () => {
    if (loadingMore || !hasMoreRef.current) return;
    setLoadingMore(true);
    try {
      const r = await fetchContractors({
        q: query || undefined,
        limit: 50,
        offset: offsetRef.current,
      });
      setRows((prev) => [...prev, ...r.data.items]);
      offsetRef.current += r.data.items.length;
      hasMoreRef.current = r.data.has_more;
      setHasMore(r.data.has_more);
      setStale(r.stale ? r.fetchedAt : null);
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <Screen underHeader scroll={false} contentContainerStyle={{ paddingTop: 8 }}>
      <View className="flex-row justify-end">
        {canManage ? (
          <Pressable
            onPress={() => navigation.navigate("ContractorDetail", undefined)}
            hitSlop={8}
            className="items-center justify-center"
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.line,
            }}
            accessibilityLabel="Добавить подрядчика"
          >
            <Plus size={18} color={colors.brand} />
          </Pressable>
        ) : null}
      </View>

      <View className="mt-3">
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Название"
        />
      </View>
      {stale ? <StaleDataBadge fetchedAt={stale} /> : null}

      <ScrollView
        className="mt-2.5 flex-1"
        contentContainerStyle={{ paddingBottom: 12, gap: 8 }}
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
        ) : rows.length === 0 ? (
          <EmptyState
            title="Подрядчики не добавлены"
            subtitle="Добавьте поставщиков и внешних исполнителей"
            actionTitle={canManage ? "Добавить подрядчика" : undefined}
            onAction={canManage ? () => navigation.navigate("ContractorDetail", undefined) : undefined}
          />
        ) : (
          rows.map((c) => (
            <Pressable
              key={c.id}
              onPress={canManage ? () => navigation.navigate("ContractorDetail", { contractor: c }) : undefined}
              className="flex-row items-center px-3"
              style={{
                minHeight: 64,
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: 17,
                opacity: c.is_active ? 1 : 0.55,
              }}
            >
              <View className="min-w-0 flex-1">
                <Text
                  style={{
                    color: colors.ink,
                    fontSize: 14,
                    lineHeight: 19,
                    fontWeight: "700",
                  }}
                  numberOfLines={1}
                >
                  {c.name}
                  {!c.is_active ? " · неактивен" : ""}
                </Text>
                <Text
                  style={{
                    color: colors.inkMuted,
                    fontSize: 11.5,
                    lineHeight: 16,
                  }}
                  numberOfLines={1}
                >
                  {[c.phone, c.note].filter(Boolean).join(" · ") || "—"}
                </Text>
                <Text
                  style={{
                    color: colors.inkFaint,
                    fontSize: 11,
                    lineHeight: 15,
                  }}
                  numberOfLines={1}
                >
                  {c.salary_type === "percent_work"
                    ? `${c.work_percent}% от работ`
                    : `фикс. ${c.salary_amount ?? 0}`}
                </Text>
              </View>
              <ChevronRight size={16} color={colors.inkFaint} />
            </Pressable>
          ))
        )}
        {hasMore && !loading ? (
          <Pressable
            onPress={() => void loadMore()}
            disabled={loadingMore}
            className="items-center py-3"
            style={{
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.line,
              borderRadius: 17,
            }}
          >
            {loadingMore ? (
              <ActivityIndicator color={colors.brand} />
            ) : (
              <Text
                style={{
                  color: colors.brand,
                  fontSize: 13.5,
                  fontWeight: "700",
                }}
              >
                Показать ещё{page ? ` (${rows.length}/${page.total})` : ""}
              </Text>
            )}
          </Pressable>
        ) : null}
      </ScrollView>

    </Screen>
  );
}
