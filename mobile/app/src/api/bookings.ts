import { apiSend } from "./client";
import { ApiError } from "./errors";
import { cachedGet, invalidateEntities } from "../offline";

export type BookingStatus = "new" | "confirmed" | "processed" | "cancelled";

export const BOOKING_STATUS_LABELS: Record<string, string> = {
  new: "Новая заявка",
  confirmed: "Подтверждена",
  processed: "Обработана",
  cancelled: "Отменена",
};

export const BOOKING_SOURCE_LABELS: Record<string, string> = {
  site: "Сайт",
  staff: "Сотрудник",
  client: "Клиент",
};

export function bookingStatusLabel(status?: string | null): string {
  return BOOKING_STATUS_LABELS[status ?? ""] ?? status ?? "—";
}

export function bookingVehicleLabel(booking: InspectionBooking): string {
  const manual = [booking.vehicle_make, booking.vehicle_model]
    .filter(Boolean)
    .join(" ")
    .trim();
  if (manual) return manual;
  const vehicle = booking.vehicle;
  if (vehicle) {
    const fromVehicle = [vehicle.make, vehicle.model]
      .filter(Boolean)
      .join(" ")
      .trim();
    if (fromVehicle) return fromVehicle;
    if (vehicle.plate) return vehicle.plate;
    if (vehicle.vin) return `VIN ${vehicle.vin}`;
  }
  return "—";
}

export interface InspectionBooking {
  id: number;
  client_id?: number | null;
  garage_vehicle_id?: number | null;
  vehicle?: {
    id?: number;
    make?: string;
    model?: string;
    plate?: string;
    vin?: string;
  } | null;
  name: string;
  phone?: string | null;
  preferred_date: string;
  preferred_time?: string | null;
  vehicle_make?: string | null;
  vehicle_model?: string | null;
  status: BookingStatus | string;
  source?: string;
  work_zone_id?: number | null;
  notes?: string | null;
  created_at?: string;
}

export interface BookingListParams {
  status?: BookingStatus;
  sort_by?: "created_at" | "preferred_date";
  sort_dir?: "asc" | "desc";
}

export function bookingListPath(params: BookingListParams = {}): string {
  const qs = new URLSearchParams();
  if (params.status) qs.set("status", params.status);
  qs.set("sort_by", params.sort_by ?? "created_at");
  qs.set("sort_dir", params.sort_dir ?? "desc");
  const s = qs.toString();
  return `/autoservice/inspection-bookings${s ? `?${s}` : ""}`;
}

export function fetchBookings(params?: BookingListParams) {
  return cachedGet<InspectionBooking[]>(bookingListPath(params));
}

export async function patchBooking(
  id: number,
  body: Partial<InspectionBooking>,
): Promise<InspectionBooking> {
  const row = await apiSend<InspectionBooking>(
    "PATCH",
    `/autoservice/inspection-bookings/${id}`,
    { body },
  );
  await invalidateEntities(["bookings", "planner", "dashboard"]);
  return row;
}

export async function sendBookingSms(
  id: number,
): Promise<{ status?: string; cost?: number; error_message?: string }> {
  return apiSend("POST", `/autoservice/inspection-bookings/${id}/sms`);
}

export interface BookingCreatePayload {
  name: string;
  phone?: string;
  preferred_date: string;
  preferred_time?: string;
  vehicle_make?: string;
  vehicle_model?: string;
  /** Существующий клиент из справочника (выбор из подсказок/контактов). */
  client_id?: number | null;
  /** Автомобиль клиента из гаража (выбор из подсказок). */
  garage_vehicle_id?: number | null;
  work_zone_id?: number | null;
  notes?: string;
  /** Ключ идемпотентности: повтор с тем же id вернёт уже созданную заявку. */
  client_request_id?: string;
  /** Пропустить проверку дублей (пользователь подтвердил «создать дубликат»). */
  allow_duplicate?: boolean;
}

/** Ошибка 409 от backend-проверки дублей: такая запись уже существует. */
export function isDuplicateBookingError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 409 &&
    error.code === "duplicate_booking"
  );
}

const CREATE_TIMEOUT_MS = 30000;
const CREATE_RETRY_LIMIT = 2;

/** Результат неизвестен (запись могла создаться): ретрай безопасен только
 *  благодаря client_request_id — backend вернёт уже созданную заявку. */
function isAmbiguousCreateError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return (
    error.kind === "timeout" ||
    error.kind === "network" ||
    error.status === 502 ||
    error.status === 503 ||
    error.status === 504
  );
}

export async function createBooking(
  payload: BookingCreatePayload,
): Promise<InspectionBooking> {
  const canRetry = Boolean(payload.client_request_id);
  let row: InspectionBooking | undefined;
  for (let attempt = 0; row === undefined; attempt++) {
    try {
      row = await apiSend<InspectionBooking>(
        "POST",
        "/autoservice/inspection-bookings",
        { body: payload, timeoutMs: CREATE_TIMEOUT_MS },
      );
    } catch (error) {
      if (
        !canRetry ||
        attempt >= CREATE_RETRY_LIMIT ||
        !isAmbiguousCreateError(error)
      ) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
    }
  }
  try {
    await invalidateEntities(["bookings", "planner", "dashboard"]);
  } catch {
    /* запись уже создана — сбой очистки кэша не должен показываться как ошибка */
  }
  return row;
}
