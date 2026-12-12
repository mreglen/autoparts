import { Image, Pressable, ScrollView, View } from "react-native";
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useQuery } from "@tanstack/react-query";

import { describeError } from "@sg/shared/api/errors";
import { Screen, SkeletonRows } from "@sg/shared/components/ui";
import { API_BASE_URL } from "@sg/shared/config/env";
import { useTheme } from "@sg/shared/theme/useTheme";

import { fetchProduct, type Product } from "../api/products";
import type { RootStackParamList } from "../navigation/types";
import {
  PenLine,
  Printer,
} from "lucide-react-native";
import { AppText as Text } from "@sg/shared/components/ui";

function fmtMoney(v?: number | null): string {
  if (v === null || v === undefined) return "—";
  return `${Math.round(v).toLocaleString("ru-RU")} ₽`;
}

function photoUrls(p: Product): string[] {
  const base = API_BASE_URL.replace(/\/api\/?$/, "");
  return (p.photos ?? [])
    .map((ph) => (typeof ph === "string" ? ph : ph.url))
    .filter(Boolean)
    .map((u) => (u.startsWith("http") ? u : `${base}${u}`));
}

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
        numberOfLines={3}
      >
        {value}
      </Text>
    </View>
  );
}

export function PartDetailScreen() {
  const { colors } = useTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, "PartDetail">>();
  const id = route.params.id;

  const query = useQuery({
    queryKey: ["products", "detail", id],
    queryFn: () => fetchProduct(id),
  });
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
          {query.error ? describeError(query.error) : "Запчасть не найдена"}
        </Text>
      </Screen>
    );
  }

  const urls = photoUrls(p);
  const cells = (p.product_storage_cells ?? [])
    .map((c) =>
      c.storage_cell_name ? `${c.storage_cell_name}: ${c.value || ""}` : c.value,
    )
    .filter(Boolean)
    .join(" · ");

  return (
    <Screen scroll={false} contentContainerStyle={{ padding: 0 }}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        {urls.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {urls.map((u) => (
              <Image
                key={u}
                source={{ uri: u }}
                className="mr-2 h-40 w-40 rounded-2xl"
              />
            ))}
          </ScrollView>
        ) : null}

        <Text
          className="mt-3 text-lg font-bold"
          style={{ color: colors.ink }}
        >
          {p.name}
        </Text>
        <Text className="mt-1 text-sm" style={{ color: colors.inkMuted }}>
          {[p.brand, p.article].filter(Boolean).join(" · ") || "—"}
        </Text>
        <Text className="mt-2 text-xl font-bold" style={{ color: colors.ink }}>
          {fmtMoney(p.price)}
          <Text className="text-sm font-normal" style={{ color: colors.inkMuted }}>
            {"  "}· {p.quantity ?? 0} шт
            {p.reserved_qty ? ` (резерв ${p.reserved_qty})` : ""}
          </Text>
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
          <Row label="Внутренний код" value={p.internal_code} />
          <Row label="Адресное хранение" value={cells || null} />
          <Row
            label="Место хранения"
            value={p.storage_location_name || String(p.storage_location_id || "")}
          />
          <Row
            label="Каналы"
            value={
              [p.is_on_avito ? "Avito" : "", p.is_on_drom ? "Drom" : ""]
                .filter(Boolean)
                .join(" · ") || null
            }
          />
        </View>

        {p.description ? (
          <Text className="mt-4 text-sm" style={{ color: colors.inkSoft }}>
            {p.description}
          </Text>
        ) : null}

        <View className="mt-5 gap-2">
          <Pressable
            onPress={() => navigation.navigate("PartEdit", { id: p.id })}
            className="flex-row items-center justify-center rounded-xl py-3"
            style={{ backgroundColor: colors.brandSoft }}
          >
            <PenLine size={18} color={colors.brand}  />
            <Text
              className="ml-2 text-sm font-semibold"
              style={{ color: colors.brand }}
            >
              Редактировать
            </Text>
          </Pressable>
          <Pressable
            onPress={() =>
              navigation.navigate("PrintLabel", {
                source: "product",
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
        </View>
      </ScrollView>
    </Screen>
  );
}
