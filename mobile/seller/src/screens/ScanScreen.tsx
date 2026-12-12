import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import { describeError } from "@sg/shared/api/errors";
import { Screen, useToast } from "@sg/shared/components/ui";
import { useTheme } from "@sg/shared/theme/useTheme";

import { resolveLabel } from "../api/warehouse";
import type { RootStackParamList } from "../navigation/types";
import { AppText as Text } from "@sg/shared/components/ui";

/** Скан QR этикетки → резолв внутреннего кода → карточка товара или печать. */
export function ScanScreen() {
  const { colors } = useTheme();
  const { show } = useToast();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [permission, requestPermission] = useCameraPermissions();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) {
      void requestPermission();
    }
  }, [permission, requestPermission]);

  const handleCode = async (raw: string) => {
    if (busy) return;
    setBusy(true);
    try {
      // QR может содержать URL /qr/label/<code> — берём последний сегмент.
      const code =
        raw
          .split("?")[0]
          .split("/")
          .filter(Boolean)
          .pop() || raw;
      const res = await resolveLabel(code);
      if (res.product_id) {
        navigation.replace("PartDetail", { id: res.product_id });
        return;
      }
      if (res.pending_product_id) {
        navigation.replace("PendingPartDetail", { id: res.pending_product_id });
        return;
      }
      show(`Код ${code}: объект не найден`, "info");
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setTimeout(() => setBusy(false), 800);
    }
  };

  if (!permission?.granted) {
    return (
      <Screen scroll={false} className="justify-center">
        <View className="items-center gap-4 px-8">
          <Text className="text-center text-sm" style={{ color: colors.inkMuted }}>
            Для сканирования QR-этикеток нужен доступ к камере
          </Text>
          <Pressable
            onPress={() => void requestPermission()}
            className="rounded-xl px-6 py-3"
            style={{ backgroundColor: colors.brand }}
          >
            <Text className="text-base font-semibold text-white">
              Разрешить камеру
            </Text>
          </Pressable>
        </View>
      </Screen>
    );
  }

  return (
    <Screen scroll={false} contentContainerStyle={{ padding: 0 }}>
      <View className="flex-1">
        <CameraView
          style={{ flex: 1 }}
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={
            busy ? undefined : (e) => void handleCode(e.data)
          }
        />
        <View className="items-center px-6 py-5">
          <Text className="text-sm" style={{ color: colors.inkMuted }}>
            Наведите камеру на QR этикетки
          </Text>
        </View>
      </View>
    </Screen>
  );
}
