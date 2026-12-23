import { useEffect, useState } from "react";
import {
  Bell,
  Briefcase,
  ChevronRight,
  History,
  LogOut,
  MessageCircle,
  Moon,
  Package,
  Sun,
  SunMoon,
  User,
} from "lucide-react-native";
import { Pressable, View } from "react-native";
import { AppText as Text } from "@sg/shared/components/ui";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import { useAppRole } from "../auth/roles";
import { fetchNotificationFeed } from "../api/notifications";
import { describeError } from "../api/errors";
import { useSession } from "../auth/session";
import {
  ConfirmDialog,
  ListRow,
  Screen,
  ScreenHeader,
  SectionHeader,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { runAfterModalClose } from "../navigation/afterModalClose";
import { useTheme, type ThemeMode } from "../theme/useTheme";

const THEME_LABEL: Record<ThemeMode, string> = {
  system: "Как в системе",
  light: "Светлая",
  dark: "Тёмная",
};

const THEME_NEXT: Record<ThemeMode, ThemeMode> = {
  system: "light",
  light: "dark",
  dark: "system",
};

export function ClientMoreScreen() {
  const { colors, isDark, mode, setMode } = useTheme();
  const { user, signOut } = useSession();
  const { canUseStaff, clientOrgs, setActiveRole } = useAppRole();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { show } = useToast();
  const [confirmOut, setConfirmOut] = useState(false);
  const [busy, setBusy] = useState(false);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void fetchNotificationFeed(1)
      .then((r) => {
        if (!cancelled) setUnread(r.data?.unread_count ?? 0);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const doSignOut = async () => {
    setBusy(true);
    try {
      await signOut();
    } catch (e) {
      show(describeError(e), "error");
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ScreenHeader title="Ещё" />

      <SectionHeader title="Сервис" />
      <View className="gap-2">
      <ListRow
        icon={<History size={18} color={colors.brand} />}
        title="История ремонтов"
        subtitle="Ваши заказ-наряды во всех автосервисах"
        onPress={() => navigation.navigate("ClientHistory")}
      />
      <ListRow
        icon={<Package size={18} color={colors.brand} />}
        title="Мои заказы"
        subtitle="Покупки новых и б/у запчастей"
        onPress={() => navigation.navigate("ClientPurchases")}
      />
      <ListRow
        icon={<MessageCircle size={18} color={colors.brand} />}
        title="Сообщения"
        subtitle="Чаты с автосервисами"
        onPress={() => navigation.navigate("Chats")}
      />
      <ListRow
        icon={<Bell size={18} color={colors.brand} />}
        title="Уведомления"
        subtitle={
          unread > 0
            ? `Непрочитанных: ${unread}`
            : "Статусы записей и заказов"
        }
        right={unread > 0 ? String(unread) : undefined}
        onPress={() => navigation.navigate("Notifications")}
      />
      {canUseStaff ? (
        <ListRow
          icon={<Briefcase size={18} color={colors.brand} />}
          title="Режим сотрудника"
          subtitle="Перейти в рабочий контур автосервиса"
          onPress={() => setActiveRole("staff")}
        />
      ) : null}
      </View>

      <SectionHeader
        title="Автосервисы"
        action={
          <Pressable
            onPress={() => navigation.navigate("ClientOrgsList")}
            hitSlop={8}
            className="flex-row items-center"
          >
            <Text className="text-sm font-medium" style={{ color: colors.brand }}>
              Все
            </Text>
            <ChevronRight size={15} color={colors.brand} />
          </Pressable>
        }
      />
      <View className="gap-2">
      {clientOrgs.length > 0 ? (
        clientOrgs.map((org) => (
          <ListRow
            key={org.organization_id}
            title={org.organization_name ?? org.organization_id}
            onPress={() =>
              navigation.navigate("ClientOrgDetail", {
                orgId: org.organization_id,
              })
            }
          />
        ))
      ) : (
        <ListRow
          title="Каталог автосервисов"
          subtitle="Адреса, телефоны и карта"
          onPress={() => navigation.navigate("ClientOrgsList")}
        />
      )}
      </View>

      <SectionHeader title="Профиль" />
      <ListRow
        icon={<User size={18} color={colors.brand} />}
        title="Профиль"
        subtitle={user?.email ?? "Данные аккаунта"}
        onPress={() => navigation.navigate("ClientProfile")}
      />

      <SectionHeader title="Приложение" />
      <ListRow
        icon={
          mode === "system" ? (
            <SunMoon size={18} color={colors.inkSoft} />
          ) : isDark ? (
            <Moon size={18} color={colors.inkSoft} />
          ) : (
            <Sun size={18} color={colors.inkSoft} />
          )
        }
        title="Тема оформления"
        subtitle={
          mode === "system"
            ? "Следует за темой телефона"
            : isDark
              ? "Сейчас тёмная"
              : "Сейчас светлая"
        }
        right={THEME_LABEL[mode]}
        onPress={() => setMode(THEME_NEXT[mode])}
      />
      <ListRow
        icon={<LogOut size={18} color={colors.danger} />}
        title="Выйти из аккаунта"
        subtitle={busy ? "Завершение сессии…" : "Сессия на этом устройстве"}
        onPress={() => setConfirmOut(true)}
      />

      <ConfirmDialog
        visible={confirmOut}
        title="Выйти из аккаунта?"
        message="Сессия на этом устройстве будет завершена."
        confirmLabel="Выйти"
        destructive
        onConfirm={() => {
          setConfirmOut(false);
          runAfterModalClose(() => void doSignOut());
        }}
        onCancel={() => setConfirmOut(false)}
      />
    </Screen>
  );
}
