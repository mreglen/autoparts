import { useState } from "react";
import { Platform, ScrollView, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Car } from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { describeError } from "../api/errors";
import { useSession } from "../auth/session";
import {
  Button,
  FieldNavProvider,
  TextField,
  useKeyboardReveal,
  useToast,
} from "../components/ui";
import { useTheme } from "../theme/useTheme";
import { AppText as Text } from "@sg/shared/components/ui";

const NOTICE_TEXT = {
  rights: "Права сотрудника изменились — войдите заново",
  expired: "Сессия истекла — войдите заново",
} as const;

export function LoginScreen() {
  const { colors } = useTheme();
  const { show } = useToast();
  const { signIn, notice, lastLogin, clearNotice } = useSession();
  const [login, setLogin] = useState("");
  const [loginEdited, setLoginEdited] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { scrollRef, onScroll: trackScroll, reveal } = useKeyboardReveal();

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
    <View className="flex-1" style={{ backgroundColor: colors.background }}>
      <LinearGradient
        colors={["#0b4fb3", "#3b93f7"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={{ height: 318 }}
      >
        {/* Световые блики из макета */}
        <View
          style={{
            position: "absolute",
            left: -120,
            top: 130,
            width: 260,
            height: 260,
            borderRadius: 130,
            backgroundColor: "rgba(255,255,255,0.18)",
          }}
        />
        <View
          style={{
            position: "absolute",
            right: -70,
            top: -70,
            width: 210,
            height: 210,
            borderRadius: 105,
            backgroundColor: "rgba(156,200,255,0.35)",
          }}
        />
        <SafeAreaView
          className="flex-1 items-center justify-center"
          edges={["top", "left", "right"]}
        >
          <View
            className="items-center justify-center"
            style={{
              width: 104,
              height: 104,
              borderRadius: 52,
              backgroundColor: "rgba(255,255,255,0.16)",
            }}
          >
            <Car size={56} color="#ffffff" />
          </View>
          <Text
            className="mt-5"
            style={{
              color: "#d8ecff",
              fontSize: 13,
              lineHeight: 18,
              fontWeight: "800",
              letterSpacing: 2,
            }}
          >
            СВОЙ ГАРАЖ
          </Text>
          <Text
            className="mt-1.5 text-center"
            style={{
              color: "#ffffff",
              fontSize: 30,
              lineHeight: 35,
              fontWeight: "800",
            }}
          >
            {"Вся работа сервиса\nв одном потоке"}
          </Text>
          <View
            className="mt-3"
            style={{
              width: 64,
              height: 5,
              borderRadius: 3,
              backgroundColor: colors.accent,
            }}
          />
        </SafeAreaView>
      </LinearGradient>

      {/* Без KeyboardAvoidingView: сжатие вьюпорта под клавиатуру давало
          заметный скачок карточки. Поля и так подняты высоко, а если поле
          окажется перекрыто — досроллим через reveal. */}
      <View className="flex-1">
        <FieldNavProvider onReveal={reveal}>
          <ScrollView
            ref={scrollRef}
            className="flex-1"
            contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 32 }}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets={Platform.OS === "android"}
            scrollEventThrottle={16}
            onScroll={trackScroll}
          >
            <View
              className="px-6 py-6"
              style={{
                marginTop: -64,
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: 28,
              }}
            >
              <Text
                style={{
                  color: colors.ink,
                  fontSize: 21,
                  lineHeight: 28,
                  fontWeight: "800",
                }}
              >
                Вход в аккаунт
              </Text>
              {notice ? (
                <View
                  className="mt-4 px-4 py-3"
                  style={{
                    backgroundColor: colors.warningSoft,
                    borderRadius: 14,
                  }}
                >
                  <Text
                    style={{
                      color: colors.warning,
                      fontSize: 12.5,
                      lineHeight: 17,
                      fontWeight: "500",
                    }}
                  >
                    {NOTICE_TEXT[notice]}
                  </Text>
                </View>
              ) : null}

              <View className="mt-5 gap-4">
                <TextField
                  label="Email или телефон"
                  value={effectiveLogin}
                  onChangeText={(text) => {
                    setLoginEdited(true);
                    setLogin(text);
                    if (notice) clearNotice();
                  }}
                  placeholder="example@mail.ru"
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  editable={!busy}
                />
                <TextField
                  label="Пароль"
                  value={password}
                  onChangeText={setPassword}
                  placeholder="Введите пароль"
                  secureTextEntry
                  editable={!busy}
                  onSubmitEditing={submit}
                  returnKeyType="go"
                />
              </View>

              {error ? (
                <Text
                  className="mt-3"
                  style={{
                    color: colors.danger,
                    fontSize: 12.5,
                    lineHeight: 17,
                    fontWeight: "500",
                  }}
                >
                  {error}
                </Text>
              ) : null}

              <View className="mt-5">
                <Button
                  title={busy ? "Вход…" : "Войти"}
                  onPress={submit}
                  loading={busy}
                  style={{ minHeight: 52 }}
                />
              </View>

              <View className="mt-4 flex-row items-center justify-between">
                <Text
                  onPress={() =>
                    show(
                      "Сброс пароля выполняет администратор автосервиса",
                      "info",
                    )
                  }
                  style={{
                    color: colors.brand,
                    fontSize: 12.5,
                    lineHeight: 17,
                    fontWeight: "700",
                  }}
                >
                  Забыли пароль?
                </Text>
              </View>
            </View>
          </ScrollView>
        </FieldNavProvider>
      </View>
    </View>
  );
}
