import { useEffect } from "react";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClientProvider } from "@tanstack/react-query";

import { queryClient } from "@sg/shared/api/queryClient";
import {
  bootstrapOfflineCache,
  registerCachePolicies,
} from "@sg/shared/offline";
import { useAppFonts } from "@sg/shared/theme/fonts";
import { SessionProvider } from "@sg/shared/auth/session";
import { AppUpdatePrompt } from "@sg/shared/components/AppUpdatePrompt";
import { OfflineBanner } from "@sg/shared/components/OfflineBanner";
import { ToastProvider } from "@sg/shared/components/ui";

import { APP_CACHE_POLICIES } from "./src/offline/appPolicies";
import { RootNavigator } from "./src/navigation/RootNavigator";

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
        <QueryClientProvider client={queryClient}>
          <SessionProvider>
            <ToastProvider>
              <RootNavigator />
              <AppUpdatePrompt />
              <OfflineBanner />
              <StatusBar style="dark" />
            </ToastProvider>
          </SessionProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
