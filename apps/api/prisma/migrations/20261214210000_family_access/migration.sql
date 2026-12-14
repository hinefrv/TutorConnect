-- CreateEnum
CREATE TYPE "InviteDirection" AS ENUM ('LEARNER_INVITES', 'GUARDIAN_REQUESTS');

-- CreateEnum
CREATE TYPE "InviteStatus" AS ENUM ('PENDING', 'AWAITING_VERIFICATION', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SupportStatus" AS ENUM ('OPEN', 'RESOLVED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AdminAuditAction" ADD VALUE 'FAMILY_VIEWED';
ALTER TYPE "AdminAuditAction" ADD VALUE 'FAMILY_LINK_VERIFIED';
ALTER TYPE "AdminAuditAction" ADD VALUE 'FAMILY_LINK_REJECTED';
ALTER TYPE "AdminAuditAction" ADD VALUE 'FAMILY_LINK_REVOKED';
ALTER TYPE "AdminAuditAction" ADD VALUE 'FAMILY_REQUEST_RESOLVED';
ALTER TYPE "AdminAuditAction" ADD VALUE 'LEARNER_BIRTHDATE_CORRECTED';

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'FAMILY_UPDATE';

-- AlterTable
ALTER TABLE "access_grants" ADD COLUMN     "relationship" TEXT,
ADD COLUMN     "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "verified_at" TIMESTAMPTZ(6),
ADD COLUMN     "verified_by_id" UUID;

-- AlterTable
ALTER TABLE "learner_profiles" ADD COLUMN     "birth_date" DATE;

-- CreateTable
CREATE TABLE "family_invites" (
    "id" UUID NOT NULL,
    "direction" "InviteDirection" NOT NULL,
    "inviter_id" UUID NOT NULL,
    "invitee_email" TEXT NOT NULL,
    "learner_id" UUID,
    "guardian_id" UUID,
    "relationship" TEXT NOT NULL,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" "InviteStatus" NOT NULL DEFAULT 'PENDING',
    "note" TEXT,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "responded_at" TIMESTAMPTZ(6),

    CONSTRAINT "family_invites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "family_support_requests" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "message" TEXT NOT NULL,
    "status" "SupportStatus" NOT NULL DEFAULT 'OPEN',
    "resolution" TEXT,
    "handled_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),

    CONSTRAINT "family_support_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "family_events" (
    "id" UUID NOT NULL,
    "learner_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "subject_id" UUID,
    "action" TEXT NOT NULL,
    "detail" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "family_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "family_invites_invitee_email_status_idx" ON "family_invites"("invitee_email", "status");

-- CreateIndex
CREATE INDEX "family_invites_inviter_id_idx" ON "family_invites"("inviter_id");

-- CreateIndex
CREATE INDEX "family_invites_learner_id_idx" ON "family_invites"("learner_id");

-- CreateIndex
CREATE INDEX "family_support_requests_status_created_at_idx" ON "family_support_requests"("status", "created_at");

-- CreateIndex
CREATE INDEX "family_events_learner_id_created_at_idx" ON "family_events"("learner_id", "created_at");

-- AddForeignKey
ALTER TABLE "family_invites" ADD CONSTRAINT "family_invites_learner_id_fkey" FOREIGN KEY ("learner_id") REFERENCES "learner_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "family_invites" ADD CONSTRAINT "family_invites_inviter_id_fkey" FOREIGN KEY ("inviter_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "family_invites" ADD CONSTRAINT "family_invites_guardian_id_fkey" FOREIGN KEY ("guardian_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "family_support_requests" ADD CONSTRAINT "family_support_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "family_events" ADD CONSTRAINT "family_events_learner_id_fkey" FOREIGN KEY ("learner_id") REFERENCES "learner_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
