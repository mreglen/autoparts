import { useEffect } from "react";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import {
  Calendar,
  ClipboardList,
  Home,
  LayoutDashboard,
  MessageCircle,
  MoreHorizontal,
} from "lucide-react-native";
import { ActivityIndicator, AppState, View } from "react-native";

import { canAccessSection } from "../auth/access";
import { canUseApp } from "@sg/shared/auth/appKind";
import { currentPermissionCodes } from "../auth/permissions";
import { useAppRole } from "../auth/roles";
import { useSession } from "../auth/session";
import { WrongAppScreen } from "@sg/shared/screens/WrongAppScreen";
import { OrderDetailScreen } from "../screens/OrderDetailScreen";
import { OrderFormScreen } from "../screens/OrderFormScreen";
import { OrdersScreen } from "../screens/OrdersScreen";
import { PlannerScreen } from "../screens/PlannerScreen";
import { BookingsScreen } from "../screens/BookingsScreen";
import { BookingDetailScreen } from "../screens/BookingDetailScreen";
import { BookingFormScreen } from "../screens/BookingFormScreen";
import { ClientHistoryScreen } from "../screens/ClientHistoryScreen";
import { ClientBookingFormScreen } from "../screens/ClientBookingFormScreen";
import { NotificationsScreen } from "../screens/NotificationsScreen";
import { ChatsScreen } from "../screens/ChatsScreen";
import { ChatThreadScreen } from "../screens/ChatThreadScreen";
import { NewClientChatScreen } from "../screens/NewClientChatScreen";
import { ClientProfileScreen } from "../screens/ClientProfileScreen";
import { ClientOrderScreen } from "../screens/ClientOrderScreen";
import { ClientVehicleScreen } from "../screens/ClientVehicleScreen";
import { ClientVehicleFormScreen } from "../screens/ClientVehicleFormScreen";
import { ClientPartDetailScreen } from "../screens/ClientPartDetailScreen";
import { ClientVinScreen } from "../screens/ClientVinScreen";
import { ClientVinCatalogScreen } from "../screens/ClientVinCatalogScreen";
import { ClientVinCategoryScreen } from "../screens/ClientVinCategoryScreen";
import { ClientVinDetailsScreen } from "../screens/ClientVinDetailsScreen";
import { ClientVinOffersScreen } from "../screens/ClientVinOffersScreen";
import { ClientCheckoutScreen } from "../screens/ClientCheckoutScreen";
import { ClientPaymentScreen } from "../screens/ClientPaymentScreen";
import { ClientPurchasesScreen } from "../screens/ClientPurchasesScreen";
import { ClientOrgsListScreen } from "../screens/ClientOrgsListScreen";
import { ClientOrgDetailScreen } from "../screens/ClientOrgDetailScreen";
import { ChangePasswordScreen } from "../screens/ChangePasswordScreen";
import { LoginScreen } from "../screens/LoginScreen";
import { MoreScreen } from "../screens/MoreScreen";
import { SearchScreen } from "../screens/SearchScreen";
import { SectionScreen } from "../screens/SectionScreen";
import { TodayScreen } from "../screens/TodayScreen";
import { WarehouseScreen } from "../screens/WarehouseScreen";
import { FinanceScreen } from "../screens/FinanceScreen";
import { ReportsScreen } from "../screens/ReportsScreen";
import { ClientsScreen } from "../screens/ClientsScreen";
import { ClientDetailScreen } from "../screens/ClientDetailScreen";
import { EmployeesScreen } from "../screens/EmployeesScreen";
import { ContractorsScreen } from "../screens/ContractorsScreen";
import { ExpenseArticlesScreen } from "../screens/ExpenseArticlesScreen";
import { SettingsScreen } from "../screens/SettingsScreen";
import { useTheme } from "../theme/useTheme";
import { TabBar } from "@sg/shared/components/ui";
import {
  connect as connectChatSocket,
  disconnect as disconnectChatSocket,
  reconnectIfNeeded as reconnectChatSocket,
} from "../realtime/chatSocket";
import { ClientTabs } from "./ClientTabs";
import type { RootStackParamList } from "./types";

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator();
function BookingsTabScreen() {
  return <BookingsScreen />;
}
function OrdersTabScreen() {
  return <OrdersScreen />;
}
function PlannerTabScreen() {
  return <PlannerScreen />;
}
function MoreTabScreen() {
  return <MoreScreen />;
}

