-- CreateEnum
CREATE TYPE "PlannedEstimateMode" AS ENUM ('MEAN', 'MEDIAN');

-- CreateEnum
CREATE TYPE "SuggestionKind" AS ENUM ('RECURRING', 'RULE', 'STALE_PLANNED');

-- AlterTable
ALTER TABLE "PlannedItem" ADD COLUMN     "estimateMode" "PlannedEstimateMode" NOT NULL DEFAULT 'MEDIAN';

-- CreateTable
CREATE TABLE "SuggestionDismissal" (
    "workspaceId" TEXT NOT NULL,
    "kind" "SuggestionKind" NOT NULL,
    "subject" TEXT NOT NULL,
    "dismissedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dismissedBy" TEXT NOT NULL,

    CONSTRAINT "SuggestionDismissal_pkey" PRIMARY KEY ("workspaceId","kind","subject")
);

-- AddForeignKey
ALTER TABLE "SuggestionDismissal" ADD CONSTRAINT "SuggestionDismissal_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
