import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import Constants from "expo-constants";

import { useSession } from "@sg/shared/auth/session";
import {
  ConfirmDialog,
  ListRow,
  Screen,
  useToast,
} from "@sg/shared/components/ui";
import { useTheme } from "@sg/shared/theme/useTheme";

import { NotificationsBell } from "../components/NotificationsBell";
import type { RootStackParamList } from "../navigation/types";

export function MoreScreen() {
  const { colors } = useTheme();
  const { user, signOut } = useSession();
  const { show } = useToast();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [confirmOut, setConfirmOut] = useState(false);
  const [busy, setBusy] = useState(false);

  const doSignOut = async () => {
    setBusy(true);
    try {
      await signOut();
    } catch {
      show("Не удалось выйти", "error");
    } finally {
      setBusy(false);
      setConfirmOut(false);
    }
  };

  const version =
    Constants.expoConfig?.version ??
    Constants.nativeAppVersion ??
    "";

  return (
    <Screen>
      <View className="flex-row items-center justify-between pt-1">
        <Text className="text-xl font-bold" style={{ color: colors.ink }}>
          Ещё
        </Text>
        <NotificationsBell />
      </View>

      <View
        className="mt-4 flex-row items-center rounded-2xl px-4 py-3.5"
        style={{ backgroundColor: colors.surfaceSubtle }}
      >
        <View
          className="h-12 w-12 items-center justify-center rounded-full"
          style={{ backgroundColor: colors.brandSoft }}
        >
          <Ionicons name="storefront-outline" size={22} color={colors.brand} />
        </View>
        <View className="ml-3 min-w-0 flex-1">
          <Text
            className="text-base font-semibold"
            style={{ color: colors.ink }}
            numberOfLines={1}
          >
            {user?.organizationName || "Продавец"}
          </Text>
          <Text
            className="text-xs"
            style={{ color: colors.inkMuted }}
            numberOfLines={1}
          >
            {user?.email}
          </Text>
        </View>
      </View>

      <View className="mt-4 gap-1">
        <ListRow
          title="На модерации"
          subtitle="Черновики запчастей"
          onPress={() => navigation.navigate("PendingParts")}
        />
        <ListRow
          title="Новая запчасть"
          subtitle="Фото + отправка на модерацию"
          onPress={() => navigation.navigate("PartCreate")}
        />
        <ListRow
          title="Принтер"
          subtitle="BLE-термопринтер этикеток"
          onPress={() => navigation.navigate("PrinterSettings")}
        />
        <ListRow
          title="Сменить пароль"
          onPress={() => navigation.navigate("ChangePassword")}
        />
      </View>

      <Pressable
        onPress={() => setConfirmOut(true)}
        disabled={busy}
        className="mt-6 items-center rounded-xl py-3"
        style={{ backgroundColor: colors.dangerSoft }}
      >
        <Text className="text-sm font-semibold" style={{ color: colors.danger }}>
          Выйти из аккаунта
        </Text>
      </Pressable>

      {version ? (
        <Text
          className="mt-6 text-center text-xs"
          style={{ color: colors.inkFaint }}
        >
          Свой Гараж · Продавец v{version}
        </Text>
      ) : null}

      <ConfirmDialog
        visible={confirmOut}
        title="Выйти из аккаунта?"
        confirmLabel="Выйти"
        destructive
        onConfirm={() => void doSignOut()}
        onCancel={() => setConfirmOut(false)}
      />
    </Screen>
  );
}
