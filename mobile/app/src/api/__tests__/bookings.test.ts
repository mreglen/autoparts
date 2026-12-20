import { describe, expect, it, jest } from "@jest/globals";

import {
  bookingVehicleLabel,
  isDuplicateBookingError,
  type InspectionBooking,
} from "../bookings";
import { ApiError } from "../errors";
import { newRequestId } from "../../utils/requestId";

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

describe("isDuplicateBookingError", () => {
  it("recognizes 409 with duplicate_booking code", () => {
    const err = new ApiError(
      "http",
      409,
      "Запись уже существует",
      "duplicate_booking",
    );
    expect(isDuplicateBookingError(err)).toBe(true);
  });

  it("rejects 409 with another code", () => {
    const err = new ApiError("http", 409, "Конфликт", "other_conflict");
    expect(isDuplicateBookingError(err)).toBe(false);
  });

  it("rejects non-409 ApiError and plain errors", () => {
    expect(isDuplicateBookingError(new ApiError("http", 500, "boom"))).toBe(
      false,
    );
    expect(isDuplicateBookingError(new Error("409"))).toBe(false);
    expect(isDuplicateBookingError(null)).toBe(false);
  });
});

describe("newRequestId", () => {
  it("generates unique uuid-shaped keys", () => {
    const a = newRequestId();
    const b = newRequestId();
    expect(a).not.toBe(b);
    expect(a).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});
