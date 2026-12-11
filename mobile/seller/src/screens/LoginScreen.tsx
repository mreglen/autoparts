import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";

import { describeError } from "@sg/shared/api/errors";
import { useSession } from "@sg/shared/auth/session";
import { Screen } from "@sg/shared/components/ui";
import { useTheme } from "@sg/shared/theme/useTheme";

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

  const inputStyle = {
    backgroundColor: colors.surfaceSubtle,
    color: colors.ink,
  } as const;

  return (
    <Screen scroll={false} className="justify-center">
      <View className="w-full max-w-sm self-center gap-4">
        <View className="mb-4 items-center">
          <Text className="text-2xl font-bold" style={{ color: colors.ink }}>
            Свой Гараж
          </Text>
          <Text className="mt-1 text-sm" style={{ color: colors.inkMuted }}>
            Продавец
          </Text>
        </View>

        {notice ? (
          <View
            className="rounded-xl px-4 py-3"
            style={{ backgroundColor: colors.warningSoft }}
          >
            <Text className="text-sm" style={{ color: colors.warning }}>
              {NOTICE_TEXT[notice]}
            </Text>
          </View>
        ) : null}

        <TextInput
          value={effectiveLogin}
          onChangeText={(text) => {
            setLoginEdited(true);
            setLogin(text);
            if (notice) clearNotice();
          }}
          placeholder="Email или телефон"
          placeholderTextColor={colors.inkFaint}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          editable={!busy}
          className="rounded-xl px-4 py-3 text-base"
          style={inputStyle}
        />
        <TextInput
          value={password}
          onChangeText={setPassword}
          placeholder="Пароль"
          placeholderTextColor={colors.inkFaint}
          secureTextEntry
          editable={!busy}
          onSubmitEditing={submit}
          className="rounded-xl px-4 py-3 text-base"
          style={inputStyle}
        />

        {error ? (
          <Text className="text-sm" style={{ color: colors.danger }}>
            {error}
          </Text>
        ) : null}

        <Pressable
          onPress={submit}
          disabled={busy}
          className="items-center rounded-xl py-3.5"
          style={{ backgroundColor: colors.brand, opacity: busy ? 0.6 : 1 }}
        >
          <Text className="text-base font-semibold text-white">
            {busy ? "Вход…" : "Войти"}
          </Text>
        </Pressable>
      </View>
    </Screen>
  );
}
