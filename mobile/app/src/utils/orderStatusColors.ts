import type { useTheme } from "../theme/useTheme";
import { normalizeOrderStatus } from "./format";

type Colors = ReturnType<typeof useTheme>["colors"];

/** Цвета статусов заказ-нарядов — как в веб-планировщике:
 *  ожидание/на проверке — янтарный, в работе — синий, выполнен — голубой,
 *  закрыт и отменён — серые. */
export function orderStatusColor(
  colors: Colors,
  status?: string | null,
): string {
  switch (normalizeOrderStatus(status)) {
    case "pending":
    case "review":
      return colors.warning;
    case "in_progress":
      return colors.brand;
    case "done":
      return colors.sky;
    case "completed":
      return colors.inkMuted;
    default:
      return colors.inkFaint;
  }
}

export function orderStatusSoft(
  colors: Colors,
  status?: string | null,
): string {
  switch (normalizeOrderStatus(status)) {
    case "pending":
    case "review":
      return colors.warningSoft;
    case "in_progress":
      return colors.brandSoft;
    case "done":
      return colors.skySoft;
    default:
      return colors.surfaceSubtle;
  }
}

/** Цвета статусов записи на осмотр — как в веб-планировщике:
 *  новая/подтверждена — зелёный, обработана — тёмно-зелёный, отменена — серый. */
export function bookingStatusColor(
  colors: Colors,
  status?: string | null,
): string {
  switch ((status ?? "").toLowerCase()) {
    case "processed":
      return colors.successStrong;
    case "cancelled":
      return colors.inkFaint;
    default:
      return colors.success;
  }
}
