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
export function contactDisplayName(
  contact?: ContactLike | null,
): string | null {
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

/** Строка подсказки из адресной книги: имя контакта + один его номер. */
export interface ContactSuggestion {
  name: string | null;
  phone: string;
}

/** Контакты getAllDetails → плоский список подсказок: номер на строку,
 *  дедуп по (имя + хвост номера). */
export function flattenContactSuggestions(
  rows: (ContactLike | null | undefined)[],
): ContactSuggestion[] {
  const seen = new Set<string>();
  const out: ContactSuggestion[] = [];
  for (const c of rows) {
    const name = contactDisplayName(c);
    const numbers = [...(c?.phoneNumbers ?? []), ...(c?.phones ?? [])];
    for (const p of numbers) {
      const phone = (p?.number ?? "").trim();
      const digits = phoneDigits(phone);
      if (digits.length < 5) continue;
      const key = `${digits.slice(-10)}|${(name ?? "").toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ name, phone });
    }
  }
  return out;
}

/** Варианты набранных цифр для поиска по номеру: ведущие 7 и 8 РФ
 *  взаимозаменяемы (+7… ↔ 8…), поэтому ищем обе формы. */
export function phoneQueryVariants(digits: string): string[] {
  if (digits.startsWith("8")) return [digits, `7${digits.slice(1)}`];
  if (digits.startsWith("7")) return [digits, `8${digits.slice(1)}`];
  return [digits];
}

/** Совпадения контактов под ввод: «name» — по имени или цифрам номера,
 *  «phone» — только по цифрам номера. Номер матчится подстрокой с учётом
 *  эквивалентности ведущих 7/8. */
export function filterContactSuggestions(
  all: ContactSuggestion[],
  field: "name" | "phone",
  query: string,
  limit = 5,
): ContactSuggestion[] {
  const text = query.trim().toLowerCase();
  const variants = phoneQueryVariants(phoneDigits(query)).filter(
    (v) => v.length >= 3,
  );
  const matchPhone = (c: ContactSuggestion) => {
    const pd = phoneDigits(c.phone);
    return variants.some((v) => pd.includes(v));
  };
  return all
    .filter((c) => {
      if (field === "phone") return matchPhone(c);
      const nm = (c.name ?? "").toLowerCase();
      if (text && nm.includes(text)) return true;
      return matchPhone(c);
    })
    .slice(0, limit);
}

/** Вторая строка в подсказке: телефон и/или авто. Пустая строка — без подписи. */
export function suggestSubtitle(row: SuggestClientRow): string {
  return [row.phone, row.matched_vehicle_label]
    .filter((s) => s && s.trim())
    .join(" · ");
}
