const INDIAN_PIN_REGEX = /^[1-9][0-9]{5}$/;

/**
 * Validates whether a string is a valid 6-digit Indian Postal Index Number (PIN).
 */
export function isValidIndianPinCode(pinCode: string): boolean {
  return INDIAN_PIN_REGEX.test(pinCode.trim());
}

/**
 * Formats a date into Indian Standard Time (IST, en-IN locale).
 */
export function formatIndianDateTime(
  value: Date | string | number,
  options: Intl.DateTimeFormatOptions = {
    dateStyle: "medium",
    timeStyle: "short",
  }
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Invalid date";
  }

  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    ...options,
  }).format(date);
}

/**
 * Formats numbers using the Indian numbering system (lakhs / crores).
 */
export function formatIndianNumber(value: number): string {
  return new Intl.NumberFormat("en-IN").format(value);
}

/**
 * Generates a lightweight request correlation ID for tracing logs and API responses.
 */
export function createRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}
