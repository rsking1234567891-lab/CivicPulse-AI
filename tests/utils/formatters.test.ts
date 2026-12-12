import { describe, expect, it } from "vitest";
import {
  formatIndianDateTime,
  formatIndianNumber,
  isValidIndianPinCode,
} from "@/utils";

describe("Indian formatting & validation utilities", () => {
  it("validates 6-digit Indian PIN codes correctly", () => {
    expect(isValidIndianPinCode("110001")).toBe(true);
    expect(isValidIndianPinCode("560001")).toBe(true);
    expect(isValidIndianPinCode("010001")).toBe(false);
    expect(isValidIndianPinCode("12345")).toBe(false);
    expect(isValidIndianPinCode("ABCDEF")).toBe(false);
  });

  it("formats numbers using Indian numbering system", () => {
    expect(formatIndianNumber(100000)).toBe("1,00,000");
    expect(formatIndianNumber(1234567)).toBe("12,34,567");
  });

  it("handles invalid dates gracefully", () => {
    expect(formatIndianDateTime("not-a-date")).toBe("Invalid date");
  });
});
