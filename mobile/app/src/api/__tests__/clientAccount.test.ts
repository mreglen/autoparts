import { describe, expect, it, jest } from "@jest/globals";

import { clientBookingAction } from "../clientAccount";

jest.mock("../client", () => ({
  apiBlob: jest.fn(),
  apiSend: jest.fn(),
}));
jest.mock("../../offline", () => ({
  cachedGet: jest.fn(),
  invalidateEntities: jest.fn(),
}));
jest.mock("expo-file-system/legacy", () => ({}));
jest.mock("expo-sharing", () => ({}));

describe("clientBookingAction", () => {
  it("allows delete only for unconfirmed bookings", () => {
    expect(clientBookingAction("new")).toBe("delete");
  });

  it("allows cancel only for confirmed bookings", () => {
    expect(clientBookingAction("confirmed")).toBe("cancel");
  });

  it("offers no action for finished statuses", () => {
    expect(clientBookingAction("processed")).toBeNull();
    expect(clientBookingAction("cancelled")).toBeNull();
    expect(clientBookingAction("declined")).toBeNull();
    expect(clientBookingAction(null)).toBeNull();
    expect(clientBookingAction(undefined)).toBeNull();
  });
});
