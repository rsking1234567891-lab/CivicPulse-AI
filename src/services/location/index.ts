import { isValidIndianPinCode } from "@/utils";
import type { GeoCoordinates } from "@/types";

/**
 * Bounding box covering mainland India and island territories for sanity validation.
 */
const INDIA_BOUNDS = {
  minLat: 6.4,
  maxLat: 37.6,
  minLng: 68.0,
  maxLng: 97.5,
} as const;

export function isWithinIndiaBounds(coords: GeoCoordinates): boolean {
  return (
    coords.latitude >= INDIA_BOUNDS.minLat &&
    coords.latitude <= INDIA_BOUNDS.maxLat &&
    coords.longitude >= INDIA_BOUNDS.minLng &&
    coords.longitude <= INDIA_BOUNDS.maxLng
  );
}

export { isValidIndianPinCode };
export type {
  DistrictDivision,
  GeocodingProvider,
  LocalBodyDivision,
  StateDivision,
} from "./types";
