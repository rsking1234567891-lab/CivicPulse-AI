import type { PrismaClient } from "@/generated/prisma/client";
import { executeDbOperation, getPrismaClient, type DbClient } from "@/lib";

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "near",
  "have",
  "been",
  "there",
  "here",
  "into",
  "very",
  "please",
  "issue",
  "problem",
  "complaint",
  "public",
  "area",
  "road",
]);

export interface DuplicateCandidateInput {
  title: string;
  description: string;
  categoryId: string;
  stateId: string;
  districtId: string;
  cityId?: string;
  wardId?: string;
  localityId?: string;
  pinCode?: string;
  latitude?: number;
  longitude?: number;
  excludeComplaintId?: string;
}

export interface DuplicateMatchResult {
  complaintId: string;
  complaintNumber: string;
  title: string;
  status: string;
  submittedAt: Date;
  similarityScore: number;
  distanceKm?: number;
  matchReasons: string[];
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
}

export function computeTextSimilarity(textA: string, textB: string): number {
  const tokensA = new Set(tokenize(textA));
  const tokensB = new Set(tokenize(textB));
  if (tokensA.size === 0 || tokensB.size === 0) {
    return 0;
  }

  let intersection = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) {
      intersection++;
    }
  }

  const union = tokensA.size + tokensB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export class DuplicateDetectionService {
  constructor(private readonly db: PrismaClient = getPrismaClient()) {}

  /**
   * Finds potential duplicate complaints matching category, recency (30 days),
   * nearby location, and description similarity. Never auto-deletes or merges.
   */
  async findPotentialDuplicates(
    input: DuplicateCandidateInput,
    client: DbClient = this.db
  ): Promise<DuplicateMatchResult[]> {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const candidates = await executeDbOperation(
      () =>
        client.complaint.findMany({
          where: {
            categoryId: input.categoryId,
            stateId: input.stateId,
            districtId: input.districtId,
            status: { not: "REJECTED" },
            submittedAt: { gte: thirtyDaysAgo },
            ...(input.excludeComplaintId
              ? { id: { not: input.excludeComplaintId } }
              : {}),
          },
          orderBy: { submittedAt: "desc" },
          take: 50,
          select: {
            id: true,
            complaintNumber: true,
            title: true,
            description: true,
            status: true,
            submittedAt: true,
            cityId: true,
            wardId: true,
            localityId: true,
            pinCode: true,
            latitude: true,
            longitude: true,
          },
        }),
      "Complaint"
    );

    const queryText = `${input.title} ${input.description}`;
    const matches: DuplicateMatchResult[] = [];

    for (const candidate of candidates) {
      const candidateText = `${candidate.title} ${candidate.description}`;
      const textScore = computeTextSimilarity(queryText, candidateText);

      let locationScore = 0;
      const matchReasons: string[] = ["Same category"];
      let distanceKm: number | undefined;

      if (input.localityId && candidate.localityId === input.localityId) {
        locationScore = Math.max(locationScore, 0.35);
        matchReasons.push("Same locality");
      } else if (input.wardId && candidate.wardId === input.wardId) {
        locationScore = Math.max(locationScore, 0.25);
        matchReasons.push("Same ward");
      } else if (input.pinCode && candidate.pinCode === input.pinCode) {
        locationScore = Math.max(locationScore, 0.2);
        matchReasons.push("Same PIN code");
      } else if (input.cityId && candidate.cityId === input.cityId) {
        locationScore = Math.max(locationScore, 0.12);
        matchReasons.push("Same city");
      } else {
        locationScore = Math.max(locationScore, 0.08);
        matchReasons.push("Same district");
      }

      if (
        input.latitude !== undefined &&
        input.longitude !== undefined &&
        candidate.latitude !== null &&
        candidate.longitude !== null
      ) {
        distanceKm = haversineDistanceKm(
          input.latitude,
          input.longitude,
          candidate.latitude,
          candidate.longitude
        );
        if (distanceKm <= 0.5) {
          locationScore = Math.max(locationScore, 0.4);
          matchReasons.push(`Within ${distanceKm.toFixed(2)} km`);
        } else if (distanceKm <= 2.0) {
          locationScore = Math.max(locationScore, 0.25);
          matchReasons.push(`Within ${distanceKm.toFixed(2)} km`);
        }
      }

      const ageDays =
        (Date.now() - candidate.submittedAt.getTime()) / (24 * 60 * 60 * 1000);
      const recencyScore = ageDays <= 7 ? 0.1 : 0.05;
      matchReasons.push(ageDays <= 7 ? "Submitted within 7 days" : "Submitted within 30 days");

      if (textScore >= 0.2) {
        matchReasons.push(`Text similarity ${Math.round(textScore * 100)}%`);
      }

      const combinedScore = Math.min(
        1,
        Number((textScore * 0.55 + locationScore + recencyScore).toFixed(3))
      );

      // Require either meaningful text similarity or very close location + some text match
      if (combinedScore >= 0.35 && (textScore >= 0.12 || (distanceKm !== undefined && distanceKm <= 0.5))) {
        matches.push({
          complaintId: candidate.id,
          complaintNumber: candidate.complaintNumber,
          title: candidate.title,
          status: candidate.status,
          submittedAt: candidate.submittedAt,
          similarityScore: combinedScore,
          distanceKm: distanceKm !== undefined ? Number(distanceKm.toFixed(3)) : undefined,
          matchReasons,
        });
      }
    }

    matches.sort((a, b) => b.similarityScore - a.similarityScore);
    return matches.slice(0, 5);
  }

  async recordPotentialDuplicates(
    sourceComplaintId: string,
    matches: DuplicateMatchResult[],
    client: DbClient = this.db
  ): Promise<void> {
    if (matches.length === 0) {
      return;
    }

    for (const match of matches) {
      await client.duplicateComplaint.upsert({
        where: {
          sourceComplaintId_duplicateComplaintId: {
            sourceComplaintId,
            duplicateComplaintId: match.complaintId,
          },
        },
        create: {
          sourceComplaintId,
          duplicateComplaintId: match.complaintId,
          similarityScore: match.similarityScore,
          detectionMethod: "TEXT_LOCATION_TIME",
        },
        update: {
          similarityScore: match.similarityScore,
        },
      });
    }
  }
}
