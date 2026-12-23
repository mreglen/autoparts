import { useRef, useState, type ComponentRef } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Car, Eye, EyeOff } from "lucide-react-native";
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
import { radius } from "../theme/tokens";
import { useTheme } from "../theme/useTheme";
import { AppText as Text, AppTextInput } from "@sg/shared/components/ui";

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
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { scrollRef, onScroll: trackScroll, reveal } = useKeyboardReveal();
  const passwordRef = useRef<ComponentRef<typeof TextInput> | null>(null);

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
      <FieldNavProvider onReveal={reveal}>
        {/* Градиент и карточка — внутри ОДНОГО ScrollView: нахлёст карточки
            на шапку остаётся в границах родителя, тапы доходят везде
            (ранее карточка с -margin вылезала за пределы ScrollView —
            верхняя её часть была мёртвая для касаний). */}
        <ScrollView
          ref={scrollRef}
          className="flex-1"
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 40 }}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          scrollEventThrottle={16}
          onScroll={trackScroll}
        >
          <LinearGradient
            colors={["#0b4fb3", "#3b93f7"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={{ height: 300 }}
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
                  width: 96,
                  height: 96,
                  borderRadius: 48,
                  backgroundColor: "rgba(255,255,255,0.16)",
                }}
              >
                <Car size={52} color="#ffffff" />
              </View>
              <Text
                className="mt-4"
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
                  fontSize: 28,
                  lineHeight: 33,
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

          <View className="px-6" style={{ marginTop: -56 }}>
            <View
              className="px-6 py-6"
              style={{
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
                  autoComplete="username"
                  textContentType="username"
                  returnKeyType="next"
                  blurOnSubmit={false}
                  onSubmitEditing={() => passwordRef.current?.focus()}
                  editable={!busy}
                />
                <View>
                  <Text
                    className="mb-1.5"
                    style={{
                      color: colors.inkMuted,
                      fontSize: 12,
                      fontWeight: "500",
                    }}
                  >
                    Пароль
                  </Text>
                  <View
                    className="flex-row items-center"
                    style={{
                      backgroundColor: colors.surface,
                      borderWidth: 1,
                      borderColor: colors.line,
                      borderRadius: radius.input,
                      minHeight: 48,
                    }}
                  >
                    <AppTextInput
                      ref={passwordRef}
                      className="flex-1 pl-3.5"
                      value={password}
                      onChangeText={setPassword}
                      placeholder="Введите пароль"
                      placeholderTextColor={colors.inkMuted}
                      secureTextEntry={!showPassword}
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="password"
                      textContentType="password"
                      returnKeyType="go"
                      onSubmitEditing={() => void submit()}
                      editable={!busy}
                      style={{
                        color: colors.ink,
                        fontSize: 14,
                        lineHeight: 18,
                        paddingVertical: 0,
                        textAlignVertical: "center",
                      }}
                    />
                    <Pressable
                      onPress={() => setShowPassword((v) => !v)}
                      disabled={busy}
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel={
                        showPassword ? "Скрыть пароль" : "Показать пароль"
                      }
                      className="px-3.5"
                    >
                      {showPassword ? (
                        <EyeOff size={20} color={colors.inkMuted} />
                      ) : (
                        <Eye size={20} color={colors.inkMuted} />
                      )}
                    </Pressable>
                  </View>
                </View>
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
                  onPress={() => void submit()}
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
          </View>
        </ScrollView>
      </FieldNavProvider>
    </View>
  );
}
