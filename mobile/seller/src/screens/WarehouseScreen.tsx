import { useState } from "react";
import { FlatList, Modal, Pressable, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useQuery } from "@tanstack/react-query";

import { describeError } from "@sg/shared/api/errors";
import {
  ScreenHeader,
  ListRow,
  Screen,
  SkeletonRows,
  useToast,
} from "@sg/shared/components/ui";
import { useTheme } from "@sg/shared/theme/useTheme";
import { formatDayMonth, formatMoney } from "@sg/shared/utils/format";

import { fetchStorageLocations } from "../api/products";
import {
  createInventorySession,
  fetchInventorySessions,
  fetchLocationsWithCells,
  fetchStockIns,
  fetchStockOuts,
} from "../api/warehouse";
import { NotificationsBell } from "../components/NotificationsBell";
import type { RootStackParamList } from "../navigation/types";
import {
  QrCode,
} from "lucide-react-native";
import { AppText as Text } from "@sg/shared/components/ui";

function SectionTitle({
  title,
  action,
  onPress,
}: {
  title: string;
  action?: string;
  onPress?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View className="mb-2 mt-5 flex-row items-center justify-between">
      <Text className="text-sm font-semibold" style={{ color: colors.ink }}>
        {title}
      </Text>
      {action && onPress ? (
        <Pressable onPress={onPress}>
          <Text
            className="text-sm font-semibold"
            style={{ color: colors.brand }}
          >
            {action}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function productLabel(p?: { name?: string | null; article?: string | null } | null) {
  return p?.name || p?.article || "Товар";
}

export function WarehouseScreen() {
  const { colors } = useTheme();
  const { show } = useToast();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const locations = useQuery({
    queryKey: ["warehouse", "locations"],
    queryFn: fetchLocationsWithCells,
  });
  const storageLocations = useQuery({
    queryKey: ["storage-locations"],
    queryFn: fetchStorageLocations,
  });
  const stockIns = useQuery({
    queryKey: ["warehouse", "stock-ins"],
    queryFn: fetchStockIns,
  });
  const stockOuts = useQuery({
    queryKey: ["warehouse", "stock-outs"],
    queryFn: fetchStockOuts,
  });
  const sessions = useQuery({
    queryKey: ["warehouse", "inventory"],
    queryFn: fetchInventorySessions,
  });

  const [locationPicker, setLocationPicker] = useState(false);
  const [busy, setBusy] = useState(false);

  const loading =
    locations.isLoading || stockIns.isLoading || stockOuts.isLoading;
  const allSessions = sessions.data?.data ?? [];
  const openSessions = allSessions.filter(
    (s) => s.status === "draft" || s.status === "counting",
  );

  const startInventory = async (locationId: number) => {
    setBusy(true);
    try {
      const session = await createInventorySession({
        storage_location_id: locationId,
        scope_type: "location_all",
      });
      setLocationPicker(false);
      void sessions.refetch();
      navigation.navigate("InventorySession", { id: session.id });
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const onInventoryPress = () => {
    if (openSessions.length === 1) {
      navigation.navigate("InventorySession", { id: openSessions[0].id });
    } else {
      setLocationPicker(true);
    }
  };

  return (
    <Screen>
      <ScreenHeader
        title="Склад"
        right={<View className="flex-row items-center gap-2">
          <NotificationsBell />
          <Pressable
            onPress={() => navigation.navigate("Scan")}
            className="items-center justify-center"
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.line,
            }}
            hitSlop={8}
          >
            <QrCode size={20} color={colors.inkMuted} />
          </Pressable>
        </View>}
      />

      {loading ? (
        <View className="mt-3">
          <SkeletonRows count={6} />
        </View>
      ) : (
        <>
          <SectionTitle
            title="Документы"
            action="+ Приход"
            onPress={() => navigation.navigate("StockInNew")}
          />
          <View className="gap-2">
            <ListRow
              title="Расход"
              subtitle="Продажа или списание запчастей"
              onPress={() => navigation.navigate("StockOutNew")}
            />
            <ListRow
              title="Инвентаризация"
              subtitle={
                openSessions.length
                  ? `${openSessions.length} активн. · посчитано ${openSessions[0].lines_counted}/${openSessions[0].lines_total}`
                  : "Начать пересчёт склада"
              }
              onPress={onInventoryPress}
            />
          </View>

          <SectionTitle title="Последние приходы" />
          <FlatList
            data={(stockIns.data?.data ?? []).slice(0, 5)}
            keyExtractor={(item) => String(item.id)}
            scrollEnabled={false}
            ListEmptyComponent={
              <Text className="py-2 text-sm" style={{ color: colors.inkFaint }}>
                Приходов пока нет
              </Text>
            }
            renderItem={({ item }) => (
              <View className="mb-2">
                <ListRow
                  title={productLabel(item.product)}
                  subtitle={`${formatDayMonth(item.created_at)} · ${item.quantity} шт × ${formatMoney(item.sale_price)}`}
                />
              </View>
            )}
          />

          <SectionTitle title="Последние расходы" />
          <FlatList
            data={(stockOuts.data?.data ?? []).slice(0, 5)}
            keyExtractor={(item) => String(item.id)}
            scrollEnabled={false}
            ListEmptyComponent={
              <Text className="py-2 text-sm" style={{ color: colors.inkFaint }}>
                Расходов пока нет
              </Text>
            }
            renderItem={({ item }) => (
              <View className="mb-2">
                <ListRow
                  title={productLabel(item.product)}
                  subtitle={`${formatDayMonth(item.movement_date || item.created_at)} · ${item.quantity} шт · ${item.sale_price > 0 ? `продажа ${formatMoney(item.sale_price)}` : "списание"}`}
                />
              </View>
            )}
          />

          <SectionTitle title="Места и ячейки" />
          {(locations.data?.data ?? []).map((loc) => (
            <View
              key={loc.id}
              className="mb-2 px-4 py-3"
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
              >
                {loc.name || loc.address || `Локация №${loc.id}`}
              </Text>
              <Text
                className="mt-1 text-xs"
                style={{ color: colors.inkMuted }}
                numberOfLines={3}
              >
                {(loc.cells ?? [])
                  .map((c) => c.name)
                  .slice(0, 20)
                  .join(" · ") || "Ячеек нет"}
              </Text>
            </View>
          ))}
        </>
      )}

      <Modal
        visible={locationPicker}
        transparent
        animationType="fade"
        onRequestClose={() => setLocationPicker(false)}
      >
        <Pressable
          className="flex-1 items-center justify-center bg-black/40 p-6"
          onPress={() => setLocationPicker(false)}
        >
          <Pressable
            className="w-full max-w-sm rounded-2xl p-2"
            style={{ backgroundColor: colors.surface }}
            onPress={(e) => e.stopPropagation()}
          >
            <Text
              className="px-3 pb-1 pt-2 text-base font-semibold"
              style={{ color: colors.ink }}
            >
              Инвентаризация — выберите склад
            </Text>
            {openSessions.length > 1
              ? openSessions.map((s) => (
                  <ListRow
                    key={`open-${s.id}`}
                    title={`Открытая сессия №${s.id}`}
                    subtitle={`${s.storage_location_address || `Склад №${s.storage_location_id}`} · посчитано ${s.lines_counted}/${s.lines_total}`}
                    onPress={() => {
                      setLocationPicker(false);
                      navigation.navigate("InventorySession", { id: s.id });
                    }}
                  />
                ))
              : null}
            <FlatList
              data={storageLocations.data?.data ?? []}
              keyExtractor={(item) => String(item.id)}
              style={{ maxHeight: 300 }}
              renderItem={({ item }) => (
                <ListRow
                  title={item.address || item.name || `Склад №${item.id}`}
                  subtitle={busy ? "Создание…" : "Новая инвентаризация"}
                  onPress={() => void startInventory(item.id)}
                />
              )}
              ListEmptyComponent={
                <Text
                  className="py-4 text-center text-sm"
                  style={{ color: colors.inkMuted }}
                >
                  Склады не найдены
                </Text>
              }
            />
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}
