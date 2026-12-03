import { describe, expect, it } from "@jest/globals";

import { buildVinBasketName } from "../vinBasket";

describe("buildVinBasketName", () => {
  it("joins display_name and vin", () => {
    expect(
      buildVinBasketName({
        display_name: "Lada Granta",
        make: "Lada",
        model: "Granta",
        vin: "XTA219000A1234567",
      }),
    ).toBe("Lada Granta XTA219000A1234567");
  });

  it("falls back to make+model", () => {
    expect(
      buildVinBasketName({
        make: "Kia",
        model: "Rio",
        vin: "XWE00000000000001",
      }),
    ).toBe("Kia Rio XWE00000000000001");
  });

  it("returns fallback for empty vehicle", () => {
    expect(buildVinBasketName({})).toBe("VIN-подбор");
  });

  it("caps name at 100 chars", () => {
    const name = buildVinBasketName({
      display_name: "A".repeat(120),
      vin: "XTA219000A1234567",
    });
    expect(name.length).toBe(100);
  });
});
