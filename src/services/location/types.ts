import type { GeoCoordinates, IndiaAdministrativeLocation, LocalBodyType } from "@/types";

export interface StateDivision {
  code: string;
  name: string;
  type: "STATE" | "UNION_TERRITORY";
}

export interface DistrictDivision {
  code: string;
  name: string;
  stateCode: string;
}

export interface LocalBodyDivision {
  id: string;
  name: string;
  type: LocalBodyType;
  districtCode: string;
}

export interface GeocodingProvider {
  readonly providerName: string;
  reverseGeocode(coordinates: GeoCoordinates): Promise<Partial<IndiaAdministrativeLocation>>;
  validatePinCode(pinCode: string): Promise<boolean>;
}
