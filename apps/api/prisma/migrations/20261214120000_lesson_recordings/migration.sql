-- CreateEnum
CREATE TYPE "ConsentParty" AS ENUM ('TUTOR', 'LEARNER');

-- CreateEnum
CREATE TYPE "RecordingSource" AS ENUM ('LIVE', 'UPLOAD');

-- CreateEnum
CREATE TYPE "RecordingStatus" AS ENUM ('UPLOADING', 'UPLOADED', 'DELETED');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'TRANSCRIPT_READY';
ALTER TYPE "NotificationType" ADD VALUE 'TRANSCRIPT_FAILED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AdminAuditAction" ADD VALUE 'RECORDINGS_VIEWED';
ALTER TYPE "AdminAuditAction" ADD VALUE 'TRANSCRIPTION_RETRIED';
ALTER TYPE "AdminAuditAction" ADD VALUE 'TRANSCRIPTION_CANCELLED';
ALTER TYPE "AdminAuditAction" ADD VALUE 'SETTINGS_UPDATED';

-- CreateTable
CREATE TABLE "lesson_records" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(6),
    "ended_at" TIMESTAMPTZ(6),
    "learner_joined_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lesson_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recording_consents" (
    "id" UUID NOT NULL,
    "lesson_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "party" "ConsentParty" NOT NULL,
    "terms_version" TEXT NOT NULL,
    "granted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "recording_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recordings" (
    "id" UUID NOT NULL,
    "lesson_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "source" "RecordingSource" NOT NULL,
    "status" "RecordingStatus" NOT NULL DEFAULT 'UPLOADING',
    "mime_type" TEXT NOT NULL,
    "file_name" TEXT,
    "size_bytes" INTEGER NOT NULL DEFAULT 0,
    "duration_seconds" INTEGER,
    "markers" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "uploaded_at" TIMESTAMPTZ(6),
    "audio_deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "recordings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recording_parts" (
    "recording_id" UUID NOT NULL,
    "index" INTEGER NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,

    CONSTRAINT "recording_parts_pkey" PRIMARY KEY ("recording_id","index")
);

-- CreateTable
CREATE TABLE "transcription_jobs" (
    "id" UUID NOT NULL,
    "recording_id" UUID NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "run_after" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lock_token" TEXT,
    "locked_until" TIMESTAMPTZ(6),
    "progress_seconds" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "model" TEXT,
    "error_code" TEXT,
    "queued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(6),
    "finished_at" TIMESTAMPTZ(6),
    "processing_ms" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "transcription_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transcript_segments" (
    "id" UUID NOT NULL,
    "recording_id" UUID NOT NULL,
    "start_ms" INTEGER NOT NULL,
    "end_ms" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "avg_logprob" DOUBLE PRECISION,
    "no_speech_prob" DOUBLE PRECISION,

    CONSTRAINT "transcript_segments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "lesson_records_booking_id_key" ON "lesson_records"("booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "recording_consents_lesson_id_user_id_key" ON "recording_consents"("lesson_id", "user_id");

-- CreateIndex
CREATE INDEX "recordings_lesson_id_idx" ON "recordings"("lesson_id");

-- CreateIndex
CREATE INDEX "recordings_status_idx" ON "recordings"("status");

-- CreateIndex
CREATE UNIQUE INDEX "transcription_jobs_recording_id_key" ON "transcription_jobs"("recording_id");

-- CreateIndex
CREATE INDEX "transcription_jobs_status_run_after_idx" ON "transcription_jobs"("status", "run_after");

-- CreateIndex
CREATE UNIQUE INDEX "transcript_segments_recording_id_start_ms_key" ON "transcript_segments"("recording_id", "start_ms");

-- AddForeignKey
ALTER TABLE "lesson_records" ADD CONSTRAINT "lesson_records_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recording_consents" ADD CONSTRAINT "recording_consents_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lesson_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recording_consents" ADD CONSTRAINT "recording_consents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recordings" ADD CONSTRAINT "recordings_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lesson_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recordings" ADD CONSTRAINT "recordings_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recording_parts" ADD CONSTRAINT "recording_parts_recording_id_fkey" FOREIGN KEY ("recording_id") REFERENCES "recordings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transcription_jobs" ADD CONSTRAINT "transcription_jobs_recording_id_fkey" FOREIGN KEY ("recording_id") REFERENCES "recordings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transcript_segments" ADD CONSTRAINT "transcript_segments_recording_id_fkey" FOREIGN KEY ("recording_id") REFERENCES "recordings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
