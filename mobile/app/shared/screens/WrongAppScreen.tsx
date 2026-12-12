import { View } from "react-native";

import {
  ORG_KIND_APP_NAME,
  ORG_KIND_LABEL,
  registeredKind,
  type OrgKind,
} from "../auth/appKind";
import { useSession } from "../auth/session";
import { Button, Screen } from "../components/ui";
import { useTheme } from "../theme/useTheme";
import { AppText as Text } from "../components/ui/index";

/** Блокирующий экран: аккаунт зарегистрирован под другой вид приложения. */
export function WrongAppScreen({ appKind }: { appKind: OrgKind }) {
  const { colors } = useTheme();
  const { user, signOut } = useSession();
  const actual = registeredKind(user);

  const message = actual
    ? `Вы зарегистрированы как ${ORG_KIND_LABEL[actual]} — вам подходит приложение «${ORG_KIND_APP_NAME[actual]}»`
    : "У вашего аккаунта нет организации для этого приложения — зарегистрируйтесь на svoygarage.ru";

  return (
    <Screen scroll={false} className="justify-center">
      <View className="w-full max-w-sm self-center gap-4">
        <View className="mb-2 items-center">
          <Text className="text-2xl font-bold" style={{ color: colors.ink }}>
            Свой Гараж
          </Text>
          <Text className="mt-1 text-sm" style={{ color: colors.inkMuted }}>
            {appKind === "seller" ? "Продавец" : "Автосервис"}
          </Text>
        </View>

        <View
          className="px-4 py-3"
          style={{
            backgroundColor: colors.warningSoft,
            borderRadius: 14,
          }}
        >
          <Text className="text-sm" style={{ color: colors.warning }}>
            {message}
          </Text>
        </View>

        <Button title="Выйти" onPress={() => void signOut()} />
      </View>
    </Screen>
  );
}
