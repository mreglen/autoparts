import { useEffect } from "react";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClientProvider } from "@tanstack/react-query";

import { queryClient } from "./src/api/queryClient";
import { bootstrapOfflineCache, registerCachePolicies } from "./src/offline";
import { APP_CACHE_POLICIES } from "./src/offline/appPolicies";
import { useAppFonts } from "./src/theme/fonts";
import { ThemeProvider, useTheme } from "./src/theme/useTheme";
import { SessionProvider } from "./src/auth/session";
import { RoleProvider } from "./src/auth/roles";
import { AppUpdatePrompt } from "./src/components/AppUpdatePrompt";
import { OtaUpdatePrompt } from "./src/components/OtaUpdatePrompt";
import { OfflineBanner } from "./src/components/OfflineBanner";
import { ToastProvider } from "./src/components/ui";
import { RootNavigator } from "./src/navigation/RootNavigator";

function ThemedStatusBar() {
  const { isDark } = useTheme();
  return <StatusBar style={isDark ? "light" : "dark"} />;
}

export default function App() {
  const fontsReady = useAppFonts();

  useEffect(() => {
    registerCachePolicies(APP_CACHE_POLICIES);
    void bootstrapOfflineCache();
  }, []);

  if (!fontsReady) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <QueryClientProvider client={queryClient}>
            <SessionProvider>
              <RoleProvider>
                <ToastProvider>
                  <RootNavigator />
                  <AppUpdatePrompt />
                  <OtaUpdatePrompt />
                  <OfflineBanner />
                  <ThemedStatusBar />
                </ToastProvider>
              </RoleProvider>
            </SessionProvider>
          </QueryClientProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
