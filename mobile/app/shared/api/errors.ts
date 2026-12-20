export type ApiErrorKind = "http" | "network" | "timeout";

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number;
  readonly detail: string | null;
  /** Машинный код из структурного detail (`{code, message}`) — напр. duplicate_booking. */
  readonly code: string | null;

  constructor(
    kind: ApiErrorKind,
    status: number,
    detail: string | null,
    code: string | null = null,
  ) {
    super(describe(kind, status, detail));
    this.name = "ApiError";
    this.kind = kind;
    this.status = status;
    this.detail = detail;
    this.code = code;
  }
}

function describe(
  kind: ApiErrorKind,
  status: number,
  detail: string | null,
): string {
  if (detail) return detail;
  if (kind === "timeout") return "Сервер не отвечает, попробуйте ещё раз";
  if (kind === "network") return "Нет связи с сервером";
  if (status === 403) return "Недостаточно прав для этого действия";
  if (status === 401) return "Сессия истекла, войдите заново";
  return `Ошибка сервера (${status})`;
}

export interface ApiErrorInfo {
  detail: string | null;
  code: string | null;
}

/** Ответ бэкенда: `{ detail: string }`, на 422 — массив ошибок полей,
 *  на структурных ошибках (409 и др.) — объект `{code, message}`. */
export async function readErrorInfo(response: Response): Promise<ApiErrorInfo> {
  try {
    const body = (await response.json()) as {
      detail?: unknown;
    };
    const detail = body?.detail;
    if (typeof detail === "string") return { detail, code: null };
    if (detail && typeof detail === "object") {
      const obj = detail as { message?: unknown; code?: unknown };
      return {
        detail: typeof obj.message === "string" ? obj.message : null,
        code: typeof obj.code === "string" ? obj.code : null,
      };
    }
    if (Array.isArray(detail) && detail.length)
      return { detail: "Проверьте правильность данных", code: null };
    return { detail: null, code: null };
  } catch {
    return { detail: null, code: null };
  }
}

export async function readErrorDetail(
  response: Response,
): Promise<string | null> {
  return (await readErrorInfo(response)).detail;
}

export function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return "Неизвестная ошибка";
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}
