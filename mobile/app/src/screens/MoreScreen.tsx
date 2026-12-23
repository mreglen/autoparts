import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import {
  BarChart3,
  Boxes,
  IdCard,
  LogOut,
  MessageSquare,
  Moon,
  Sun,
  SunMoon,
  PackageCheck,
  Search,
  Settings,
  Tag,
  User,
  Users,
  Wallet,
  Wrench,
} from "lucide-react-native";

import { canAccessSection, hasPermission, PERM } from "../auth/access";
import { usePermissionCodes } from "../auth/permissions";
import { describeError } from "../api/errors";
import { useAppRole } from "../auth/roles";
import { useSession } from "../auth/session";
import {
  Button,
  ConfirmDialog,
  IconBubble,
  ListRow,
  Screen,
  ScreenHeader,
  SectionHeader,
  useToast,
} from "../components/ui";
import { NotificationsBell } from "../components/NotificationsBell";
import { runAfterModalClose } from "../navigation/afterModalClose";
import type { RootStackParamList } from "../navigation/types";
import { useTheme, type ThemeMode } from "../theme/useTheme";
import { AppText as Text } from "@sg/shared/components/ui";

type SectionGroup = "operations" | "management" | "system";

interface SectionLink {
  title: string;
  subtitle: string;
  icon: (color: string) => ReactNode;
  section: string;
  route: keyof RootStackParamList;
  directorOnly?: boolean;
  group: SectionGroup;
}

const GROUP_META: Record<SectionGroup, string> = {
  operations: "Операции",
  management: "Управление",
  system: "Система",
};

const SECTIONS: SectionLink[] = [
  {
    title: "Склад",
    subtitle: "Остатки, поступления, расходы, возвраты",
    icon: (c) => <Boxes size={20} color={c} />,
    section: "warehouse",
    route: "Warehouse",
    group: "operations",
  },
  {
    title: "Финансы",
    subtitle: "Поступления, расходы, долги",
    icon: (c) => <Wallet size={20} color={c} />,
    section: "finance",
    route: "Finance",
    group: "management",
  },
  {
    title: "Отчёты",
    subtitle: "Выручка, экономика заказов, экспорт",
    icon: (c) => <BarChart3 size={20} color={c} />,
    section: "reports",
    route: "Reports",
    group: "management",
  },
  {
    title: "Клиенты",
    subtitle: "Авто, история, реквизиты и долги",
    icon: (c) => <Users size={20} color={c} />,
    section: "clients",
    route: "Clients",
    group: "operations",
  },
  {
    title: "Сотрудники",
    subtitle: "Доступы, механики, администраторы",
    icon: (c) => <IdCard size={20} color={c} />,
    section: "service-employees",
    route: "Employees",
    directorOnly: true,
    group: "management",
  },
  {
    title: "Подрядчики",
    subtitle: "Поставщики и внешние исполнители",
    icon: (c) => <Wrench size={20} color={c} />,
    section: "service-contractors",
    route: "Contractors",
    group: "operations",
  },
  {
    title: "Статьи расходов",
    subtitle: "Категории для финансовых операций",
    icon: (c) => <Tag size={20} color={c} />,
    section: "expense-articles",
    route: "ExpenseArticles",
    group: "management",
  },
  {
    title: "Выдача заказов",
    subtitle: "Проверка кода получения покупателя",
    icon: (c) => <PackageCheck size={20} color={c} />,
    section: "orders",
    route: "PickupVerify",
    group: "operations",
  },
  {
    title: "Настройки",
    subtitle: "Зоны, работы, исполнители, статьи расходов",
    icon: (c) => <Settings size={20} color={c} />,
    section: "settings",
    route: "Settings",
    group: "system",
  },
];

function displayName(user: {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
}): string {
  const full = [user.lastName, user.firstName].filter(Boolean).join(" ").trim();
  return full || user.email || "—";
}

function initials(user: {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
}): string {
  if (user.firstName || user.lastName) {
    return `${user.firstName?.[0] ?? ""}${user.lastName?.[0] ?? ""}`.toUpperCase();
  }
  const name = user.email?.split("@")[0] ?? "";
  const parts = name.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase() || "—";
}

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

