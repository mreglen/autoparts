import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useQuery } from "@tanstack/react-query";
import QRCode from "react-native-qrcode-svg";

import { describeError } from "@sg/shared/api/errors";
import {
  Screen,
  SkeletonRows,
  useToast,
} from "@sg/shared/components/ui";
import { useTheme } from "@sg/shared/theme/useTheme";

import { fetchLabelData } from "../api/products";
import { buildLabelEscpos } from "../printing/escpos";
import { printRaw } from "../printing/ble";
import { loadSavedPrinter, type SavedPrinter } from "../printing/printerStore";
import type { RootStackParamList } from "../navigation/types";
import {
  Printer,
} from "lucide-react-native";
import { AppText as Text } from "@sg/shared/components/ui";

/** Предпросмотр этикетки 58×38 + печать на BLE-принтере. */
export function PrintLabelScreen() {
  const { colors } = useTheme();
  const { show } = useToast();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, "PrintLabel">>();
  const { source, id } = route.params;

  const query = useQuery({
    queryKey: ["label-data", source, id],
    queryFn: () => fetchLabelData(source, id),
  });
  const [printer, setPrinter] = useState<SavedPrinter | null>(null);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    void loadSavedPrinter().then(setPrinter);
  }, []);

  const label = query.data;
  const storageLine = (label?.storage_cells ?? [])
    .map((c) => `${c.name_short}${c.value}`)
    .join("  ");

  const print = async () => {
    if (!label) return;
    if (!printer) {
      show("Сначала выберите принтер в настройках", "info");
      navigation.navigate("PrinterSettings");
      return;
    }
    setPrinting(true);
    try {
      const bytes = buildLabelEscpos({
        brand: label.brand,
        article: label.article,
        name: label.name,
        internalCode: label.internal_code,
        price: label.price,
        storage: storageLine,
        qrPayload: label.qr_url,
      });
      await printRaw(printer.id, bytes);
      show("Этикетка отправлена на печать", "success");
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setPrinting(false);
    }
  };

  if (query.isLoading) {
    return (
      <Screen>
        <SkeletonRows count={4} />
      </Screen>
    );
  }
  if (!label) {
    return (
      <Screen>
        <Text className="py-10 text-center" style={{ color: colors.inkMuted }}>
          {query.error ? describeError(query.error) : "Нет данных этикетки"}
        </Text>
      </Screen>
    );
  }

  return (
    <Screen>
      <View
        className="items-center self-center rounded-2xl border px-5 py-4"
        style={{ borderColor: colors.lineStrong, backgroundColor: "#fff" }}
      >
        <Text className="text-[11px] text-neutral-900" numberOfLines={1}>
          {label.brand} {label.article}
        </Text>
        <Text
          className="mt-0.5 text-sm font-bold text-neutral-900"
          numberOfLines={2}
        >
          {label.name}
        </Text>
        {storageLine ? (
          <Text className="mt-0.5 text-[11px] text-neutral-700">
            {storageLine}
          </Text>
        ) : null}
        <Text className="mt-1 text-base font-extrabold text-neutral-900">
          {label.price}
        </Text>
        <Text className="mt-0.5 text-[10px] text-neutral-500">
          {label.internal_code}
        </Text>
        <View className="mt-2">
          <QRCode value={label.qr_url} size={120} />
        </View>
      </View>
      <Text
        className="mt-2 text-center text-xs"
        style={{ color: colors.inkFaint }}
      >
        Макет 58×38 мм · QR ведёт на карточку запчасти
      </Text>

      <View className="mt-5 gap-2">
        <Pressable
          onPress={() => void print()}
          disabled={printing}
          className="flex-row items-center justify-center rounded-xl py-3.5"
          style={{ backgroundColor: colors.brand, opacity: printing ? 0.6 : 1 }}
        >
          <Printer size={18} color="#fff"  />
          <Text className="ml-2 text-base font-semibold text-white">
            {printing
              ? "Печать…"
              : printer
                ? `Печать на ${printer.name}`
                : "Печать (выберите принтер)"}
          </Text>
        </Pressable>
        <Pressable
          onPress={() => navigation.navigate("PrinterSettings")}
          className="items-center py-3"
          style={{
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.line,
            borderRadius: 17,
          }}
        >
          <Text className="text-sm font-semibold" style={{ color: colors.ink }}>
            Настройки принтера
          </Text>
        </Pressable>
      </View>
    </Screen>
  );
}
