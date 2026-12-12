import { useEffect, useState } from "react";
import { FlatList, Pressable, View } from "react-native";
import type { Device } from "react-native-ble-plx";

import { describeError } from "@sg/shared/api/errors";
import {
  ConfirmDialog,
  Screen,
  useToast,
} from "@sg/shared/components/ui";
import { useTheme } from "@sg/shared/theme/useTheme";

import { bleManager, ensureBlePermissions } from "../printing/ble";
import { AppText as Text } from "@sg/shared/components/ui";
import {
  Bluetooth,
  Printer,
} from "lucide-react-native";
import {
  forgetPrinter,
  loadSavedPrinter,
  savePrinter,
  type SavedPrinter,
} from "../printing/printerStore";

/** Экран сопряжения BLE-принтера: поиск устройств, выбор, забыть. */
export function PrinterSettingsScreen() {
  const { colors } = useTheme();
  const { show } = useToast();
  const [saved, setSaved] = useState<SavedPrinter | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [scanning, setScanning] = useState(false);
  const [confirmForget, setConfirmForget] = useState(false);

  useEffect(() => {
    void loadSavedPrinter().then(setSaved);
    return () => {
      void bleManager.stopDeviceScan();
    };
  }, []);

  const scan = async () => {
    if (!(await ensureBlePermissions())) {
      show("Нет разрешений Bluetooth", "error");
      return;
    }
    setDevices([]);
    setScanning(true);
    const found = new Map<string, Device>();
    bleManager.startDeviceScan(null, null, (error, device) => {
      if (error) {
        setScanning(false);
        show(error.message, "error");
        return;
      }
      if (device?.name && !found.has(device.id)) {
        found.set(device.id, device);
        setDevices([...found.values()]);
      }
    });
    setTimeout(() => {
      void bleManager.stopDeviceScan();
      setScanning(false);
    }, 10_000);
  };

  const pick = async (device: Device) => {
    try {
      await bleManager.stopDeviceScan();
      const connected = await bleManager.connectToDevice(device.id, {
        timeout: 8_000,
      });
      await connected.discoverAllServicesAndCharacteristics();
      const name = device.name ?? "Принтер";
      await savePrinter({ id: device.id, name });
      setSaved({ id: device.id, name });
      show(`Подключено: ${name}`, "success");
      await connected.cancelConnection();
    } catch (e) {
      show(describeError(e), "error");
    }
  };

  const forget = async () => {
    await forgetPrinter();
    setSaved(null);
    setConfirmForget(false);
    show("Принтер удалён из настроек", "info");
  };

  return (
    <Screen>
      {saved ? (
        <View
          className="mb-4 flex-row items-center rounded-2xl px-4 py-3.5"
          style={{ backgroundColor: colors.brandSoft }}
        >
          <Printer size={20} color={colors.brand}  />
          <View className="ml-3 flex-1">
            <Text className="text-sm font-semibold" style={{ color: colors.ink }}>
              {saved.name}
            </Text>
            <Text className="text-xs" style={{ color: colors.inkMuted }}>
              Текущий принтер
            </Text>
          </View>
          <Pressable onPress={() => setConfirmForget(true)} hitSlop={8}>
            <Text className="text-sm font-medium" style={{ color: colors.danger }}>
              Забыть
            </Text>
          </Pressable>
        </View>
      ) : (
        <Text className="mb-4 text-sm" style={{ color: colors.inkMuted }}>
          Принтер не выбран. Включите термопринтер и запустите поиск.
        </Text>
      )}

      <Pressable
        onPress={() => void scan()}
        disabled={scanning}
        className="mb-4 items-center rounded-xl py-3"
        style={{ backgroundColor: colors.brand, opacity: scanning ? 0.6 : 1 }}
      >
        <Text className="text-base font-semibold text-white">
          {scanning ? "Поиск устройств…" : "Найти принтер"}
        </Text>
      </Pressable>

      <FlatList
        data={devices}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => void pick(item)}
            className="mb-2 flex-row items-center px-4 py-3"
            style={{
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.line,
              borderRadius: 17,
            }}
          >
            <Bluetooth
              size={18}
              color={colors.inkMuted}
             />
            <Text className="ml-3 text-sm" style={{ color: colors.ink }}>
              {item.name}
            </Text>
          </Pressable>
        )}
      />

      <ConfirmDialog
        visible={confirmForget}
        title="Забыть принтер?"
        message={saved?.name}
        confirmLabel="Забыть"
        destructive
        onConfirm={() => void forget()}
        onCancel={() => setConfirmForget(false)}
      />
    </Screen>
  );
}
