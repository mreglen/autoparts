import { describe, expect, it } from "@jest/globals";

import {
  contactDisplayName,
  filterContactSuggestions,
  flattenContactSuggestions,
  phoneDigits,
  phoneQueryVariants,
  pickContactPhone,
  samePhone,
  suggestSubtitle,
} from "../clientSuggest";

describe("phoneDigits", () => {
  it("оставляет только цифры", () => {
    expect(phoneDigits("+7 (900) 123-45-67")).toBe("79001234567");
    expect(phoneDigits("8 900 123 45 67")).toBe("89001234567");
  });
  it("пустое и undefined → пустая строка", () => {
    expect(phoneDigits()).toBe("");
    expect(phoneDigits(null)).toBe("");
    expect(phoneDigits("")).toBe("");
  });
});

describe("samePhone", () => {
  it("совпадает по последним 10 цифрам независимо от формата", () => {
    expect(samePhone("+7 900 123-45-67", "89001234567")).toBe(true);
    expect(samePhone("+79001234567", "+7 (900) 123-45-67")).toBe(true);
  });
  it("разные номера не совпадают", () => {
    expect(samePhone("+7 900 123-45-67", "+7 900 123-45-68")).toBe(false);
  });
  it("короткие/пустые не совпадают", () => {
    expect(samePhone("123", "+7 900 123-45-67")).toBe(false);
    expect(samePhone(null, "+7 900 123-45-67")).toBe(false);
  });
});

describe("contactDisplayName", () => {
  it("firstName + lastName", () => {
    expect(contactDisplayName({ firstName: "Иван", lastName: "Петров" })).toBe(
      "Иван Петров",
    );
  });
  it("только firstName", () => {
    expect(contactDisplayName({ firstName: "Иван" })).toBe("Иван");
  });
  it("givenName + familyName (новый API)", () => {
    expect(
      contactDisplayName({ givenName: "Иван", familyName: "Петров" }),
    ).toBe("Иван Петров");
    expect(contactDisplayName({ givenName: "Иван" })).toBe("Иван");
  });
  it("fallback на name", () => {
    expect(contactDisplayName({ name: "Иван Петров" })).toBe("Иван Петров");
  });
  it("fallback на fullName (новый API)", () => {
    expect(contactDisplayName({ fullName: "Иван Петров" })).toBe("Иван Петров");
  });
  it("legacy-поля приоритетнее новых", () => {
    expect(contactDisplayName({ firstName: "Иван", givenName: "Пётр" })).toBe(
      "Иван",
    );
  });
  it("пустой контакт → null", () => {
    expect(contactDisplayName({})).toBeNull();
    expect(contactDisplayName(null)).toBeNull();
  });
});

describe("pickContactPhone", () => {
  it("берёт первый номер с цифрами", () => {
    expect(
      pickContactPhone({
        phoneNumbers: [{ number: "+7 900 123-45-67" }],
      }),
    ).toBe("+7 900 123-45-67");
  });
  it("пропускает пустые номера", () => {
    expect(
      pickContactPhone({
        phoneNumbers: [{ number: "" }, { number: "12345" }],
      }),
    ).toBe("12345");
  });
  it("phones[] из нового API", () => {
    expect(
      pickContactPhone({
        phones: [{ number: "+7 900 123-45-67" }],
      }),
    ).toBe("+7 900 123-45-67");
  });
  it("без номеров → null", () => {
    expect(pickContactPhone({ phoneNumbers: [] })).toBeNull();
    expect(pickContactPhone({ phones: [] })).toBeNull();
    expect(pickContactPhone({})).toBeNull();
    expect(pickContactPhone(null)).toBeNull();
  });
});

describe("suggestSubtitle", () => {
  it("телефон и авто через разделитель", () => {
    expect(
      suggestSubtitle({
        id: 1,
        name: "Иван",
        phone: "+79001234567",
        matched_vehicle_label: "Kia Rio",
      }),
    ).toBe("+79001234567 · Kia Rio");
  });
  it("без данных → пустая строка", () => {
    expect(suggestSubtitle({ id: 1, name: "Иван" })).toBe("");
  });
});