const TAB_SECTIONS: Record<string, string> = {
  Today: "dashboard",
  Bookings: "inspections",
  Orders: "orders",
  Planner: "planner",
  Chats: "chat",
};

function Tabs() {
  const { user } = useSession();
  const codes = currentPermissionCodes();
  const allowed = (name: string) =>
    canAccessSection(user, codes, TAB_SECTIONS[name] ?? "dashboard");
  const initial = (
    ["Today", "Bookings", "Orders", "Planner", "Chats", "More"] as const
  ).find((name) => name === "More" || allowed(name));

  return (
    <Tab.Navigator
      initialRouteName={initial}
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false }}
    >
      <Tab.Screen
        name="Today"
        component={TodayScreen}
        options={{
          title: "Сегодня",
          tabBarButton: allowed("Today") ? undefined : () => null,
          tabBarIcon: ({ color, size }) => (
            <Home color={color} size={size} strokeWidth={2} />
          ),
        }}
      />
      <Tab.Screen
        name="Bookings"
        component={BookingsTabScreen}
        options={{
          title: "Записи",
          tabBarButton: allowed("Bookings") ? undefined : () => null,
          tabBarIcon: ({ color, size }) => (
            <Calendar color={color} size={size} strokeWidth={2} />
          ),
        }}
      />
      <Tab.Screen
        name="Orders"
        component={OrdersTabScreen}
        options={{
          title: "Заказы",
          tabBarButton: allowed("Orders") ? undefined : () => null,
          tabBarIcon: ({ color, size }) => (
            <ClipboardList color={color} size={size} strokeWidth={2} />
          ),
        }}
      />
      <Tab.Screen
        name="Planner"
        component={PlannerTabScreen}
        options={{
          title: "План",
          tabBarButton: allowed("Planner") ? undefined : () => null,
          tabBarIcon: ({ color, size }) => (
            <LayoutDashboard color={color} size={size} strokeWidth={2} />
          ),
        }}
      />
      <Tab.Screen
        name="Chats"
        component={ChatsScreen}
        options={{
          title: "Чаты",
          tabBarButton: allowed("Chats") ? undefined : () => null,
          tabBarIcon: ({ color, size }) => (
            <MessageCircle color={color} size={size} strokeWidth={2} />
          ),
        }}
      />
      <Tab.Screen
        name="More"
        component={MoreTabScreen}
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

