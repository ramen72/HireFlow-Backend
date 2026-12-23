-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'INTERVIEW_REMINDER';
ALTER TYPE "NotificationType" ADD VALUE 'OFFER_REMINDER';

-- AlterTable
ALTER TABLE "Interview" ADD COLUMN     "reminderSentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Offer" ADD COLUMN     "reminderSentAt" TIMESTAMP(3);
