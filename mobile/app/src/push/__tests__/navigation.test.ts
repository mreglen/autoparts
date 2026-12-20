import { describe, expect, it, jest, beforeEach } from "@jest/globals";

import { navigationRef } from "../../navigation/navigationRef";
import { navigateFromPush, type PushNavContext } from "../navigation";

jest.mock("../../navigation/navigationRef", () => ({
  navigationRef: {
    isReady: jest.fn(() => true),
    navigate: jest.fn(),
  },
}));

const navigate = navigationRef.navigate as jest.Mock;
const isReady = navigationRef.isReady as jest.Mock;

function ctx(overrides: Partial<PushNavContext> = {}): PushNavContext {
  return {
    role: "client",
    canUseStaff: true,
    canUseClient: true,
    setActiveRole: jest.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  navigate.mockClear();
  isReady.mockImplementation(() => true);
});

describe("navigateFromPush — staff-пуш в client-режиме", () => {
  it("переключает режим на staff и открывает BookingDetail", () => {
    const c = ctx({ role: "client" });
    navigateFromPush({ type: "autoservice_inspection", inspectionId: 42 }, c);
    expect(c.setActiveRole).toHaveBeenCalledWith("staff");
    expect(navigate).toHaveBeenCalledWith("BookingDetail", { id: 42 });
  });

  it("не переключает режим, если уже staff", () => {
    const c = ctx({ role: "staff" });
    navigateFromPush({ type: "autoservice_inspection", inspectionId: 42 }, c);
    expect(c.setActiveRole).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith("BookingDetail", { id: 42 });
  });

  it("без staff-прав просто открывает экран (гейт покажет отказ)", () => {
    const c = ctx({ role: "client", canUseStaff: false });
    navigateFromPush({ type: "autoservice_inspection", inspectionId: 42 }, c);
    expect(c.setActiveRole).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith("BookingDetail", { id: 42 });
  });
});

describe("navigateFromPush — client-пуш в staff-режиме", () => {
  it("переключает режим на client и открывает ClientBookingDetail", () => {
    const c = ctx({ role: "staff" });
    navigateFromPush(
      { type: "autoservice_inspection_client", inspectionId: 7 },
      c,
    );
    expect(c.setActiveRole).toHaveBeenCalledWith("client");
    expect(navigate).toHaveBeenCalledWith("ClientBookingDetail", {
      bookingId: 7,
    });
  });

  it("client order по url /garage/repairs → ClientOrder + режим client", () => {
    const c = ctx({ role: "staff" });
    navigateFromPush(
      {
        type: "autoservice_order_status",
        orderId: 15,
        url: "/garage/repairs?order=15",
      },
      c,
    );
    expect(c.setActiveRole).toHaveBeenCalledWith("client");
    expect(navigate).toHaveBeenCalledWith("ClientOrder", { orderId: 15 });
  });

  it("staff order по url /autoservice/orders → OrderDetail без переключения", () => {
    const c = ctx({ role: "staff" });
    navigateFromPush(
      {
        type: "autoservice_order_status",
        orderId: 15,
        url: "/autoservice/orders?order=15",
      },
      c,
    );
    expect(c.setActiveRole).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith("OrderDetail", { id: 15 });
  });
});

describe("navigateFromPush — прочие типы", () => {
  it("chatId → ChatThread без переключения режима", () => {
    const c = ctx({ role: "client" });
    navigateFromPush({ type: "message", chatId: 3 }, c);
    expect(c.setActiveRole).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith("ChatThread", {
      chatId: 3,
      title: undefined,
    });
  });

  it("planner: staff-право → режим staff + Main/Planner (отложенно)", async () => {
    const c = ctx({ role: "client" });
    navigateFromPush({ type: "autoservice_planner" }, c);
    expect(c.setActiveRole).toHaveBeenCalledWith("staff");
    await new Promise((r) => setTimeout(r, 10));
    expect(navigate).toHaveBeenCalledWith("Main", { screen: "Planner" });
  });

  it("planner без staff-прав в client-режиме → Notifications", () => {
    const c = ctx({ role: "client", canUseStaff: false });
    navigateFromPush({ type: "autoservice_planner" }, c);
    expect(c.setActiveRole).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith("Notifications");
  });

  it("неизвестный пуш → Notifications", () => {
    const c = ctx({ role: "client" });
    navigateFromPush({ type: "something_else" }, c);
    expect(navigate).toHaveBeenCalledWith("Notifications");
  });
});

describe("navigateFromPush — готовность навигатора", () => {
  it("navRef не готов → ничего не делает", () => {
    isReady.mockImplementation(() => false);
    const c = ctx({ role: "client" });
    navigateFromPush({ type: "autoservice_inspection", inspectionId: 42 }, c);
    expect(navigate).not.toHaveBeenCalled();
    expect(c.setActiveRole).not.toHaveBeenCalled();
  });
});
