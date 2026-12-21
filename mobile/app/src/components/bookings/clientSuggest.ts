// Логика подсказок клиентов и импорта из контактов для формы записи.
// Чистые функции без expo/RN-зависимостей — покрываются jest-тестами.

/** Только цифры из телефона — для поиска и сравнения. */
export function phoneDigits(raw?: string | null): string {
  return (raw ?? "").replace(/\D/g, "");
}

/** Сравнение номеров по последним 10 цифрам (7/8/+7 и скобки не важны). */
export function samePhone(a?: string | null, b?: string | null): boolean {
  const da = phoneDigits(a);
  const db = phoneDigits(b);
  if (da.length < 10 || db.length < 10) return false;
  return da.slice(-10) === db.slice(-10);
}

export interface ContactLike {
  firstName?: string | null;
  lastName?: string | null;
  name?: string | null;
  phoneNumbers?: { number?: string | null }[] | null;
  // Поля деталей нового API expo-contacts (Contact.getDetails).
  givenName?: string | null;
  familyName?: string | null;
  fullName?: string | null;
  phones?: { number?: string | null }[] | null;
}

/** Читаемое имя контакта: Имя Фамилия → name → fullName → null. */
export function contactDisplayName(contact?: ContactLike | null): string | null {
  if (!contact) return null;
  const full = [
    contact.firstName ?? contact.givenName,
    contact.lastName ?? contact.familyName,
  ]
    .filter((s) => s && s.trim())
    .join(" ")
    .trim();
  return (
    full ||
    (contact.name?.trim() ?? "") ||
    (contact.fullName?.trim() ?? "") ||
    null
  );
}

/** Первый номер контакта с цифрами; null если телефона нет. */
export function pickContactPhone(contact?: ContactLike | null): string | null {
  const numbers = [
    ...(contact?.phoneNumbers ?? []),
    ...(contact?.phones ?? []),
  ];
  for (const p of numbers) {
    if (phoneDigits(p?.number)) return (p?.number ?? "").trim();
  }
  return null;
}

export interface SuggestClientRow {
  id: number;
  name: string;
  phone?: string | null;
  matched_vehicle_label?: string | null;
}

/** Вторая строка в подсказке: телефон и/или авто. Пустая строка — без подписи. */
export function suggestSubtitle(row: SuggestClientRow): string {
  return [row.phone, row.matched_vehicle_label]
    .filter((s) => s && s.trim())
    .join(" · ");
}