function AppShell() {
  const { activeRole, rolesReady, canUseStaff } = useAppRole();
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

  if (!rolesReady && !canUseStaff) {
    return (
      <View
        className="flex-1 items-center justify-center"
        style={{ backgroundColor: colors.surface }}
      >
        <ActivityIndicator color={colors.brand} />
      </View>
    );
  }
  return activeRole === "client" ? <ClientTabs /> : <Tabs />;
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
          ) : user && !canUseApp(user, "autoservice") ? (
            <Stack.Screen name="WrongApp" options={{ headerShown: false }}>
              {() => <WrongAppScreen appKind="autoservice" />}
            </Stack.Screen>
          ) : (
            <>
              <Stack.Screen
                name="Main"
                component={AppShell}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="Warehouse"
                component={WarehouseScreen}
                options={{ title: "Склад" }}
              />
              <Stack.Screen
                name="Finance"
                component={FinanceScreen}
                options={{ title: "Финансы" }}
              />
              <Stack.Screen
                name="Reports"
                component={ReportsScreen}
                options={{ title: "Отчёты" }}
              />
              <Stack.Screen
                name="Clients"
                component={ClientsScreen}
                options={{ title: "Клиенты" }}
              />
              <Stack.Screen
                name="ClientDetail"
                component={ClientDetailScreen}
                options={{ title: "Клиент" }}
              />
              <Stack.Screen
                name="Employees"
                component={EmployeesScreen}
                options={{ title: "Сотрудники" }}
              />
              <Stack.Screen
                name="Contractors"
                component={ContractorsScreen}
                options={{ title: "Подрядчики" }}
              />
              <Stack.Screen
                name="ExpenseArticles"
                component={ExpenseArticlesScreen}
                options={{ title: "Статьи расходов" }}
              />
              <Stack.Screen
                name="Settings"
                component={SettingsScreen}
                options={{ title: "Настройки" }}
              />
              <Stack.Screen
                name="Section"
                component={SectionScreen}
                options={({ route }) => ({ title: route.params.title })}
              />
              <Stack.Screen
                name="Search"
                component={SearchScreen}
                options={{ title: "Поиск" }}
              />
              <Stack.Screen
                name="BookingDetail"
                component={BookingDetailScreen}
                options={{ title: "Запись на осмотр" }}
              />
              <Stack.Screen
                name="BookingNew"
                component={BookingFormScreen}
                options={{ title: "Новая запись" }}
              />
              <Stack.Screen
                name="OrderDetail"
                component={OrderDetailScreen}
                options={{ title: "Заказ-наряд" }}
              />
              <Stack.Screen
                name="OrderForm"
                component={OrderFormScreen}
                options={({ route }) => ({
                  title: route.params?.orderId
                    ? "Редактирование заказ-наряда"
                    : "Новый заказ-наряд",
                })}
              />
              <Stack.Screen
                name="ClientHistory"
                component={ClientHistoryScreen}
                options={{ title: "История ремонтов" }}
              />
              <Stack.Screen
                name="ClientOrder"
                component={ClientOrderScreen}
                options={{ title: "Заказ-наряд" }}
              />
              <Stack.Screen
                name="ClientBookingNew"
                component={ClientBookingFormScreen}
                options={{ title: "Запись на осмотр" }}
              />
              <Stack.Screen
                name="Notifications"
                component={NotificationsScreen}
                options={{ title: "Уведомления" }}
              />
              <Stack.Screen
                name="Chats"
                component={ChatsScreen}
                options={{ title: "Сообщения" }}
              />
              <Stack.Screen
                name="ChatThread"
                component={ChatThreadScreen}
                options={({ route }) => ({ title: route.params.title || "Чат" })}
              />
              <Stack.Screen
                name="NewClientChat"
                component={NewClientChatScreen}
                options={{ title: "Написать клиенту" }}
              />
              <Stack.Screen
                name="ClientProfile"
                component={ClientProfileScreen}
                options={{ title: "Профиль" }}
              />
              <Stack.Screen
                name="ClientVehicle"
                component={ClientVehicleScreen}
                options={{ title: "Автомобиль" }}
              />
              <Stack.Screen
                name="ClientVehicleForm"
                component={ClientVehicleFormScreen}
                options={({ route }) => ({
                  title: route.params?.vehicle
                    ? "Редактирование автомобиля"
                    : "Новый автомобиль",
                })}
              />
              <Stack.Screen
                name="ClientPartDetail"
                component={ClientPartDetailScreen}
                options={{ title: "Запчасть" }}
              />
              <Stack.Screen
                name="ClientVin"
                component={ClientVinScreen}
                options={{ title: "Поиск по VIN" }}
              />
              <Stack.Screen
                name="ClientVinCatalog"
                component={ClientVinCatalogScreen}
                options={{ title: "Каталог запчастей" }}
              />
              <Stack.Screen
                name="ClientVinCategory"
                component={ClientVinCategoryScreen}
                options={{ title: "Каталог" }}
              />
              <Stack.Screen
                name="ClientVinDetails"
                component={ClientVinDetailsScreen}
                options={({ route }) => ({ title: route.params.title })}
              />
              <Stack.Screen
                name="ClientVinOffers"
                component={ClientVinOffersScreen}
                options={{ title: "Предложения" }}
              />
              <Stack.Screen
                name="ClientCheckout"
                component={ClientCheckoutScreen}
                options={{ title: "Оформление заказа" }}
              />
              <Stack.Screen
                name="ClientPayment"
                component={ClientPaymentScreen}
                options={{ title: "Оплата заказа" }}
              />
              <Stack.Screen
                name="ClientPurchases"
                component={ClientPurchasesScreen}
                options={{ title: "Мои заказы" }}
              />
              <Stack.Screen
                name="ClientOrgsList"
                component={ClientOrgsListScreen}
                options={{ title: "Автосервисы" }}
              />
              <Stack.Screen
                name="ClientOrgDetail"
                component={ClientOrgDetailScreen}
                options={{ title: "Автосервис" }}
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