describe("flattenContactSuggestions", () => {
  it("разворачивает контакт в строку на каждый номер", () => {
    expect(
      flattenContactSuggestions([
        {
          givenName: "Иван",
          familyName: "Петров",
          phones: [
            { number: "+7 900 111-22-33" },
            { number: "+7 900 444-55-66" },
          ],
        },
      ]),
    ).toEqual([
      { name: "Иван Петров", phone: "+7 900 111-22-33" },
      { name: "Иван Петров", phone: "+7 900 444-55-66" },
    ]);
  });
  it("пропускает короткие/пустые номера и дедупит", () => {
    expect(
      flattenContactSuggestions([
        { name: "А", phones: [{ number: "12" }, { number: "" }] },
        { name: "Б", phoneNumbers: [{ number: "+79001112233" }] },
        { name: "Б", phoneNumbers: [{ number: "8 900 111-22-33" }] },
        null,
        {},
      ]),
    ).toEqual([{ name: "Б", phone: "+79001112233" }]);
  });
  it("без имени → name null, телефон остаётся", () => {
    expect(
      flattenContactSuggestions([{ phones: [{ number: "+7 900 111-22-33" }] }]),
    ).toEqual([{ name: null, phone: "+7 900 111-22-33" }]);
  });
});

describe("filterContactSuggestions", () => {
  const all = [
    { name: "Иван Петров", phone: "+7 900 111-22-33" },
    { name: "Пётр Сидоров", phone: "+7 900 444-55-66" },
    { name: null, phone: "+7 900 777-88-99" },
  ];
  it("name: по имени без учёта регистра", () => {
    expect(filterContactSuggestions(all, "name", "петр")).toEqual([
      { name: "Иван Петров", phone: "+7 900 111-22-33" },
    ]);
    expect(filterContactSuggestions(all, "name", "СИДОР")).toEqual([
      { name: "Пётр Сидоров", phone: "+7 900 444-55-66" },
    ]);
  });
  it("name: по цифрам номера", () => {
    expect(filterContactSuggestions(all, "name", "444")).toEqual([
      { name: "Пётр Сидоров", phone: "+7 900 444-55-66" },
    ]);
  });
  it("phone: по цифрам, имя игнорируется", () => {
    expect(filterContactSuggestions(all, "phone", "900 777")).toEqual([
      { name: null, phone: "+7 900 777-88-99" },
    ]);
    expect(filterContactSuggestions(all, "phone", "Петров")).toEqual([]);
  });
  it("короткий ввод не совпадает по номеру", () => {
    expect(filterContactSuggestions(all, "phone", "44")).toEqual([]);
  });
  it("limit отрезает хвост", () => {
    expect(filterContactSuggestions(all, "name", "900", 2)).toHaveLength(2);
  });
  it("ведущие 7 и 8 эквивалентны в обе стороны", () => {
    const rows = [
      { name: "Плюс", phone: "+7 900 111-22-33" },
      { name: "Восьмёрка", phone: "8 900 444-55-66" },
    ];
    // контакт с +7, запрос с 8
    expect(filterContactSuggestions(rows, "phone", "89001112233")).toEqual([
      { name: "Плюс", phone: "+7 900 111-22-33" },
    ]);
    // контакт с 8, запрос с +7
    expect(filterContactSuggestions(rows, "phone", "+7 900 444")).toEqual([
      { name: "Восьмёрка", phone: "8 900 444-55-66" },
    ]);
    // частичный ввод с «чужим» префиксом
    expect(filterContactSuggestions(rows, "phone", "8900")).toHaveLength(2);
  });
});

describe("phoneQueryVariants", () => {
  it("ведущая 8 → вариант с 7", () => {
    expect(phoneQueryVariants("8900")).toEqual(["8900", "7900"]);
  });
  it("ведущая 7 → вариант с 8", () => {
    expect(phoneQueryVariants("7900111")).toEqual(["7900111", "8900111"]);
  });
  it("прочие цифры — без вариантов", () => {
    expect(phoneQueryVariants("900")).toEqual(["900"]);
    expect(phoneQueryVariants("")).toEqual([""]);
  });
});
