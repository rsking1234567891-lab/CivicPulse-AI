import type { ComplaintStatus, IndiaAdministrativeLocation } from "@/types";

export interface CitizenProfile {
  id: string;
  fullName: string;
  phoneNumber?: string;
  email?: string;
  preferredLanguage: string;
  defaultLocation?: IndiaAdministrativeLocation;
}

export interface CitizenComplaintSummary {
  id: string;
  ticketNumber: string;
  title: string;
  status: ComplaintStatus;
  submittedAt: string;
}
