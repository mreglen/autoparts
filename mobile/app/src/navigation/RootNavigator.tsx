import { useCallback, useEffect, useRef } from "react";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
} from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import * as Notifications from "expo-notifications";
import {
  Calendar,
  ClipboardList,
  Home,
  LayoutDashboard,
  MessageCircle,
  MoreHorizontal,
} from "lucide-react-native";
import { ActivityIndicator, AppState, Linking, View } from "react-native";

import { canAccessSection } from "../auth/access";
import { canUseApp } from "@sg/shared/auth/appKind";
import { usePermissionCodes } from "../auth/permissions";
import { useAppRole } from "../auth/roles";
import { onBeforeSignOut, useSession } from "../auth/session";
import { WrongAppScreen } from "@sg/shared/screens/WrongAppScreen";
import { withSectionAccess } from "../components/SectionAccessGate";
import { OrderDetailScreen } from "../screens/OrderDetailScreen";
import { OrderFormScreen } from "../screens/OrderFormScreen";
import { OrdersScreen } from "../screens/OrdersScreen";
import { PlannerScreen } from "../screens/PlannerScreen";
import { BookingsScreen } from "../screens/BookingsScreen";
import { BookingDetailScreen } from "../screens/BookingDetailScreen";
import { BookingFormScreen } from "../screens/BookingFormScreen";
import { ClientHistoryScreen } from "../screens/ClientHistoryScreen";
import { ClientBookingDetailScreen } from "../screens/ClientBookingDetailScreen";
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
import { ClientUsedPartScreen } from "../screens/ClientUsedPartScreen";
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
import { PickupVerifyScreen } from "../screens/PickupVerifyScreen";
import { FinanceScreen } from "../screens/FinanceScreen";
import { ReportsScreen } from "../screens/ReportsScreen";
import { ClientsScreen } from "../screens/ClientsScreen";
import { ClientDetailScreen } from "../screens/ClientDetailScreen";
import { EmployeesScreen } from "../screens/EmployeesScreen";
import { MyPayrollScreen } from "../screens/MyPayrollScreen";
import { EmployeeDetailScreen } from "../screens/EmployeeDetailScreen";
import { ContractorDetailScreen } from "../screens/ContractorDetailScreen";
import { ContractorsScreen } from "../screens/ContractorsScreen";
import { ExpenseArticlesScreen } from "../screens/ExpenseArticlesScreen";
import { ExpenseFormScreen } from "../screens/ExpenseFormScreen";
import { SettingsScreen } from "../screens/SettingsScreen";
import { useTheme } from "../theme/useTheme";
import { SideBar, TabBar } from "@sg/shared/components/ui";
import { SIDEBAR_WIDTH, useIsTablet } from "@sg/shared/utils/useIsTablet";
import {
  connect as connectChatSocket,
  disconnect as disconnectChatSocket,
  reconnectIfNeeded as reconnectChatSocket,
} from "../realtime/chatSocket";
import { navigationRef } from "./navigationRef";
import { applyPendingDeepLink, linking, stashPendingDeepLink } from "./linking";
import { navigateFromPush, type PushNavContext } from "../push/navigation";
import { useWidgetSync } from "../widgets/useWidgetSync";
import { registerPushToken, unregisterPushToken } from "../push/expoPush";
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

