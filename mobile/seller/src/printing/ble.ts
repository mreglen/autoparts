import { PermissionsAndroid, Platform } from "react-native";
import { BleManager, type Characteristic, type Device } from "react-native-ble-plx";

/** Singleton BleManager + хелперы печати по BLE. */

export const bleManager = new BleManager();

export async function ensureBlePermissions(): Promise<boolean> {
  if (Platform.OS !== "android") return true;
  const granted = await PermissionsAndroid.requestMultiple([
    PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
    PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
    PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
  ]);
  return Object.values(granted).every(
    (v) => v === PermissionsAndroid.RESULTS.GRANTED,
  );
}

const CHUNK_SIZE = 128;
const CHUNK_DELAY_MS = 40;

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function toBase64(data: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < data.length; i += 1) {
    binary += String.fromCharCode(data[i]);
  }
  return btoa(binary);
}

/** Находит первую характеристику, в которую можно писать. */
async function findWritableCharacteristic(
  device: Device,
): Promise<{ serviceUUID: string; characteristic: Characteristic } | null> {
  const services = await device.services();
  for (const service of services) {
    const chars = await service.characteristics();
    for (const characteristic of chars) {
      if (characteristic.isWritableWithResponse || characteristic.isWritableWithoutResponse) {
        return { serviceUUID: service.uuid, characteristic };
      }
    }
  }
  return null;
}

/** Печатает raw-байты на подключённом принтере чанками. */
export async function printRaw(deviceId: string, data: Uint8Array): Promise<void> {
  if (!(await ensureBlePermissions())) {
    throw new Error("Нет разрешений Bluetooth");
  }
  const device = await bleManager.connectToDevice(deviceId, { timeout: 10_000 });
  try {
    await device.discoverAllServicesAndCharacteristics();
    const target = await findWritableCharacteristic(device);
    if (!target) {
      throw new Error("У принтера нет характеристики для записи");
    }
    const { serviceUUID, characteristic } = target;
    const withResponse = characteristic.isWritableWithResponse;
    for (let offset = 0; offset < data.length; offset += CHUNK_SIZE) {
      const chunk = data.slice(offset, offset + CHUNK_SIZE);
      const value = toBase64(chunk);
      if (withResponse) {
        await device.writeCharacteristicWithResponseForService(
          serviceUUID,
          characteristic.uuid,
          value,
        );
      } else {
        await device.writeCharacteristicWithoutResponseForService(
          serviceUUID,
          characteristic.uuid,
          value,
        );
      }
      await sleep(CHUNK_DELAY_MS);
    }
  } finally {
    await device.cancelConnection().catch(() => undefined);
  }
}
