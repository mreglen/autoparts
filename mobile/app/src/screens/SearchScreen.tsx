import { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import {
  ChevronRight,
  ClipboardList,
  Package,
  Search,
  User,
  Wrench,
} from "lucide-react-native";

import { fetchOrders, type OrderListItem } from "../api/orders";
import {
  bookingStatusLabel,
  fetchBookings,
  type InspectionBooking,
} from "../api/bookings";
import { fetchClientsPage, type ClientPageRow } from "../api/directory";
import { fetchWarehouseItems, type WarehouseItem } from "../api/warehouse";
import { canAccessSection } from "../auth/access";
import { usePermissionCodes } from "../auth/permissions";
import { useSession } from "../auth/session";
import {
  EmptyState,
  Screen,
  SearchField,
  SkeletonRows,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import {
  formatClientPhone,
  formatMoney,
  normalizeOrderStatus,
  ORDER_STATUS_LABELS,
} from "../utils/format";
import { AppText as Text } from "@sg/shared/components/ui";

interface SearchResults {
  clients: ClientPageRow[];
  orders: OrderListItem[];
  bookings: InspectionBooking[];
  parts: WarehouseItem[];
}

const EMPTY: SearchResults = {
  clients: [],
  orders: [],
  bookings: [],
  parts: [],
};

function bookingMatches(b: InspectionBooking, q: string): boolean {
  const hay = [
    b.name,
    b.phone,
    b.vehicle_make,
    b.vehicle_model,
    b.vehicle?.make,
    b.vehicle?.model,
    b.vehicle?.plate,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return hay.includes(q);
}

export function SearchScreen() {
  const { colors } = useTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [query, setQuery] = useState("");
  const { user } = useSession();
  const permissionCodes = usePermissionCodes();
  const canClients = canAccessSection(user, permissionCodes, "clients");
  const canOrders = canAccessSection(user, permissionCodes, "orders");
  const canBookings = canAccessSection(user, permissionCodes, "inspections");
  const canWarehouse = canAccessSection(user, permissionCodes, "warehouse");
  const [results, setResults] = useState<SearchResults>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);

  const q = query.trim().toLowerCase();

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      if (q.length < 2) {
        setResults(EMPTY);
        setSearched(false);
        setLoading(false);
        return;
      }
      setLoading(true);
      void (async () => {
        const safe = <T,>(p: Promise<T>, fallback: T): Promise<T> =>
          p.catch(() => fallback);
        const [clients, orders, bookings, parts] = await Promise.all([
          canClients
            ? safe(
                fetchClientsPage({ q, limit: 5 }).then((r) => r.data.items),
                [] as ClientPageRow[],
              )
            : Promise.resolve([] as ClientPageRow[]),
          canOrders
            ? safe(
                fetchOrders({ q, limit: 5 }).then((r) => r.data.items),
                [] as OrderListItem[],
              )
            : Promise.resolve([] as OrderListItem[]),
          canBookings
            ? safe(
                fetchBookings().then((r) =>
                  r.data.filter((b) => bookingMatches(b, q)).slice(0, 5),
                ),
                [] as InspectionBooking[],
              )
            : Promise.resolve([] as InspectionBooking[]),
          canWarehouse
            ? safe(
                fetchWarehouseItems({ q, limit: 5, offset: 0 }).then(
                  (r) => r.data.items,
                ),
                [] as WarehouseItem[],
              )
            : Promise.resolve([] as WarehouseItem[]),
        ]);
        if (cancelled) return;
        setResults({ clients, orders, bookings, parts });
        setSearched(true);
        setLoading(false);
      })();
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q, canClients, canOrders, canBookings, canWarehouse]);

  const renderRow = (
    key: string,
    icon: React.ReactNode,
    title: string,
    subtitle: string,
    onPress?: () => void,
  ) => (
    <Pressable
      key={key}
      onPress={onPress}
      disabled={!onPress}
      className="mb-2 flex-row items-center px-3 py-2.5"
      style={{
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: 14,
      }}
    >
      <View
        className="h-9 w-9 items-center justify-center rounded-full"
        style={{ backgroundColor: colors.brandSoft }}
      >
        {icon}
      </View>
      <View className="ml-3 min-w-0 flex-1">
        <Text
          style={{ color: colors.ink, fontSize: 13.5, fontWeight: "700" }}
          numberOfLines={1}
        >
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
      </View>
      {onPress ? <ChevronRight size={16} color={colors.inkFaint} /> : null}
    </Pressable>
  );

  const sectionTitle = (title: string) => (
    <Text
      className="mb-1.5 mt-4"
      style={{ color: colors.inkSoft, fontSize: 12, fontWeight: "800" }}
    >
      {title}
    </Text>
  );

  const hasResults =
    results.clients.length > 0 ||
    results.orders.length > 0 ||
    results.bookings.length > 0 ||
    results.parts.length > 0;

  return (
    <Screen underHeader scroll={false}>
      <View className="mt-1">
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Клиент, авто, заказ-наряд, деталь…"
        />
      </View>

      {q.length < 2 ? (
        <EmptyState
          icon={<Search size={30} color={colors.inkFaint} />}
          title="Поиск по разделам"
          subtitle="Введите минимум 2 символа — поиск по клиентам, заказ-нарядам, записям и складу."
        />
      ) : loading && !searched ? (
        <View className="mt-4">
          <SkeletonRows count={5} />
        </View>
      ) : searched && !hasResults ? (
        <EmptyState
          icon={<Search size={30} color={colors.inkFaint} />}
          title="Ничего не найдено"
          subtitle="Попробуйте изменить запрос"
        />
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ paddingBottom: 24 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {results.orders.length > 0 ? (
            <>
              {sectionTitle("Заказ-наряды")}
              {results.orders.map((o) =>
                renderRow(
                  `order-${o.id}`,
                  <ClipboardList size={16} color={colors.brand} />,
                  `${o.order_number ? `№${o.order_number}` : `#${o.id}`}${o.client?.name ? ` · ${o.client.name}` : ""}`,
                  [
                    [o.vehicle?.make, o.vehicle?.model]
                      .filter(Boolean)
                      .join(" "),
                    ORDER_STATUS_LABELS[normalizeOrderStatus(o.status)] ??
                      o.status,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                  () => navigation.navigate("OrderDetail", { id: o.id }),
                ),
              )}
            </>
          ) : null}

          {results.bookings.length > 0 ? (
            <>
              {sectionTitle("Записи на осмотр")}
              {results.bookings.map((b) =>
                renderRow(
                  `booking-${b.id}`,
                  <Wrench size={16} color={colors.brand} />,
                  b.name,
                  [
                    [b.vehicle_make, b.vehicle_model].filter(Boolean).join(" "),
                    bookingStatusLabel(b.status),
                  ]
                    .filter(Boolean)
                    .join(" · "),
                  () => navigation.navigate("BookingDetail", { id: b.id }),
                ),
              )}
            </>
          ) : null}

          {results.clients.length > 0 ? (
            <>
              {sectionTitle("Клиенты")}
              {results.clients.map((c) =>
                renderRow(
                  `client-${c.id}`,
                  <User size={16} color={colors.brand} />,
                  c.name,
                  formatClientPhone(c.phone),
                  () => navigation.navigate("Clients"),
                ),
              )}
            </>
          ) : null}

          {results.parts.length > 0 ? (
            <>
              {sectionTitle("Склад")}
              {results.parts.map((item) =>
                renderRow(
                  `part-${item.id}`,
                  <Package size={16} color={colors.brand} />,
                  `${item.article} ${item.brand} ${item.name}`.trim(),
                  `Остаток ${item.quantity} · ${formatMoney(item.unit_price)}`,
                  () => navigation.navigate("Warehouse"),
                ),
              )}
            </>
          ) : null}
        </ScrollView>
      )}
    </Screen>
  );
}