const TodayAccessScreen = withSectionAccess(
  TodayScreen,
  "dashboard",
  "Сегодня",
);
const SearchAccessScreen = withSectionAccess(SearchScreen, "search", "Поиск");
const BookingsAccessScreen = withSectionAccess(
  BookingsTabScreen,
  "inspections",
  "Записи",
);
const OrdersAccessScreen = withSectionAccess(
  OrdersTabScreen,
  "orders",
  "Заказы",
);
const PlannerAccessScreen = withSectionAccess(
  PlannerTabScreen,
  "planner",
  "Планировщик",
);
const ChatsAccessScreen = withSectionAccess(ChatsScreen, "chat", "Чаты");
const WarehouseAccessScreen = withSectionAccess(
  WarehouseScreen,
  "warehouse",
  "Склад",
);
const FinanceAccessScreen = withSectionAccess(
  FinanceScreen,
  "finance",
  "Финансы",
);
const ReportsAccessScreen = withSectionAccess(
  ReportsScreen,
  "reports",
  "Отчёты",
);
const ClientsAccessScreen = withSectionAccess(
  ClientsScreen,
  "clients",
  "Клиенты",
);
const ClientDetailAccessScreen = withSectionAccess(
  ClientDetailScreen,
  "clients",
  "Клиент",
);
const EmployeesAccessScreen = withSectionAccess(
  EmployeesScreen,
  "service-employees",
  "Сотрудники",
);
const EmployeeDetailAccessScreen = withSectionAccess(
  EmployeeDetailScreen,
  "service-employees",
  "Сотрудник",
);
const MyPayrollAccessScreen = withSectionAccess(
  MyPayrollScreen,
  "payroll",
  "Зарплата",
);
const ContractorsAccessScreen = withSectionAccess(
  ContractorsScreen,
  "service-contractors",
  "Подрядчики",
);
const ContractorDetailAccessScreen = withSectionAccess(
  ContractorDetailScreen,
  "service-contractors",
  "Подрядчик",
);
const ExpenseArticlesAccessScreen = withSectionAccess(
  ExpenseArticlesScreen,
  "expense-articles",
  "Статьи расходов",
);
const ExpenseFormAccessScreen = withSectionAccess(
  ExpenseFormScreen,
  "finance",
  "Расход",
);
const SettingsAccessScreen = withSectionAccess(
  SettingsScreen,
  "settings",
  "Настройки",
);
const BookingDetailAccessScreen = withSectionAccess(
  BookingDetailScreen,
  "inspections",
  "Запись на осмотр",
);
const BookingFormAccessScreen = withSectionAccess(
  BookingFormScreen,
  "inspections",
  "Новая запись",
);
const OrderDetailAccessScreen = withSectionAccess(
  OrderDetailScreen,
  "orders",
  "Заказ-наряд",
);
const OrderFormAccessScreen = withSectionAccess(
  OrderFormScreen,
  "order-form",
  "Заказ-наряд",
);
const ChatThreadAccessScreen = withSectionAccess(
  ChatThreadScreen,
  "chat",
  "Чат",
);
const NewClientChatAccessScreen = withSectionAccess(
  NewClientChatScreen,
  "chat",
  "Написать клиенту",
);
const ClientHistoryAccessScreen = withSectionAccess(
  ClientHistoryScreen,
  "clients",
  "История ремонтов",
);

const TAB_SECTIONS: Record<string, string> = {
  Today: "dashboard",
  Bookings: "inspections",
  Orders: "orders",
  Planner: "planner",
  Chats: "chat",
};

