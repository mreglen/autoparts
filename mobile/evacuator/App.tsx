import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ActivityIndicator, View } from 'react-native';

import { api, getToken, setToken, EvakUser } from './src/api/client';
import { AuthContext } from './src/auth/AuthContext';
import { colors } from './src/theme';
import { TAB_ICONS } from './src/icons';
import LoginScreen from './src/screens/LoginScreen';
import HomeScreen from './src/screens/HomeScreen';
import RidesScreen from './src/screens/RidesScreen';
import ExpensesScreen from './src/screens/ExpensesScreen';
import HistoryScreen from './src/screens/HistoryScreen';
import NewRideScreen from './src/screens/NewRideScreen';
import RideDetailScreen from './src/screens/RideDetailScreen';
import ExpenseDetailScreen from './src/screens/ExpenseDetailScreen';
import ClientsScreen from './src/screens/ClientsScreen';
import ClientDetailScreen from './src/screens/ClientDetailScreen';
import NewExpenseScreen from './src/screens/NewExpenseScreen';
import AppUpdatePrompt from './src/update/AppUpdatePrompt';

const Stack = createNativeStackNavigator();
const Tabs = createBottomTabNavigator();

function MainTabs() {
  return (
    <Tabs.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.faint,
        tabBarStyle: { height: 62, paddingBottom: 8, paddingTop: 4 },
        tabBarIcon: ({ color }) => {
          const Icon = TAB_ICONS[route.name] || TAB_ICONS.Home;
          return <Icon size={22} color={color} />;
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      })}
    >
      <Tabs.Screen name="Home" component={HomeScreen} options={{ title: 'Главная' }} />
      <Tabs.Screen name="Rides" component={RidesScreen} options={{ title: 'Маршруты' }} />
      <Tabs.Screen name="Expenses" component={ExpensesScreen} options={{ title: 'Расходы' }} />
      <Tabs.Screen name="History" component={HistoryScreen} options={{ title: 'История' }} />
    </Tabs.Navigator>
  );
}

export default function App() {
  const [user, setUser] = useState<EvakUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const token = await getToken();
      if (!token) {
        setLoading(false);
        return;
      }
      try {
        const me = await api<EvakUser>('/auth/me');
        setUser(me);
      } catch {
        setUser(null);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const signIn = useCallback(async (token: string, nextUser: EvakUser) => {
    await setToken(token);
    setUser(nextUser);
  }, []);

  const signOut = useCallback(async () => {
    await setToken('');
    setUser(null);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const me = await api<EvakUser>('/auth/me');
      setUser(me);
    } catch {
      // ignore
    }
  }, []);

  const authValue = useMemo(
    () => ({ user, loading, signIn, signOut, refreshUser }),
    [user, loading, signIn, signOut, refreshUser],
  );

  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator size="large" color={colors.brand} />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <AuthContext.Provider value={authValue}>
        <NavigationContainer>
          <StatusBar style="dark" />
          {user ? <AppUpdatePrompt /> : null}
          <Stack.Navigator screenOptions={{ headerShown: false }}>
            {user ? (
              <>
                <Stack.Screen name="Main" component={MainTabs} />
                <Stack.Screen name="NewRide" component={NewRideScreen} />
                <Stack.Screen name="RideDetail" component={RideDetailScreen} />
                <Stack.Screen name="ExpenseDetail" component={ExpenseDetailScreen} />
                <Stack.Screen name="Clients" component={ClientsScreen} />
                <Stack.Screen name="ClientDetail" component={ClientDetailScreen} />
                <Stack.Screen name="NewExpense" component={NewExpenseScreen} />
              </>
            ) : (
              <Stack.Screen name="Login" component={LoginScreen} />
            )}
          </Stack.Navigator>
        </NavigationContainer>
      </AuthContext.Provider>
    </SafeAreaProvider>
  );
}
