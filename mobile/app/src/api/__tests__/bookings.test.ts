import { describe, expect, it, jest } from "@jest/globals";

import { bookingVehicleLabel, type InspectionBooking } from "../bookings";

jest.mock("../client", () => ({ apiSend: jest.fn() }));
jest.mock("../../offline", () => ({
  cachedGet: jest.fn(),
  invalidateEntities: jest.fn(),
}));

const base: InspectionBooking = {
  id: 1,
  name: "Клиент",
  preferred_date: "2026-12-19",
  status: "new",
};

describe("bookingVehicleLabel", () => {
  it("joins manual make and model", () => {
    expect(
      bookingVehicleLabel({
        ...base,
        vehicle_make: "Toyota",
        vehicle_model: "Camry",
      }),
    ).toBe("Toyota Camry");
  });

  it("falls back to linked garage vehicle make/model", () => {
    expect(
      bookingVehicleLabel({
        ...base,
        vehicle: { id: 5, make: "Kia", model: "Rio" },
      }),
    ).toBe("Kia Rio");
  });

  it("shows plate when vehicle has no make/model", () => {
    expect(
      bookingVehicleLabel({
        ...base,
        vehicle: { id: 5, make: "", plate: "А123БВ77" },
      }),
    ).toBe("А123БВ77");
  });

  it("shows VIN when only vin is present", () => {
    expect(
      bookingVehicleLabel({
        ...base,
        vehicle: { id: 5, make: "", vin: "WBA3A5C50CF256789" },
      }),
    ).toBe("VIN WBA3A5C50CF256789");
  });

  it("returns dash when no vehicle data at all", () => {
    expect(bookingVehicleLabel(base)).toBe("—");
    expect(bookingVehicleLabel({ ...base, vehicle: null })).toBe("—");
    expect(bookingVehicleLabel({ ...base, vehicle: { id: 5, make: "" } })).toBe(
      "—",
    );
  });
});
