import { useState } from "react";
import { Pressable, View } from "react-native";
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { describeError } from "@sg/shared/api/errors";
import {
  ConfirmDialog,
  Screen,
  SkeletonRows,
  useToast,
} from "@sg/shared/components/ui";
import { useTheme } from "@sg/shared/theme/useTheme";
import { formatDayMonth } from "@sg/shared/utils/format";

import {
  deletePendingProduct,
  fetchPendingProduct,
  invalidateProducts,
} from "../api/products";
import type { RootStackParamList } from "../navigation/types";
import {
  Printer,
} from "lucide-react-native";
import { AppText as Text } from "@sg/shared/components/ui";

function Row({ label, value }: { label: string; value?: string | null }) {
  const { colors } = useTheme();
  if (!value) return null;
  return (
    <View className="flex-row justify-between py-1.5">
      <Text className="text-sm" style={{ color: colors.inkMuted }}>
        {label}
      </Text>
      <Text
        className="ml-3 flex-1 text-right text-sm"
        style={{ color: colors.ink }}
        numberOfLines={4}
      >
        {value}
      </Text>
    </View>
  );
}

export function PendingPartDetailScreen() {
  const { colors } = useTheme();
  const { show } = useToast();
  const queryClient = useQueryClient();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route =
    useRoute<RouteProp<RootStackParamList, "PendingPartDetail">>();
  const id = route.params.id;

  const query = useQuery({
    queryKey: ["pending-products", "detail", id],
    queryFn: () => fetchPendingProduct(id),
  });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const p = query.data;
  if (query.isLoading) {
    return (
      <Screen>
        <SkeletonRows count={6} />
      </Screen>
    );
  }
  if (!p) {
    return (
      <Screen>
        <Text className="py-10 text-center" style={{ color: colors.inkMuted }}>
          {query.error ? describeError(query.error) : "Черновик не найден"}
        </Text>
      </Screen>
    );
  }

  const remove = async () => {
    setBusy(true);
    try {
      await deletePendingProduct(id);
      await invalidateProducts();
      void queryClient.invalidateQueries({ queryKey: ["pending-products"] });
      show("Черновик удалён", "success");
      navigation.goBack();
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setBusy(false);
      setConfirmDelete(false);
    }
  };

  return (
    <Screen>
      <Text className="text-lg font-bold" style={{ color: colors.ink }}>
        {p.name || "Без названия"}
      </Text>
      <Text className="mt-1 text-sm" style={{ color: colors.inkMuted }}>
        {[p.brand, p.article].filter(Boolean).join(" · ") || "—"}
      </Text>
      <Text className="mt-1 text-xs" style={{ color: colors.inkFaint }}>
        Создан {formatDayMonth(p.created_at)} · {p.internal_code}
      </Text>

      <View
        className="mt-4 px-4 py-2"
        style={{
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 17,
        }}
      >
        <Row label="Цена" value={p.price != null ? `${Math.round(p.price).toLocaleString("ru-RU")} ₽` : null} />
        <Row label="Количество" value={p.quantity != null ? `${p.quantity} шт` : null} />
        <Row label="Состояние" value={p.is_new ? "Новая" : "Б/у"} />
        <Row
          label="Статус"
          value={p.status === "rejected" ? "Отклонено" : "На модерации"}
        />
        {p.rejection_reason ? (
          <Row label="Причина отказа" value={p.rejection_reason} />
        ) : null}
        {p.photos?.length ? (
          <Row label="Фото" value={`${p.photos.length} шт`} />
        ) : null}
      </View>

      {p.description ? (
        <Text className="mt-4 text-sm" style={{ color: colors.inkSoft }}>
          {p.description}
        </Text>
      ) : null}

      <View className="mt-5 gap-2">
        <Pressable
          onPress={() =>
            navigation.navigate("PrintLabel", {
              source: "pending",
              id: p.id,
            })
          }
          className="flex-row items-center justify-center rounded-xl py-3"
          style={{ backgroundColor: colors.brandSoft }}
        >
          <Printer size={18} color={colors.brand}  />
          <Text
            className="ml-2 text-sm font-semibold"
            style={{ color: colors.brand }}
          >
            Печать этикетки
          </Text>
        </Pressable>
        <Pressable
          onPress={() => setConfirmDelete(true)}
          disabled={busy}
          className="items-center rounded-xl py-3"
          style={{ backgroundColor: colors.dangerSoft }}
        >
          <Text
            className="text-sm font-semibold"
            style={{ color: colors.danger }}
          >
            Удалить черновик
          </Text>
        </Pressable>
      </View>

      <ConfirmDialog
        visible={confirmDelete}
        title="Удалить черновик?"
        message={p.name || ""}
        confirmLabel="Удалить"
        destructive
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDelete(false)}
      />
    </Screen>
  );
}
