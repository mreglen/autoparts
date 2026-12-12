import { useState } from "react";
import { FlatList, Modal, Pressable, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { describeError } from "@sg/shared/api/errors";
import { useSession } from "@sg/shared/auth/session";
import {
  ListRow,
  Screen,
  SearchField,
  SkeletonRows,
  useToast,
} from "@sg/shared/components/ui";
import { useTheme } from "@sg/shared/theme/useTheme";
import { toIsoDate } from "@sg/shared/utils/format";

import {
  fetchProducts,
  fetchStorageLocations,
  type Product,
} from "../api/products";
import { AppText as Text, AppTextInput as TextInput } from "@sg/shared/components/ui";
import {
  createStockIn,
  createStockOut,
  invalidateWarehouse,
} from "../api/warehouse";

interface Line {
  product: Product;
  quantity: number;
  price?: number;
}

/** Общий конструктор документа: склад + поиск товара + количество и цена по позиции. */
export function StockDocumentScreen({ kind }: { kind: "in" | "out" }) {
  const { colors } = useTheme();
  const { show } = useToast();
  const { user } = useSession();
  const navigation = useNavigation();
  const queryClient = useQueryClient();

  const locations = useQuery({
    queryKey: ["storage-locations"],
    queryFn: fetchStorageLocations,
  });

  const [locationId, setLocationId] = useState<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<Product[]>([]);
  const [searching, setSearching] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const inputStyle = {
    backgroundColor: colors.surfaceSubtle,
    color: colors.ink,
  } as const;

  const doSearch = async (q: string) => {
    setSearch(q);
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    try {
      const res = await fetchProducts({ q: q.trim(), pageSize: 20 });
      setResults(res.data?.items ?? []);
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const addLine = (p: Product) => {
    setLines((prev) =>
      prev.some((l) => l.product.id === p.id)
        ? prev
        : [...prev, { product: p, quantity: 1, price: p.price ?? undefined }],
    );
    setResults([]);
    setSearch("");
  };

  const updateLine = (id: number, patch: Partial<Line>) =>
    setLines((prev) =>
      prev.map((l) => (l.product.id === id ? { ...l, ...patch } : l)),
    );

  const locationName = locations.data?.data?.find(
    (l) => l.id === locationId,
  )?.address;

  const submit = async () => {
    setError("");
    if (!locationId) {
      setError("Выберите склад");
      return;
    }
    if (!lines.length) {
      setError("Добавьте хотя бы одну позицию");
      return;
    }
    if (lines.some((l) => !l.quantity || l.quantity <= 0)) {
      setError("Количество должно быть больше нуля");
      return;
    }
    if (kind === "out" && !user?.organizationId) {
      setError("Нет организации в профиле");
      return;
    }
    setBusy(true);
    try {
      const note = comment.trim();
      for (const l of lines) {
        if (kind === "in") {
          await createStockIn({
            product_id: l.product.id,
            storage_location_id: locationId,
            quantity: l.quantity,
            sale_price: l.price ?? 0,
          });
        } else {
          const salePrice = l.price ?? 0;
          await createStockOut({
            organization_id: user!.organizationId!,
            user_id: user!.id,
            product_id: l.product.id,
            storage_location_id: locationId,
            quantity: l.quantity,
            sale_price: salePrice,
            movement_date: toIsoDate(new Date()),
            reason: salePrice > 0 ? note || null : note || "Списание",
          });
        }
      }
      await invalidateWarehouse();
      void queryClient.invalidateQueries({ queryKey: ["warehouse"] });
      show(kind === "in" ? "Приход проведён" : "Расход проведён", "success");
      navigation.goBack();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll={false} contentContainerStyle={{ padding: 16 }}>
      <ListRow
        title={locationName || "Склад"}
        subtitle={locationId ? "Выбран" : "Обязательно"}
        onPress={() => setPickerOpen(true)}
      />

      <View className="mt-3">
        <SearchField
          value={search}
          onChangeText={(v) => void doSearch(v)}
          placeholder="Поиск запчасти: название или артикул"
        />
      </View>
      {searching ? (
        <Text className="mb-2 text-xs" style={{ color: colors.inkMuted }}>
          Поиск…
        </Text>
      ) : null}
      {results.length ? (
        <View
          className="mb-3 rounded-xl p-1"
          style={{ backgroundColor: colors.surface }}
        >
          <FlatList
            data={results}
            keyExtractor={(item) => String(item.id)}
            style={{ maxHeight: 220 }}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <Pressable
                onPress={() => addLine(item)}
                className="rounded-lg px-3 py-2.5"
              >
                <Text className="text-sm" style={{ color: colors.ink }}>
                  {item.name}
                </Text>
                <Text className="text-xs" style={{ color: colors.inkMuted }}>
                  {[item.brand, item.article].filter(Boolean).join(" · ")} ·{" "}
                  {item.quantity ?? 0} шт
                </Text>
              </Pressable>
            )}
          />
        </View>
      ) : null}

      <FlatList
        data={lines}
        keyExtractor={(item) => String(item.product.id)}
        contentContainerStyle={{ paddingBottom: 24 }}
        ListEmptyComponent={
          <Text
            className="py-8 text-center text-sm"
            style={{ color: colors.inkMuted }}
          >
            Позиций пока нет — найдите запчасть выше
          </Text>
        }
        renderItem={({ item }) => (
          <View
            className="mb-2 px-3.5 py-3"
            style={{
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.line,
              borderRadius: 17,
            }}
          >
            <View className="flex-row items-center justify-between">
              <Text
                className="flex-1 text-sm"
                style={{ color: colors.ink }}
                numberOfLines={1}
              >
                {item.product.name}
              </Text>
              <Pressable
                onPress={() =>
                  setLines((prev) =>
                    prev.filter((l) => l.product.id !== item.product.id),
                  )
                }
                hitSlop={8}
              >
                <Text className="text-xs" style={{ color: colors.danger }}>
                  Убрать
                </Text>
              </Pressable>
            </View>
            <View className="mt-2 flex-row gap-2">
              <TextInput
                value={String(item.quantity)}
                onChangeText={(v) =>
                  updateLine(item.product.id, {
                    quantity: parseInt(v, 10) || 0,
                  })
                }
                placeholder="Кол-во"
                placeholderTextColor={colors.inkFaint}
                keyboardType="numeric"
                className="w-24 rounded-lg px-3 py-2 text-sm"
                style={inputStyle}
              />
              <TextInput
                value={item.price != null ? String(item.price) : ""}
                onChangeText={(v) =>
                  updateLine(item.product.id, {
                    price: Number(v.replace(",", ".")) || 0,
                  })
                }
                placeholder={
                  kind === "in" ? "Закупочная цена" : "Цена продажи (0 — списание)"
                }
                placeholderTextColor={colors.inkFaint}
                keyboardType="numeric"
                className="flex-1 rounded-lg px-3 py-2 text-sm"
                style={inputStyle}
              />
            </View>
          </View>
        )}
      />

      <TextInput
        value={comment}
        onChangeText={setComment}
        placeholder={kind === "in" ? "Комментарий" : "Причина/комментарий"}
        placeholderTextColor={colors.inkFaint}
        editable={!busy}
        className="mb-3 rounded-xl px-4 py-3 text-base"
        style={inputStyle}
      />

      {error ? (
        <Text className="mb-3 text-sm" style={{ color: colors.danger }}>
          {error}
        </Text>
      ) : null}

      <Pressable
        onPress={submit}
        disabled={busy}
        className="items-center rounded-xl py-3.5"
        style={{ backgroundColor: colors.brand, opacity: busy ? 0.6 : 1 }}
      >
        <Text className="text-base font-semibold text-white">
          {busy
            ? "Проведение…"
            : kind === "in"
              ? "Провести приход"
              : "Провести расход"}
        </Text>
      </Pressable>

      <Modal
        visible={pickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setPickerOpen(false)}
      >
        <Pressable
          className="flex-1 items-center justify-center bg-black/40 p-6"
          onPress={() => setPickerOpen(false)}
        >
          <Pressable
            className="w-full max-w-sm rounded-2xl p-2"
            style={{ backgroundColor: colors.surface }}
            onPress={(e) => e.stopPropagation()}
          >
            {locations.isLoading ? (
              <SkeletonRows count={3} />
            ) : (
              <FlatList
                data={locations.data?.data ?? []}
                keyExtractor={(item) => String(item.id)}
                style={{ maxHeight: 360 }}
                renderItem={({ item }) => (
                  <ListRow
                    title={item.address || item.name || `Склад №${item.id}`}
                    onPress={() => {
                      setLocationId(item.id);
                      setPickerOpen(false);
                    }}
                  />
                )}
                ListEmptyComponent={
                  <Text
                    className="py-6 text-center text-sm"
                    style={{ color: colors.inkMuted }}
                  >
                    Склады не найдены
                  </Text>
                }
              />
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}
