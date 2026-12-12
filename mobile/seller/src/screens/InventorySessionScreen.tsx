import { useState } from "react";
import { FlatList, Pressable, View } from "react-native";
import { useRoute, type RouteProp } from "@react-navigation/native";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { describeError } from "@sg/shared/api/errors";
import {
  ConfirmDialog,
  Screen,
  SkeletonRows,
  useToast,
} from "@sg/shared/components/ui";
import { useTheme } from "@sg/shared/theme/useTheme";

import {
  completeInventorySession,
  fetchInventorySession,
  invalidateWarehouse,
  updateInventoryLinesBulk,
} from "../api/warehouse";
import type { RootStackParamList } from "../navigation/types";
import { AppText as Text, AppTextInput as TextInput } from "@sg/shared/components/ui";

export function InventorySessionScreen() {
  const { colors } = useTheme();
  const { show } = useToast();
  const queryClient = useQueryClient();
  const route =
    useRoute<RouteProp<RootStackParamList, "InventorySession">>();
  const id = route.params.id;

  const query = useQuery({
    queryKey: ["warehouse", "inventory", id],
    queryFn: () => fetchInventorySession(id),
  });

  const [counts, setCounts] = useState<Record<number, number>>({});
  const [confirmDone, setConfirmDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const session = query.data;
  const lines = session?.count_lines ?? [];
  const done = session?.status === "completed" || session?.status === "cancelled";

  const finish = async () => {
    setBusy(true);
    try {
      const dirty = lines
        .filter((l) => counts[l.id] !== undefined)
        .map((l) => ({ line_id: l.id, counted_qty: counts[l.id] }));
      if (dirty.length) {
        await updateInventoryLinesBulk(id, dirty);
      }
      await completeInventorySession(id);
      await invalidateWarehouse();
      void queryClient.invalidateQueries({ queryKey: ["warehouse"] });
      show("Инвентаризация завершена", "success");
      void query.refetch();
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setBusy(false);
      setConfirmDone(false);
    }
  };

  if (query.isLoading) {
    return (
      <Screen>
        <SkeletonRows count={6} />
      </Screen>
    );
  }
  if (!session) {
    return (
      <Screen>
        <Text className="py-10 text-center" style={{ color: colors.inkMuted }}>
          Сессия не найдена
        </Text>
      </Screen>
    );
  }

  return (
    <Screen scroll={false} contentContainerStyle={{ padding: 16 }}>
      <Text className="text-base font-semibold" style={{ color: colors.ink }}>
        {session.title || `Сессия №${session.id}`} · {session.lines_total} поз.
      </Text>
      <Text className="mb-3 mt-0.5 text-xs" style={{ color: colors.inkMuted }}>
        {session.storage_location_address || `Склад №${session.storage_location_id}`}
        {" · "}Статус: {done ? "завершена" : "в работе"} · посчитано{" "}
        {session.lines_counted}/{session.lines_total}
      </Text>

      <FlatList
        data={lines}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={{ paddingBottom: 24 }}
        ListEmptyComponent={
          <Text
            className="py-8 text-center text-sm"
            style={{ color: colors.inkMuted }}
          >
            Позиций пока нет
          </Text>
        }
        renderItem={({ item }) => {
          const counted =
            counts[item.id] ?? item.counted_qty ?? null;
          return (
            <View
              className="mb-2 flex-row items-center px-3.5 py-3"
              style={{
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: 17,
              }}
            >
              <View className="min-w-0 flex-1">
                <Text
                  className="text-sm"
                  style={{ color: colors.ink }}
                  numberOfLines={1}
                >
                  {item.product_name || `Товар №${item.product_id}`}
                </Text>
                <Text className="text-xs" style={{ color: colors.inkMuted }}>
                  {[item.product_brand, item.product_article]
                    .filter(Boolean)
                    .join(" · ")}
                  {item.product_brand || item.product_article ? " · " : ""}
                  Ожидалось: {item.expected_qty}
                </Text>
              </View>
              <TextInput
                defaultValue={counted != null ? String(counted) : ""}
                onChangeText={(v) => {
                  const qty = parseInt(v, 10);
                  setCounts((prev) => ({
                    ...prev,
                    [item.id]: Number.isNaN(qty) || qty < 0 ? 0 : qty,
                  }));
                }}
                placeholder="Факт"
                placeholderTextColor={colors.inkFaint}
                keyboardType="numeric"
                editable={!done}
                className="ml-3 w-20 rounded-lg px-3 py-2 text-center text-sm"
                style={{
                  backgroundColor: colors.surface,
                  color: colors.ink,
                }}
              />
            </View>
          );
        }}
      />

      {!done ? (
        <Pressable
          onPress={() => setConfirmDone(true)}
          disabled={busy}
          className="mt-2 items-center rounded-xl py-3.5"
          style={{ backgroundColor: colors.brand, opacity: busy ? 0.6 : 1 }}
        >
          <Text className="text-base font-semibold text-white">
            Завершить инвентаризацию
          </Text>
        </Pressable>
      ) : null}

      <ConfirmDialog
        visible={confirmDone}
        title="Завершить инвентаризацию?"
        message="Остатки будут скорректированы по фактическому количеству"
        confirmLabel="Завершить"
        onConfirm={() => void finish()}
        onCancel={() => setConfirmDone(false)}
      />
    </Screen>
  );
}
