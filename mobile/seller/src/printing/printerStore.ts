import { readJson, writeJson, dropKey } from "@sg/shared/storage/kv";

/** Выбранный BLE-принтер продавца: хранится локально на устройстве. */

export interface SavedPrinter {
  id: string;
  name: string;
}

const PRINTER_KEY = "sg:seller:printer";

export function loadSavedPrinter(): Promise<SavedPrinter | null> {
  return readJson<SavedPrinter | null>(PRINTER_KEY, null);
}

export function savePrinter(printer: SavedPrinter): Promise<void> {
  return writeJson(PRINTER_KEY, printer);
}

export function forgetPrinter(): Promise<void> {
  return dropKey(PRINTER_KEY);
}
