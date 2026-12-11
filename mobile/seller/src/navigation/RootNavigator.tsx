import { useEffect } from "react";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { Ionicons } from "@expo/vector-icons";
import { ActivityIndicator, AppState, View } from "react-native";

import { canUseApp } from "@sg/shared/auth/appKind";
import { useSession } from "@sg/shared/auth/session";
import { WrongAppScreen } from "@sg/shared/screens/WrongAppScreen";
import { ChangePasswordScreen } from "@sg/shared/screens/ChangePasswordScreen";
import {
  connect as connectChatSocket,
  disconnect as disconnectChatSocket,
  reconnectIfNeeded as reconnectChatSocket,
} from "@sg/shared/realtime/chatSocket";
import { useTheme } from "@sg/shared/theme/useTheme";

import { LoginScreen } from "../screens/LoginScreen";
import { OrdersScreen } from "../screens/OrdersScreen";
import { OrderDetailScreen } from "../screens/OrderDetailScreen";
import { PartsScreen } from "../screens/PartsScreen";
import { PartDetailScreen } from "../screens/PartDetailScreen";
import { PartEditScreen } from "../screens/PartEditScreen";
import { PartCreateScreen } from "../screens/PartCreateScreen";
import { PendingPartsScreen } from "../screens/PendingPartsScreen";
import { PendingPartDetailScreen } from "../screens/PendingPartDetailScreen";
import { WarehouseScreen } from "../screens/WarehouseScreen";
import { StockInNewScreen } from "../screens/StockInNewScreen";
import { StockOutNewScreen } from "../screens/StockOutNewScreen";
import { InventorySessionScreen } from "../screens/InventorySessionScreen";
import { ScanScreen } from "../screens/ScanScreen";
import { ChatsScreen } from "../screens/ChatsScreen";
import { ChatThreadScreen } from "../screens/ChatThreadScreen";
import { NotificationsScreen } from "../screens/NotificationsScreen";
import { MoreScreen } from "../screens/MoreScreen";
import { PrinterSettingsScreen } from "../screens/PrinterSettingsScreen";
import { PrintLabelScreen } from "../screens/PrintLabelScreen";
import type { RootStackParamList } from "./types";

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator();

function Tabs() {
  const { colors } = useTheme();
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.inkMuted,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.line,
        },
      }}
    >
      <Tab.Screen
        name="Orders"
        component={OrdersScreen}
        options={{
          title: "Заказы",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="receipt-outline" color={color} size={size} />
          ),
        }}
      />
      <Tab.Screen
        name="Parts"
        component={PartsScreen}
        options={{
          title: "Запчасти",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="cube-outline" color={color} size={size} />
          ),
        }}
      />
      <Tab.Screen
        name="Warehouse"
        component={WarehouseScreen}
        options={{
          title: "Склад",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="archive-outline" color={color} size={size} />
          ),
        }}
      />
      <Tab.Screen
        name="Chats"
        component={ChatsScreen}
        options={{
          title: "Сообщения",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="chatbubbles-outline" color={color} size={size} />
          ),
        }}
      />
      <Tab.Screen
        name="More"
        component={MoreScreen}
        options={{
          title: "Ещё",
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="ellipsis-horizontal-outline"
              color={color}
              size={size}
            />
          ),
        }}
      />
    </Tab.Navigator>
  );
}

function AppShell() {
  const { user: sessionUser } = useSession();
  const { colors } = useTheme();

  useEffect(() => {
    if (!sessionUser?.id) return undefined;
    void connectChatSocket(sessionUser.id);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") reconnectChatSocket();
    });
    return () => {
      sub.remove();
      disconnectChatSocket();
    };
  }, [sessionUser?.id]);

  if (!sessionUser) {
    return (
      <View
        className="flex-1 items-center justify-center"
        style={{ backgroundColor: colors.surface }}
      >
        <ActivityIndicator color={colors.brand} />
      </View>
    );
  }
  return <Tabs />;
}

export function RootNavigator() {
  const { status, user } = useSession();
  const { colors } = useTheme();

  if (status === "loading") {
    return (
      <View
        className="flex-1 items-center justify-center"
        style={{ backgroundColor: colors.surface }}
      >
        <ActivityIndicator color={colors.brand} />
      </View>
    );
  }

  return (
    <NavigationContainer>
      <Stack.Navigator
        screenOptions={{
          headerShown: true,
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.ink,
          headerShadowVisible: false,
          headerBackTitle: "Назад",
        }}
      >
        {status === "signedIn" ? (
          user?.mustChangePassword ? (
            <Stack.Screen
              name="ChangePassword"
              component={ChangePasswordScreen}
              options={{ headerShown: false }}
            />
          ) : user && !canUseApp(user, "seller") ? (
            <Stack.Screen name="WrongApp" options={{ headerShown: false }}>
              {() => <WrongAppScreen appKind="seller" />}
            </Stack.Screen>
          ) : (
            <>
              <Stack.Screen
                name="Main"
                component={AppShell}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="Notifications"
                component={NotificationsScreen}
                options={{ title: "Уведомления" }}
              />
              <Stack.Screen
                name="OrderDetail"
                component={OrderDetailScreen}
                options={{ title: "Заказ" }}
              />
              <Stack.Screen
                name="PartDetail"
                component={PartDetailScreen}
                options={{ title: "Запчасть" }}
              />
              <Stack.Screen
                name="PartEdit"
                component={PartEditScreen}
                options={{ title: "Редактирование" }}
              />
              <Stack.Screen
                name="PartCreate"
                component={PartCreateScreen}
                options={{ title: "Новая запчасть" }}
              />
              <Stack.Screen
                name="PendingParts"
                component={PendingPartsScreen}
                options={{ title: "На модерации" }}
              />
              <Stack.Screen
                name="PendingPartDetail"
                component={PendingPartDetailScreen}
                options={{ title: "Черновик" }}
              />
              <Stack.Screen
                name="StockInNew"
                component={StockInNewScreen}
                options={{ title: "Приход" }}
              />
              <Stack.Screen
                name="StockOutNew"
                component={StockOutNewScreen}
                options={{ title: "Расход" }}
              />
              <Stack.Screen
                name="InventorySession"
                component={InventorySessionScreen}
                options={{ title: "Инвентаризация" }}
              />
              <Stack.Screen
                name="Scan"
                component={ScanScreen}
                options={{ title: "Скан QR" }}
              />
              <Stack.Screen
                name="ChatThread"
                component={ChatThreadScreen}
                options={({ route }) => ({ title: route.params.title || "Чат" })}
              />
              <Stack.Screen
                name="PrinterSettings"
                component={PrinterSettingsScreen}
                options={{ title: "Принтер" }}
              />
              <Stack.Screen
                name="PrintLabel"
                component={PrintLabelScreen}
                options={{ title: "Этикетка" }}
              />
              <Stack.Screen
                name="ChangePassword"
                component={ChangePasswordScreen}
                options={{ title: "Смена пароля" }}
              />
            </>
          )
        ) : (
          <Stack.Screen
            name="Login"
            component={LoginScreen}
            options={{ headerShown: false }}
          />
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
