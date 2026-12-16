import { useState } from "react";
import { View } from "react-native";
import { PackageCheck } from "lucide-react-native";

import { apiSend } from "../api/client";
import { describeError } from "../api/errors";
import {
  Button,
  Chip,
  DetailHeader,
  Screen,
  useToast,
} from "../components/ui";
import { useTheme } from "../theme/useTheme";
import { AppText as Text, AppTextInput as TextInput } from "@sg/shared/components/ui";

type OrderKind = "used" | "new";

interface PickupActionResponse {
  status?: string;
  status_code?: string;
  detail?: string;
}

/**
 * Выдача заказа маркетплейса по коду получения.
 * Продавец вводит номер заказа и 6-значный код с экрана покупателя —
 * заказ переводится в «Выдан»/«Получен».
 */
export function PickupVerifyScreen() {
  const { colors } = useTheme();
  const { show } = useToast();
  const [kind, setKind] = useState<OrderKind>("used");
  const [orderNumber, setOrderNumber] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const inputStyle = {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    color: colors.ink,
    minHeight: 52,
  } as const;

  const submit = async () => {
    setError("");
    const orderId = parseInt(orderNumber.trim(), 10);
    if (!Number.isFinite(orderId) || orderId <= 0) {
      setError("Укажите номер заказа");
      return;
    }
    const normalizedCode = code.replace(/\D/g, "");
    if (normalizedCode.length !== 6) {
      setError("Код получения — 6 цифр");
      return;
    }
    setBusy(true);
    try {
      const base =
        kind === "used"
          ? `/sales/used-parts-orders/${orderId}/verify-pickup`
          : `/sales/new-parts-orders/${orderId}/verify-pickup`;
      await apiSend<PickupActionResponse>("POST", base, {
        body: { code: normalizedCode },
      });
      show(`Заказ №${orderId} выдан`, "success");
      setOrderNumber("");
      setCode("");
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen underHeader contentContainerStyle={{ paddingTop: 8 }}>
      <DetailHeader title="Выдача заказа" />

      <View className="mt-2 flex-row items-center gap-3 px-4 py-3"
        style={{
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 17,
        }}
      >
        <PackageCheck size={20} color={colors.brand} />
        <Text className="flex-1 text-sm" style={{ color: colors.inkMuted }}>
          Покупатель показывает код из приложения в разделе «Мои заказы» —
          введите его здесь, чтобы отметить выдачу.
        </Text>
      </View>

      <View className="mt-4 flex-row gap-2">
        <Chip
          title="Б/у запчасти"
          active={kind === "used"}
          onPress={() => setKind("used")}
        />
        <Chip
          title="Новые запчасти"
          active={kind === "new"}
          onPress={() => setKind("new")}
        />
      </View>

      <Text className="mb-1.5 mt-4 text-xs font-medium" style={{ color: colors.inkMuted }}>
        Номер заказа
      </Text>
      <TextInput
        value={orderNumber}
        onChangeText={(t: string) => setOrderNumber(t.replace(/\D/g, ""))}
        placeholder="Например, 125"
        placeholderTextColor={colors.inkFaint}
        keyboardType="number-pad"
        className="px-3.5 text-base"
        style={inputStyle}
      />

      <Text className="mb-1.5 mt-3 text-xs font-medium" style={{ color: colors.inkMuted }}>
        Код получения (6 цифр)
      </Text>
      <TextInput
        value={code}
        onChangeText={(t: string) => setCode(t.replace(/\D/g, "").slice(0, 6))}
        placeholder="______"
        placeholderTextColor={colors.inkFaint}
        keyboardType="number-pad"
        maxLength={6}
        className="px-3.5 text-center text-2xl font-bold"
        style={[inputStyle, { letterSpacing: 6 }]}
        onSubmitEditing={() => void submit()}
      />

      {error ? (
        <Text className="mt-3 text-sm" style={{ color: colors.danger }}>
          {error}
        </Text>
      ) : null}

      <Button
        title="Подтвердить выдачу"
        loading={busy}
        onPress={() => void submit()}
        style={{ marginTop: 16 }}
      />
    </Screen>
  );
}
