import { useCallback, useState } from "react";

import { Lock, Package } from "lucide-react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import type { RootStackParamList } from "../navigation/types";

import { usePermissionCodes } from "../auth/permissions";
import { canAccessSection } from "../auth/access";
import { useSession } from "../auth/session";
import { EmptyState, Screen, ScreenHeader } from "../components/ui";
import { useTheme } from "../theme/useTheme";

export interface SectionRouteParams {
  title: string;
  icon?: string;
  section: string;
}

export type SectionScreenProps = NativeStackScreenProps<
  RootStackParamList,
  "Section"
>;

/** Плейсхолдер раздела автосервиса: проверка права + каркас экрана.
 *  Реальные списки подключаются на этапах 6–16 через cachedGet. */
export function SectionScreen({ route }: SectionScreenProps) {
  const { colors } = useTheme();
  const { user } = useSession();
  const { title, section } = route.params;
  const [refreshing, setRefreshing] = useState(false);

  const permissionCodes = usePermissionCodes();
  const allowed = canAccessSection(user, permissionCodes, section);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    // Здесь разделы этапов 6+ будут перезапрашивать данные через cachedGet.
    await new Promise((resolve) => setTimeout(resolve, 400));
    setRefreshing(false);
  }, []);

  if (!allowed) {
    return (
      <Screen underHeader scroll={false}>
        <ScreenHeader title={title} />
        <EmptyState
          icon={<Lock size={30} color={colors.inkFaint} />}
          title="Нет доступа"
          subtitle={`У вашего аккаунта нет права на раздел «${title}». Обратитесь к руководителю.`}
        />
      </Screen>
    );
  }

  return (
    <Screen underHeader onRefresh={onRefresh} refreshing={refreshing}>
      <ScreenHeader title={title} />
      <EmptyState
        icon={<Package size={30} color={colors.brand} />}
        title={title}
        subtitle="Раздел в разработке — появится на следующем этапе."
      />
    </Screen>
  );
}