export function MoreScreen() {
  const { colors, isDark, mode, setMode } = useTheme();
  const { user, signOut } = useSession();
  const { canUseClient, setActiveRole } = useAppRole();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { show } = useToast();
  const [confirmOut, setConfirmOut] = useState(false);
  const [busy, setBusy] = useState(false);

  const codes = usePermissionCodes();
  const visibleSections = SECTIONS.filter(
    (s) =>
      canAccessSection(user, codes, s.section) &&
      (!s.directorOnly ||
        user?.isDirector ||
        user?.isAdmin),
  );
  const groupedSections = (["operations", "management", "system"] as const)
    .map((group) => ({
      group,
      items: visibleSections.filter((s) => s.group === group),
    }))
    .filter(({ items }) => items.length > 0);
  const canSearch = ["clients", "orders", "inspections", "warehouse"].some(
    (section) => canAccessSection(user, codes, section),
  );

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
      <ScreenHeader
        title="Меню автосервиса"
        subtitle="Все рабочие разделы и справочники"
        right={
          <View className="ml-3 mt-1">
            <NotificationsBell />
          </View>
        }
      />

      {/* Профиль организации/сотрудника */}
      <View
        className="mt-4 flex-row items-center px-4 py-4"
        style={{
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 22,
        }}
      >
        <View
          className="h-12 w-12 items-center justify-center rounded-full"
          style={{ backgroundColor: colors.brandSoft }}
        >
          <Text
            style={{
              color: colors.brand,
              fontSize: 15,
              lineHeight: 19,
              fontWeight: "800",
            }}
          >
            {initials(user ?? {})}
          </Text>
        </View>
        <View className="ml-3 min-w-0 flex-1">
          <Text
            style={{
              color: colors.ink,
              fontSize: 15,
              lineHeight: 20,
              fontWeight: "800",
            }}
            numberOfLines={1}
          >
            {displayName(user ?? {})}
          </Text>
          <Text
            className="mt-0.5"
            style={{ color: colors.inkMuted, fontSize: 11.5, lineHeight: 15 }}
          >
            {user?.organizationName || "Аккаунт автосервиса"}
          </Text>
        </View>
      </View>

      <View className="mt-4 gap-2">
        {canSearch ? (
          <ListRow
            title="Поиск"
            subtitle="Клиенты, авто, заказы, детали"
            icon={
              <IconBubble size={40}>
                <Search size={20} color={colors.brand} />
              </IconBubble>
            }
            onPress={() => navigation.navigate("Search")}
          />
        ) : null}
        {hasPermission(user, codes, PERM.chat) ? (
          <ListRow
            title="Сообщения"
            subtitle="Чаты с клиентами автосервиса"
            icon={
              <IconBubble size={40}>
                <MessageSquare size={20} color={colors.brand} />
              </IconBubble>
            }
            onPress={() => navigation.navigate("Chats")}
          />
        ) : null}
        {groupedSections.map(({ group, items }) => (
          <View key={group} className="gap-2">
            <Text
              className="ml-1 mt-3"
              style={{
                color: colors.inkMuted,
                fontSize: 11.5,
                fontWeight: "700",
                letterSpacing: 0.8,
                textTransform: "uppercase",
              }}
            >
              {GROUP_META[group]}
            </Text>
            {items.map((s) => (
              <ListRow
                key={s.route}
                title={s.title}
                subtitle={s.subtitle}
                icon={<IconBubble size={40}>{s.icon(colors.brand)}</IconBubble>}
                onPress={() => navigation.navigate(s.route as never)}
              />
            ))}
          </View>
        ))}
      </View>

      <SectionHeader title="Аккаунт" />
      <View className="gap-2">
        <ListRow
          title="Тема оформления"
          subtitle={
            mode === "system"
              ? "Следует за темой телефона"
              : isDark
                ? "Сейчас тёмная"
                : "Сейчас светлая"
          }
          icon={
            <IconBubble size={40} tone="neutral">
              {mode === "system" ? (
                <SunMoon size={20} color={colors.inkSoft} />
              ) : isDark ? (
                <Moon size={20} color={colors.inkSoft} />
              ) : (
                <Sun size={20} color={colors.inkSoft} />
              )}
            </IconBubble>
          }
          right={THEME_LABEL[mode]}
          onPress={() => setMode(THEME_NEXT[mode])}
        />
        {canUseClient ? (
          <ListRow
            title="Режим клиента"
            subtitle="Гараж, записи и история ремонтов"
            icon={
              <IconBubble size={40} tone="neutral">
                <User size={20} color={colors.inkSoft} />
              </IconBubble>
            }
            onPress={() => setActiveRole("client")}
          />
        ) : null}
      </View>

      <View className="mt-8">
        <Button
          variant="danger"
          icon={<LogOut size={18} color={colors.danger} />}
          title={busy ? "Выход…" : "Выйти"}
          onPress={() => setConfirmOut(true)}
          disabled={busy}
        />
      </View>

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
