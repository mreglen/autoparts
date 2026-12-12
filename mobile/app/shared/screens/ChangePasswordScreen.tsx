import { useState } from "react";
import { View } from "react-native";

import { describeError } from "../api/errors";
import { useSession } from "../auth/session";
import { Button, Screen, useToast } from "../components/ui";
import { useTheme } from "../theme/useTheme";
import { AppText as Text, AppTextInput as TextInput } from "../components/ui/index";

export function ChangePasswordScreen() {
  const { colors } = useTheme();
  const { changePassword } = useSession();
  const { show } = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const inputStyle = {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    color: colors.ink,
    minHeight: 48,
  } as const;

  const submit = async () => {
    setError("");
    if (!current || !next) {
      setError("Заполните оба поля пароля");
      return;
    }
    if (next.length < 6) {
      setError("Новый пароль должен быть не короче 6 символов");
      return;
    }
    if (next !== confirm) {
      setError("Пароли не совпадают");
      return;
    }
    setBusy(true);
    try {
      await changePassword(current, next);
      show("Пароль изменён", "success");
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll={false} className="justify-center">
      <View className="w-full max-w-sm self-center">
        <View className="mb-5 items-center">
          <Text className="text-xl font-bold" style={{ color: colors.ink }}>
            Смена пароля
          </Text>
          <Text
            className="mt-1 text-center text-sm"
            style={{ color: colors.inkMuted }}
          >
            Для продолжения работы задайте новый пароль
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

        <TextInput
          value={current}
          onChangeText={setCurrent}
          placeholder="Текущий пароль"
          placeholderTextColor={colors.inkFaint}
          secureTextEntry
          editable={!busy}
          className="px-3.5 text-sm"
          style={inputStyle}
        />
        <TextInput
          value={next}
          onChangeText={setNext}
          placeholder="Новый пароль (мин. 6 символов)"
          placeholderTextColor={colors.inkFaint}
          secureTextEntry
          editable={!busy}
          className="px-3.5 text-sm"
          style={inputStyle}
        />
        <TextInput
          value={confirm}
          onChangeText={setConfirm}
          placeholder="Повторите новый пароль"
          placeholderTextColor={colors.inkFaint}
          secureTextEntry
          editable={!busy}
          onSubmitEditing={submit}
          className="px-3.5 text-sm"
          style={inputStyle}
        />

        {error ? (
          <Text className="text-sm" style={{ color: colors.danger }}>
            {error}
          </Text>
        ) : null}

        <Button
          title="Сохранить и продолжить"
          onPress={submit}
          loading={busy}
        />
        </View>
      </View>
    </Screen>
  );
}
