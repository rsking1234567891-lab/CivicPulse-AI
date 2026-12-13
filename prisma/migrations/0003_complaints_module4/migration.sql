-- AlterEnum
ALTER TYPE "ComplaintStatus" ADD VALUE 'UNDER_REVIEW';

-- CreateTable
CREATE TABLE "ComplaintSequence" (
    "year" INTEGER NOT NULL,
    "lastNumber" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ComplaintSequence_pkey" PRIMARY KEY ("year")
);

-- CreateIndex
CREATE INDEX "Complaint_categoryId_stateId_districtId_submittedAt_idx" ON "Complaint"("categoryId", "stateId", "districtId", "submittedAt");
