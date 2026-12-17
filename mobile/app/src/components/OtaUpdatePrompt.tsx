import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Pressable, View } from "react-native";
import { X } from "lucide-react-native";

import { applyOtaReload, checkAndFetchOta, isOtaAvailable } from "../app/otaUpdate";
import { useTheme } from "../theme/useTheme";
import { AppText as Text, Button } from "./ui";

const RECHECK_INTERVAL_MS = 10 * 60 * 1000;

// Временный флаг для визуальной проверки плашки в Expo Go: true — плашка
// показывается всегда (до первого скрытия). Перед коммитом держать false.
const FORCE_PREVIEW = false;

/**
 * Ненавязчивая плашка «Обновление готово — перезапустить».
 *
 * expo-updates и так применит скачанный бандл при следующем холодном старте,
 * плашка лишь позволяет применить его сразу. В dev/Expo Go ничего не делает.
 */
export function OtaUpdatePrompt() {
  const { colors } = useTheme();
  const [ready, setReady] = useState(FORCE_PREVIEW);
  const [dismissed, setDismissed] = useState(false);
  const lastCheckRef = useRef(0);

  const check = useCallback(async () => {
    if (!isOtaAvailable()) return;
    const now = Date.now();
    if (now - lastCheckRef.current < RECHECK_INTERVAL_MS) return;
    lastCheckRef.current = now;
    const result = await checkAndFetchOta();
    if (result === "downloaded") setReady(true);
  }, []);

  useEffect(() => {
    // Первая проверка — после первого кадра, чтобы не тормозить запуск.
    const timer = setTimeout(() => void check(), 1500);
    return () => clearTimeout(timer);
  }, [check]);

  useEffect(() => {
    // Повторная проверка при возврате приложения из фона.
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void check();
    });
    return () => sub.remove();
  }, [check]);

  if (!ready || dismissed) return null;

  return (
    <View
      className="absolute left-4 right-4 bottom-5 flex-row items-center gap-3 px-4 py-3 rounded-2xl"
      style={{
        backgroundColor: colors.ink,
        shadowColor: "#000",
        shadowOpacity: 0.25,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 4 },
        elevation: 8,
      }}
    >
      <View className="flex-1">
        <Text style={{ color: "#fff", fontSize: 13, fontWeight: "700" }}>
          Обновление готово
        </Text>
        <Text style={{ color: "rgba(255,255,255,0.75)", fontSize: 11.5, marginTop: 1 }}>
          Перезапустите, чтобы применить новую версию
        </Text>
      </View>
      <Button
        title="Перезапустить"
        onPress={() => void applyOtaReload()}
        style={{ minHeight: 38, paddingHorizontal: 14 }}
      />
      <Pressable
        onPress={() => setDismissed(true)}
        hitSlop={10}
        accessibilityLabel="Позже"
      >
        <X size={18} color="rgba(255,255,255,0.7)" />
      </Pressable>
    </View>
  );
}
