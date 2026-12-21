import { describe, expect, it } from "@jest/globals";

import {
  contactDisplayName,
  phoneDigits,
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
    expect(
      contactDisplayName({ firstName: "Иван", lastName: "Петров" }),
    ).toBe("Иван Петров");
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
    expect(
      contactDisplayName({ firstName: "Иван", givenName: "Пётр" }),
    ).toBe("Иван");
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