function Tabs() {
  const { user } = useSession();
  const codes = usePermissionCodes();
  const isTablet = useIsTablet();
  const allowed = (name: string) =>
    canAccessSection(user, codes, TAB_SECTIONS[name] ?? "dashboard");
  const initial = (
    ["Today", "Bookings", "Orders", "Planner", "Chats", "More"] as const
  ).find((name) => name === "More" || allowed(name));

  return (
    <Tab.Navigator
      initialRouteName={initial}
      tabBar={(props) =>
        isTablet ? <SideBar {...props} /> : <TabBar {...props} />
      }
      screenOptions={{
        headerShown: false,
        sceneStyle: isTablet ? { marginLeft: SIDEBAR_WIDTH } : undefined,
      }}
    >
      <Tab.Screen
        name="Today"
        component={TodayAccessScreen}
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
        component={BookingsAccessScreen}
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
        component={OrdersAccessScreen}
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
        component={PlannerAccessScreen}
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
        component={ChatsAccessScreen}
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
  const { activeRole, rolesReady, canUseStaff, canUseClient, setActiveRole } =
    useAppRole();
  const { user: sessionUser } = useSession();
  const { colors } = useTheme();

  useEffect(() => {
    if (!sessionUser?.id) return undefined;
    void connectChatSocket(sessionUser.id);
    void registerPushToken();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") reconnectChatSocket();
    });
    return () => {
      sub.remove();
      disconnectChatSocket();
    };
  }, [sessionUser?.id]);

  // Снять push-токен с backend до очистки auth-токена при выходе.
  useEffect(() => onBeforeSignOut(unregisterPushToken), []);

  useWidgetSync(sessionUser?.id);

  // Тап по push: единая точка входа. Ответ сохраняем в pending, пока не
  // загружены роли и не смонтирован навигатор (холодный старт из уведомления);
  // обработанный response потребляем — иначе iOS хранит его и повторные чтения
  // getLastNotificationResponseAsync навигируют по протухшему тапу.
  const pendingPushData = useRef<Record<string, unknown> | null>(null);
  const pendingPushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pushRetryCount = useRef(0);
  const handledPushIds = useRef(new Set<string>());
  const pushCtxRef = useRef<PushNavContext>({
    role: activeRole,
    canUseStaff,
    canUseClient,
    setActiveRole,
  });
  const rolesReadyRef = useRef(rolesReady);
  const applyPendingPushRef = useRef<() => void>(() => {});

  useEffect(() => {
    pushCtxRef.current = {
      role: activeRole,
      canUseStaff,
      canUseClient,
      setActiveRole,
    };
    rolesReadyRef.current = rolesReady;
  });

  const applyPendingPush = useCallback(() => {
    if (pendingPushTimer.current) {
      clearTimeout(pendingPushTimer.current);
      pendingPushTimer.current = null;
    }
    const data = pendingPushData.current;
    if (!data) return;
    if (!navigationRef.isReady()) {
      // Навигатор ещё не поднялся — повторим несколько раз, потом дропаем.
      if (pushRetryCount.current < 10) {
        pushRetryCount.current += 1;
        pendingPushTimer.current = setTimeout(
          () => applyPendingPushRef.current(),
          500,
        );
      } else {
        pendingPushData.current = null;
      }
      return;
    }
    pendingPushData.current = null;
    pushRetryCount.current = 0;
    navigateFromPush(data, pushCtxRef.current);
  }, []);

  useEffect(() => {
    applyPendingPushRef.current = applyPendingPush;
  }, [applyPendingPush]);

  const handlePushResponse = useCallback(
    (response: Notifications.NotificationResponse | null | undefined) => {
      const data = response?.notification?.request?.content?.data as
        | Record<string, unknown>
        | undefined;
      if (!data) return;
      const id = response?.notification?.request?.identifier;
      if (id) {
        if (handledPushIds.current.has(id)) return;
        handledPushIds.current.add(id);
      }
      void Notifications.clearLastNotificationResponseAsync().catch(() => {});
      pendingPushData.current = data;
      if (rolesReadyRef.current) {
        applyPendingPush();
      } else if (!pendingPushTimer.current) {
        // Роли зависли (например, офлайн-старт) — применяем с тем, что есть.
        pendingPushTimer.current = setTimeout(applyPendingPush, 2500);
      }
    },
    [applyPendingPush],
  );

  useEffect(() => {
    const sub =
      Notifications.addNotificationResponseReceivedListener(handlePushResponse);
    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (response) handlePushResponse(response);
    });
    return () => sub.remove();
  }, [handlePushResponse]);

  // Роли догрузились после холодного старта — применяем отложенную навигацию.
  useEffect(() => {
    if (rolesReady) applyPendingPush();
  }, [rolesReady, applyPendingPush]);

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
  const { colors, isDark } = useTheme();

  // Deep link до входа в аккаунт: стек без сессии не может принять URL —
  // запоминаем его и применяем, когда дерево экранов появится после логина.
  useEffect(() => {
    if (status === "signedIn" && !user?.mustChangePassword) {
      applyPendingDeepLink();
      return undefined;
    }
    void Linking.getInitialURL().then((url) => {
      if (url) stashPendingDeepLink(url);
    });
    const sub = Linking.addEventListener("url", ({ url }) =>
      stashPendingDeepLink(url),
    );
    return () => sub.remove();
  }, [status, user?.mustChangePassword]);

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

  // Тема навигации: фон контейнера/переходов + шапки штабеля.
  const baseNavTheme = isDark ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...baseNavTheme,
    colors: {
      ...baseNavTheme.colors,
      primary: colors.brand,
      background: colors.background,
      card: colors.surface,
      text: colors.ink,
      border: colors.line,
    },
  };

  // Ключ по auth-ветке: при смене ветки стек пересоздаётся ЦЕЛИКОМ, а не
  // инкрементальным diff'ом ~40 экранов в одном UINavigationController.
  // Иначе на iOS 26+ react-native-screens ломает хит-тест новой ветки
  // (логин после выхода отрисован, но мёртв для касаний; issues #5079/#4861).
  const stackKey =
    status !== "signedIn"
      ? "auth"
      : user?.mustChangePassword
        ? "change-password"
        : user && !canUseApp(user, "autoservice")
          ? "wrong-app"
          : "app";

  return (
    <NavigationContainer ref={navigationRef} linking={linking} theme={navTheme}>
      <Stack.Navigator
        key={stackKey}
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
                component={WarehouseAccessScreen}
                options={{ title: "Склад" }}
              />
              <Stack.Screen
                name="PickupVerify"
                component={PickupVerifyScreen}
                options={{ title: "Выдача заказа" }}
              />
              <Stack.Screen
                name="Finance"
                component={FinanceAccessScreen}
                options={{ title: "Финансы" }}
              />
              <Stack.Screen
                name="Reports"
                component={ReportsAccessScreen}
                options={{ title: "Отчёты" }}
              />
              <Stack.Screen
                name="Clients"
                component={ClientsAccessScreen}
                options={{ title: "Клиенты" }}
              />
              <Stack.Screen
                name="ClientDetail"
                component={ClientDetailAccessScreen}
                options={{ title: "Клиент" }}
              />
              <Stack.Screen
                name="Employees"
                component={EmployeesAccessScreen}
                options={{ title: "Сотрудники" }}
              />
              <Stack.Screen
                name="EmployeeDetail"
                component={EmployeeDetailAccessScreen}
                options={{ title: "Сотрудник" }}
              />
              <Stack.Screen
                name="MyPayroll"
                component={MyPayrollAccessScreen}
                options={{ title: "Зарплата" }}
              />
              <Stack.Screen
                name="Contractors"
                component={ContractorsAccessScreen}
                options={{ title: "Подрядчики" }}
              />
              <Stack.Screen
                name="ContractorDetail"
                component={ContractorDetailAccessScreen}
                options={{ title: "Подрядчик" }}
              />
              <Stack.Screen
                name="ExpenseArticles"
                component={ExpenseArticlesAccessScreen}
                options={{ title: "Статьи расходов" }}
              />
              <Stack.Screen
                name="ExpenseForm"
                component={ExpenseFormAccessScreen}
                options={({ route }) => ({
                  title: route.params?.expense
                    ? "Редактирование расхода"
                    : "Новый расход",
                })}
              />
              <Stack.Screen
                name="Settings"
                component={SettingsAccessScreen}
                options={{ title: "Настройки" }}
              />
              <Stack.Screen
                name="Section"
                component={SectionScreen}
                options={({ route }) => ({ title: route.params.title })}
              />
              <Stack.Screen
                name="Search"
                component={SearchAccessScreen}
                options={{ title: "Поиск" }}
              />
              <Stack.Screen
                name="BookingDetail"
                component={BookingDetailAccessScreen}
                options={{ title: "Запись на осмотр" }}
              />
              <Stack.Screen
                name="BookingNew"
                component={BookingFormAccessScreen}
                options={{ title: "Новая запись" }}
              />
              <Stack.Screen
                name="OrderDetail"
                component={OrderDetailAccessScreen}
                options={{ title: "Заказ-наряд" }}
              />
              <Stack.Screen
                name="OrderForm"
                component={OrderFormAccessScreen}
                options={({ route }) => ({
                  title: route.params?.orderId
                    ? "Редактирование заказ-наряда"
                    : "Новый заказ-наряд",
                })}
              />
              <Stack.Screen
                name="ClientHistory"
                component={ClientHistoryAccessScreen}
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
                name="ClientBookingDetail"
                component={ClientBookingDetailScreen}
                options={{ title: "Запись на осмотр" }}
              />
              <Stack.Screen
                name="Notifications"
                component={NotificationsScreen}
                options={{ title: "Уведомления" }}
              />
              <Stack.Screen
                name="Chats"
                component={ChatsAccessScreen}
                options={{ title: "Сообщения" }}
              />
              <Stack.Screen
                name="ChatThread"
                component={ChatThreadAccessScreen}
                options={({ route }) => ({
                  title: route.params.title || "Чат",
                })}
              />
              <Stack.Screen
                name="NewClientChat"
                component={NewClientChatAccessScreen}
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
                name="ClientUsedPart"
                component={ClientUsedPartScreen}
                options={{ title: "Запчасть б/у" }}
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
