import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { useQuery } from "@tanstack/react-query";
import {
  Calendar,
  Car,
  MessageCircle,
  MoreHorizontal,
  Search,
  ShoppingCart,
} from "lucide-react-native";
import { View } from "react-native";

import { fetchShopCart } from "../api/partsShop";
import { ChatsScreen } from "../screens/ChatsScreen";
import { ClientBookingsScreen } from "../screens/ClientBookingsScreen";
import { ClientCartScreen } from "../screens/ClientCartScreen";
import { ClientGarageScreen } from "../screens/ClientGarageScreen";
import { ClientMoreScreen } from "../screens/ClientMoreScreen";
import { ClientSearchScreen } from "../screens/ClientSearchScreen";
import { useTheme } from "../theme/useTheme";
import { AppText as Text, SideBar, TabBar } from "@sg/shared/components/ui";
import { SIDEBAR_WIDTH, useIsTablet } from "@sg/shared/utils/useIsTablet";

const Tab = createBottomTabNavigator();

function useShopCartCount(): number {
  const { data } = useQuery({
    queryKey: ["shop-cart"],
    queryFn: fetchShopCart,
    staleTime: 15_000,
  });
  const baskets = data?.new_parts_baskets ?? [];
  if (baskets.length > 0) {
    return baskets.reduce((sum, b) => sum + (b.item_count ?? b.items?.length ?? 0), 0);
  }
  return data?.new_parts_items?.length ?? 0;
}

function CartIcon({ color, size, count }: { color: string; size: number; count: number }) {
  const { colors } = useTheme();
  return (
    <View>
      <ShoppingCart color={color} size={size} strokeWidth={2} />
      {count > 0 ? (
        <View
          style={{
            position: "absolute",
            top: -5,
            right: -9,
            minWidth: 15,
            height: 15,
            borderRadius: 8,
            backgroundColor: colors.accent,
            alignItems: "center",
            justifyContent: "center",
            paddingHorizontal: 3,
          }}
        >
          <Text style={{ color: "#ffffff", fontSize: 9, lineHeight: 11, fontWeight: "700" }}>
            {count > 99 ? "99+" : count}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export function ClientTabs() {
  const cartCount = useShopCartCount();
  const isTablet = useIsTablet();
  return (
    <Tab.Navigator
      tabBar={(props) => (isTablet ? <SideBar {...props} /> : <TabBar {...props} />)}
      screenOptions={{
        headerShown: false,
        sceneStyle: isTablet ? { marginLeft: SIDEBAR_WIDTH } : undefined,
      }}
    >
      <Tab.Screen
        name="ClientGarage"
        component={ClientGarageScreen}
        options={{
          title: "Гараж",
          tabBarIcon: ({ color, size }) => (
            <Car color={color} size={size} strokeWidth={2} />
          ),
        }}
      />
      <Tab.Screen
        name="ClientBookings"
        component={ClientBookingsScreen}
        options={{
          title: "Записи",
          tabBarIcon: ({ color, size }) => (
            <Calendar color={color} size={size} strokeWidth={2} />
          ),
        }}
      />
      <Tab.Screen
        name="Chats"
        component={ChatsScreen}
        options={{
          title: "Чаты",
          tabBarIcon: ({ color, size }) => (
            <MessageCircle color={color} size={size} strokeWidth={2} />
          ),
        }}
      />
      <Tab.Screen
        name="ClientSearch"
        component={ClientSearchScreen}
        options={{
          title: "Поиск",
          tabBarIcon: ({ color, size }) => (
            <Search color={color} size={size} strokeWidth={2} />
          ),
        }}
      />
      <Tab.Screen
        name="ClientCart"
        component={ClientCartScreen}
        options={{
          title: "Корзина",
          tabBarIcon: ({ color, size }) => (
            <CartIcon color={color} size={size} count={cartCount} />
          ),
        }}
      />
      <Tab.Screen
        name="ClientMore"
        component={ClientMoreScreen}
        options={{
          title: "Ещё",
          tabBarIcon: ({ color, size }) => (
            <MoreHorizontal color={color} size={size} strokeWidth={2} />
          ),
        }}
      />
    </Tab.Navigator>
  );
}
