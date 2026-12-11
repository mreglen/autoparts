/** ESC/POS-команды для этикетки 58×38: текст в CP866 + QR через GS ( k. */

const ESC = 0x1b;
const GS = 0x1d;

/** Таблица CP866 для кириллицы (А–Я, а–я, Ё, ё + №). */
const CP866: Record<string, number> = (() => {
  const map: Record<string, number> = {};
  "АБВГДЕЖЗИЙКЛМНОП".split("").forEach((ch, i) => {
    map[ch] = 0x80 + i;
  });
  "РСТУФХЦЧШЩЪЫЬЭЮЯ".split("").forEach((ch, i) => {
    map[ch] = 0x90 + i;
  });
  "абвгдежзийклмноп".split("").forEach((ch, i) => {
    map[ch] = 0xa0 + i;
  });
  "рстуфхцчшщъыьэюя".split("").forEach((ch, i) => {
    map[ch] = 0xe0 + i;
  });
  map["Ё"] = 0xf0;
  map["ё"] = 0xf1;
  map["№"] = 0xfc;
  return map;
})();

export function encodeCp866(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (CP866[ch] !== undefined) {
      out.push(CP866[ch]);
    } else if (code < 0x80) {
      out.push(code);
    } else {
      out.push(0x3f); // '?' для неподдерживаемых символов
    }
  }
  return out;
}

function line(text: string): number[] {
  return [...encodeCp866(text), 0x0a];
}

export interface LabelFields {
  brand: string;
  article: string;
  name: string;
  internalCode: string;
  price: string;
  storage: string;
  qrPayload: string;
}

/** Собирает байты этикетки: центрированный текст + QR, под 58-мм ленту. */
export function buildLabelEscpos(f: LabelFields): Uint8Array {
  const bytes: number[] = [];

  // Инициализация + кодовая страница PC866.
  bytes.push(ESC, 0x40);
  bytes.push(ESC, 0x74, 17);

  // Центрирование.
  bytes.push(ESC, 0x61, 0x01);

  if (f.brand || f.article) {
    bytes.push(...line(`${f.brand} ${f.article}`.trim()));
  }
  if (f.name) {
    // Название — удвоенная высота.
    bytes.push(GS, 0x21, 0x01);
    bytes.push(...line(f.name));
    bytes.push(GS, 0x21, 0x00);
  }
  if (f.storage) {
    bytes.push(...line(f.storage));
  }
  if (f.price) {
    bytes.push(GS, 0x21, 0x11); // двойная ширина+высота для цены
    bytes.push(...line(f.price));
    bytes.push(GS, 0x21, 0x00);
  }
  bytes.push(...line(f.internalCode));

  // QR-код: GS ( k — model 2, size 6, коррекция M.
  const payload = encodeCp866(f.qrPayload);
  const pLen = payload.length + 3;
  bytes.push(GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00); // fn65: model 2
  bytes.push(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x06); // fn67: size 6
  bytes.push(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31); // fn69: ECC M
  bytes.push(
    GS,
    0x28,
    0x6b,
    pLen & 0xff,
    (pLen >> 8) & 0xff,
    0x31,
    0x50,
    0x30,
    ...payload,
  ); // fn80: данные
  bytes.push(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30); // fn81: печать QR

  // Отступ и отрез.
  bytes.push(0x0a, 0x0a, 0x0a);
  bytes.push(GS, 0x56, 0x42, 0x00);

  return new Uint8Array(bytes);
}
