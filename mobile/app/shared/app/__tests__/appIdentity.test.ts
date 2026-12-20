import { describe, expect, it } from "@jest/globals";

import { appleModelName } from "../deviceModelNames";

describe("appleModelName", () => {
  it("maps iPhone 17 family — machine-id выше маркетингового номера", () => {
    expect(appleModelName("iPhone18,3")).toBe("iPhone 17");
    expect(appleModelName("iPhone18,1")).toBe("iPhone 17 Pro");
    expect(appleModelName("iPhone18,2")).toBe("iPhone 17 Pro Max");
    expect(appleModelName("iPhone18,4")).toBe("iPhone Air");
    expect(appleModelName("iPhone18,5")).toBe("iPhone 17e");
  });

  it("maps iPhone 18 family", () => {
    expect(appleModelName("iPhone19,2")).toBe("iPhone 18 Pro");
    expect(appleModelName("iPhone19,3")).toBe("iPhone 18 Pro Max");
    expect(appleModelName("iPhone19,7")).toBe("iPhone 18 Pro Max");
    expect(appleModelName("iPhone19,4")).toBe("iPhone Duo");
  });

  it("maps older iPhones", () => {
    expect(appleModelName("iPhone17,3")).toBe("iPhone 16");
    expect(appleModelName("iPhone15,4")).toBe("iPhone 15");
    expect(appleModelName("iPhone13,2")).toBe("iPhone 12");
    expect(appleModelName("iPhone10,6")).toBe("iPhone X");
  });

  it("maps iPads including suffixed M-series ids", () => {
    expect(appleModelName("iPad13,19")).toBe("iPad (10th generation)");
    expect(appleModelName("iPad16,3-A")).toBe("iPad Pro 11-inch (M4)");
    expect(appleModelName("iPad17,1-A")).toBe("iPad Pro 11-inch (M5)");
  });

  it("returns undefined for unknown ids", () => {
    expect(appleModelName("iPhone99,9")).toBeUndefined();
    expect(appleModelName("SM-G991B")).toBeUndefined();
    expect(appleModelName("")).toBeUndefined();
  });
});
