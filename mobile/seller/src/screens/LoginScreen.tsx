import { useState } from "react";
import { View } from "react-native";
import { Store } from "lucide-react-native";

import { describeError } from "@sg/shared/api/errors";
import { useSession } from "@sg/shared/auth/session";
import {
  Button,
  IconBubble,
  Screen,
  TextField,
} from "@sg/shared/components/ui";
import { useTheme } from "@sg/shared/theme/useTheme";
import { AppText as Text } from "@sg/shared/components/ui";

const NOTICE_TEXT = {
  rights: "Права сотрудника изменились — войдите заново",
  expired: "Сессия истекла — войдите заново",
} as const;

export function LoginScreen() {
  const { colors } = useTheme();
  const { signIn, notice, lastLogin, clearNotice } = useSession();
  const [login, setLogin] = useState("");
  const [loginEdited, setLoginEdited] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Сохранённый логин подставляем, пока пользователь не начал вводить сам.
  const effectiveLogin = loginEdited ? login : login || lastLogin;

  const submit = async () => {
    if (!effectiveLogin.trim() || !password) {
      setError("Введите email/телефон и пароль");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await signIn(effectiveLogin, password);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll={false} className="justify-center">
      <View className="w-full max-w-sm self-center">
        <View className="mb-6 items-center">
          <IconBubble size={56}>
            <Store size={26} color={colors.brand} />
          </IconBubble>
          <Text
            className="mt-3 text-2xl font-bold"
            style={{ color: colors.ink }}
          >
            Свой Гараж
          </Text>
          <Text className="mt-1 text-sm" style={{ color: colors.inkMuted }}>
            Продавец
          </Text>
        </View>

        <View
          className="gap-3 p-5"
          style={{
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.line,
            borderRadius: 28,
          }}
        >
          {notice ? (
            <View
              className="px-4 py-3"
              style={{
                backgroundColor: colors.warningSoft,
                borderRadius: 14,
              }}
            >
              <Text className="text-sm" style={{ color: colors.warning }}>
                {NOTICE_TEXT[notice]}
              </Text>
            </View>
          ) : null}

          <TextField
            label="Email или телефон"
            value={effectiveLogin}
            onChangeText={(text) => {
              setLoginEdited(true);
              setLogin(text);
              if (notice) clearNotice();
            }}
            placeholder="name@mail.ru"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            editable={!busy}
          />
          <TextField
            label="Пароль"
            value={password}
            onChangeText={setPassword}
            placeholder="••••••"
            secureTextEntry
            editable={!busy}
            onSubmitEditing={submit}
            error={error || undefined}
          />

          <Button title="Войти" onPress={submit} loading={busy} />
        </View>
      </View>
    </Screen>
  );
}
