import { describe, expect, it } from "vitest";
import { ROW_ID_MAX, rowId } from "@/domain/shared/ids";

describe("a row's number as an address or a form names it", () => {
  it("is a whole number a row can carry, as a number or in plain digits", () => {
    expect(rowId(1)).toBe(1);
    expect(rowId("1")).toBe(1);
    expect(rowId("0042")).toBe(42);
    expect(rowId(ROW_ID_MAX)).toBe(ROW_ID_MAX);
    expect(rowId(String(ROW_ID_MAX))).toBe(ROW_ID_MAX);
  });

  it("is nothing for anything else, so it is never looked up", () => {
    for (const value of [0, -1, 1.5, NaN, Infinity, ROW_ID_MAX + 1, "", " 1", "1 ", "1e3", "0x10", "-1", "1.0", "١٢", "12abc", "99999999999", String(ROW_ID_MAX + 1), null, undefined, true, [1], { id: 1 }, "1; drop table clients"]) {
      expect(rowId(value), JSON.stringify(value)).toBeNull();
    }
  });
});
