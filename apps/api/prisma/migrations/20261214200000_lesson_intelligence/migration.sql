-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'LESSON_REPORT_PUBLISHED';
ALTER TYPE "NotificationType" ADD VALUE 'LESSON_REPORT_DRAFT';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AdminAuditAction" ADD VALUE 'AI_OPERATIONS_VIEWED';
ALTER TYPE "AdminAuditAction" ADD VALUE 'SUMMARY_RETRIED';
ALTER TYPE "AdminAuditAction" ADD VALUE 'SUMMARY_CANCELLED';

-- AlterTable
ALTER TABLE "recording_consents" ADD COLUMN     "ai_granted_at" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "transcript_segments" ADD COLUMN     "edited_text" TEXT,
ADD COLUMN     "highlighted_by" UUID;

-- CreateTable
CREATE TABLE "transcript_edits" (
    "id" UUID NOT NULL,
    "segment_id" UUID NOT NULL,
    "editor_id" UUID NOT NULL,
    "before" TEXT NOT NULL,
    "after" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transcript_edits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lesson_notes" (
    "lesson_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "content" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "lesson_notes_pkey" PRIMARY KEY ("lesson_id","user_id")
);

-- CreateTable
CREATE TABLE "lesson_reports" (
    "id" UUID NOT NULL,
    "lesson_id" UUID NOT NULL,
    "ai_draft" JSONB,
    "draft" JSONB NOT NULL,
    "published" JSONB,
    "ai_model" TEXT,
    "generated_at" TIMESTAMPTZ(6),
    "published_at" TIMESTAMPTZ(6),
    "published_by_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "lesson_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "summary_jobs" (
    "id" UUID NOT NULL,
    "lesson_id" UUID NOT NULL,
    "requested_by" UUID,
    "status" "JobStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "run_after" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lock_token" TEXT,
    "locked_until" TIMESTAMPTZ(6),
    "source_hash" TEXT,
    "error_code" TEXT,
    "queued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "summary_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_usage" (
    "id" UUID NOT NULL,
    "lesson_id" UUID,
    "user_id" UUID,
    "feature" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "input_tokens" INTEGER NOT NULL,
    "output_tokens" INTEGER NOT NULL,
    "cache_read_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_write_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_usd" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "transcript_edits_segment_id_idx" ON "transcript_edits"("segment_id");

-- CreateIndex
CREATE UNIQUE INDEX "lesson_reports_lesson_id_key" ON "lesson_reports"("lesson_id");

-- CreateIndex
CREATE UNIQUE INDEX "summary_jobs_lesson_id_key" ON "summary_jobs"("lesson_id");

-- CreateIndex
CREATE INDEX "summary_jobs_status_run_after_idx" ON "summary_jobs"("status", "run_after");

-- CreateIndex
CREATE INDEX "ai_usage_created_at_idx" ON "ai_usage"("created_at");

-- CreateIndex
CREATE INDEX "ai_usage_user_id_created_at_idx" ON "ai_usage"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "transcript_edits" ADD CONSTRAINT "transcript_edits_segment_id_fkey" FOREIGN KEY ("segment_id") REFERENCES "transcript_segments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_notes" ADD CONSTRAINT "lesson_notes_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lesson_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_reports" ADD CONSTRAINT "lesson_reports_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lesson_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "summary_jobs" ADD CONSTRAINT "summary_jobs_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lesson_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;
