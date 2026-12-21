import { readJson, writeJson } from "../storage/kv";
import { CLIENT_MARKUP_KEY } from "../storage/keys";

/** «Общая наценка» заказ-нарядов — зеркало clientMarkup (localStorage) на сайте.
 *  Хранится локально на устройстве, как и на вебе — per browser/device.
 *  На сайте рядом лежат displayMode/showPurchaseInCart — они нужны только
 *  веб-витрине, здесь храним совместимый JSON с percent. */

function normalizePercent(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, 500);
}

export async function readClientMarkupPercent(): Promise<number> {
  const saved = await readJson<{ percent?: number } | null>(
    CLIENT_MARKUP_KEY,
    null,
  );
  return normalizePercent(saved?.percent);
}

export async function writeClientMarkupPercent(
  percent: number,
): Promise<number> {
  const n = normalizePercent(percent);
  await writeJson(CLIENT_MARKUP_KEY, { percent: n });
  return n;
}
