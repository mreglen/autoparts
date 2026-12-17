import { useState } from "react";
import { View } from "react-native";
import { CircleAlert, PackageCheck } from "lucide-react-native";

import { apiSend } from "../api/client";
import { describeError } from "../api/errors";
import {
  Button,
  Screen,
  useToast,
} from "../components/ui";
import { useTheme } from "../theme/useTheme";
import { AppText as Text, AppTextInput as TextInput } from "@sg/shared/components/ui";


interface PickupFailure {
  title: string;
  hint: string;
}

/** Короткая инструкция «что делать» для каждой ситуации отказа выдачи.
 *  Backend присылает технический detail — здесь переводим его в действие. */
function explainPickupError(e: unknown): PickupFailure {
  const status =
    e instanceof Object && "status" in e
      ? (e as { status?: number }).status
      : undefined;
  const raw = describeError(e);

  if (status === 429) {
    return {
      title: "Попытки закончились",
      hint: "Код заблокирован после 5 неверных вводов. Верните заказ в статус «К выдаче» — сгенерируется новый код, и покупатель увидит его в приложении.",
    };
  }
  if (status === 410) {
    return {
      title: "Код истёк",
      hint: "Код действует 14 дней. Верните заказ в статус «К выдаче» — покупатель получит новый код в разделе «Мои заказы».",
    };
  }
  if (status === 409) {
    if (raw.includes("уже выдан")) {
      return {
        title: "Заказ уже выдан",
        hint: "Этот заказ был выдан ранее — повторная выдача не нужна.",
      };
    }
    return {
      title: "Заказ не готов к выдаче",
      hint: "Сначала переведите заказ в статус «К выдаче» — только тогда у покупателя появляется код получения.",
    };
  }
  if (status === 422 && raw.includes("самовывоз")) {
    return {
      title: "Это не самовывоз",
      hint: "Код нужен только для самовывоза. Этот заказ с доставкой — отметьте выдачу сменой статуса заказа.",
    };
  }
  if (status === 400 || (status === 422 && raw.includes("Неверный код"))) {
    return {
      title: raw.startsWith("Неверный код") ? raw : `Неверный код. ${raw}`,
      hint: "Уточните код у покупателя: он показывает его в приложении в разделе «Мои заказы» рядом с QR-кодом.",
    };
  }
  if (status === 404) {
    return {
      title: "Заказ не найден",
      hint: "Проверьте номер заказа — он указан у покупателя в разделе «Мои заказы» над кодом.",
    };
  }
  if (status === 403) {
    return {
      title: "Нет доступа к заказу",
      hint: "Этот заказ оформлен у другого продавца — выдать его может только его организация.",
    };
  }
  return {
    title: raw,
    hint: "Если ошибка повторяется — верните заказ в статус «К выдаче» и попробуйте с новым кодом.",
  };
}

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
  const [orderNumber, setOrderNumber] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PickupFailure | null>(null);

  const inputStyle = {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    color: colors.ink,
    minHeight: 52,
  } as const;

  const submit = async () => {
    setError(null);
    const orderId = parseInt(orderNumber.trim(), 10);
    if (!Number.isFinite(orderId) || orderId <= 0) {
      setError({
        title: "Укажите номер заказа",
        hint: "Номер указан у покупателя в разделе «Мои заказы» над кодом получения.",
      });
      return;
    }
    const normalizedCode = code.replace(/\D/g, "");
    if (normalizedCode.length !== 6) {
      setError({
        title: "Код получения — 6 цифр",
        hint: "Покупатель показывает код в приложении в разделе «Мои заказы».",
      });
      return;
    }
    setBusy(true);
    try {
      // Тип заказа определяем автоматически: код выдачи индивидуален для заказа,
      // поэтому пробуем б/у-заказ, а при «не найден» — заказ новых запчастей.
      // Попытки ввода кода при этом не расходуются: 404 возникает до проверки кода.
      const tryVerify = (base: string) =>
        apiSend<PickupActionResponse>("POST", base, {
          body: { code: normalizedCode },
        });
      try {
        await tryVerify(`/sales/used-parts-orders/${orderId}/verify-pickup`);
      } catch (e) {
        const notFound =
          e instanceof Object && "status" in e && (e as { status?: number }).status === 404;
        if (!notFound) throw e;
        await tryVerify(`/sales/new-parts-orders/${orderId}/verify-pickup`);
      }
      show(`Заказ №${orderId} выдан`, "success");
      setOrderNumber("");
      setCode("");
    } catch (e) {
      setError(explainPickupError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen underHeader contentContainerStyle={{ paddingTop: 8 }}>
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
        <View
          className="mt-3 flex-row gap-2.5 px-3.5 py-3"
          style={{
            backgroundColor: "#fef2f2",
            borderWidth: 1,
            borderColor: "#fecaca",
            borderRadius: 14,
          }}
        >
          <CircleAlert size={18} color={colors.danger} style={{ marginTop: 1 }} />
          <View className="flex-1">
            <Text className="text-sm font-semibold" style={{ color: colors.danger }}>
              {error.title}
            </Text>
            <Text className="mt-1 text-xs leading-4" style={{ color: colors.inkMuted }}>
              {error.hint}
            </Text>
          </View>
        </View>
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
