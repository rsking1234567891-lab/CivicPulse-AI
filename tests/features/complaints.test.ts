import { describe, expect, it } from "vitest";
import {
  canTransitionComplaintStatus,
  createComplaintSchema,
} from "@/features/complaints";

describe("Complaint domain contracts", () => {
  it("validates complaint creation payload", () => {
    const valid = createComplaintSchema.safeParse({
      title: "Water pipe leakage on MG Road",
      description: "Main water supply line has been leaking continuously near Ward 14 junction.",
      stateCode: "KA",
      districtCode: "KA-BLR",
      pinCode: "560001",
    });

    expect(valid.success).toBe(true);
  });

  it("rejects invalid Indian PIN codes in complaint payload", () => {
    const invalid = createComplaintSchema.safeParse({
      title: "Broken streetlight near school",
      description: "Three streetlights on the main approach road have been non-functional.",
      stateCode: "DL",
      districtCode: "DL-ND",
      pinCode: "000123",
    });

    expect(invalid.success).toBe(false);
  });

  it("enforces valid complaint lifecycle transitions", () => {
    expect(canTransitionComplaintStatus("SUBMITTED", "UNDER_REVIEW")).toBe(true);
    expect(canTransitionComplaintStatus("SUBMITTED", "UNDER_VERIFICATION")).toBe(true);
    expect(canTransitionComplaintStatus("SUBMITTED", "RESOLVED")).toBe(false);
    expect(canTransitionComplaintStatus("IN_PROGRESS", "RESOLVED")).toBe(true);
    expect(canTransitionComplaintStatus("RESOLVED", "REOPENED")).toBe(true);
    expect(canTransitionComplaintStatus("REJECTED", "IN_PROGRESS")).toBe(false);
  });
});
