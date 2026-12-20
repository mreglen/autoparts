import type { ComponentType, ReactNode } from "react";
import { ActivityIndicator, View } from "react-native";
import { Lock } from "lucide-react-native";

import { canAccessSection } from "../auth/access";
import { usePermissionCodes } from "../auth/permissions";
import { useSession } from "../auth/session";
import { EmptyState, Screen, ScreenHeader } from "./ui";
import { useTheme } from "../theme/useTheme";

interface SectionAccessGateProps {
  section: string;
  title: string;
  children: ReactNode;
}

/** Клиентский барьер раздела. Основная проверка всегда на backend, но здесь
 * закрываем прямой переход по navigation/deep link и не показываем чужой UI. */
export function SectionAccessGate({
  section,
  title,
  children,
}: SectionAccessGateProps) {
  const { colors } = useTheme();
  const { status, user } = useSession();
  const codes = usePermissionCodes();

  // Профиль ещё грузится (холодный старт/переход по пушу) — показываем спиннер,
  // иначе секунду висит ложное «Нет доступа» до прихода user.
  if (status === "signedIn" && !user) {
    return (
      <Screen scroll={false}>
        <ScreenHeader title={title} />
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={colors.brand} />
        </View>
      </Screen>
    );
  }

  if (!canAccessSection(user, codes, section)) {
    return (
      <Screen scroll={false}>
        <ScreenHeader title={title} />
        <EmptyState
          icon={<Lock size={30} color={colors.inkFaint} />}
          title="Нет доступа"
          subtitle={`У вашего аккаунта нет права на раздел «${title}». Обратитесь к руководителю.`}
        />
      </Screen>
    );
  }
  return <>{children}</>;
}

export function withSectionAccess<P extends object>(
  Component: ComponentType<P>,
  section: string,
  title: string,
): ComponentType<P> {
  const Guarded = (props: P) => (
    <SectionAccessGate section={section} title={title}>
      <Component {...props} />
    </SectionAccessGate>
  );
  Guarded.displayName = `withSectionAccess(${Component.displayName ?? Component.name ?? "Screen"})`;
  return Guarded;
}
