-- CreateEnum
CREATE TYPE "ProgramStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ProgramEnrollmentStatus" AS ENUM ('REGISTERED', 'ACTIVE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TopicStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'COVERED');

-- CreateEnum
CREATE TYPE "QuestionType" AS ENUM ('CHOICE', 'ESSAY');

-- CreateEnum
CREATE TYPE "AssignmentKind" AS ENUM ('HOMEWORK', 'TEST');

-- CreateEnum
CREATE TYPE "FileKind" AS ENUM ('MATERIAL', 'LESSON_PLAN', 'ASSIGNMENT', 'SUBMISSION');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AdminAuditAction" ADD VALUE 'PROGRAMS_VIEWED';
ALTER TYPE "AdminAuditAction" ADD VALUE 'PROGRAM_ARCHIVED';
ALTER TYPE "AdminAuditAction" ADD VALUE 'PROGRAM_CANCELLED_BY_ADMIN';
ALTER TYPE "AdminAuditAction" ADD VALUE 'PROGRAM_DISPUTE_RESOLVED';
ALTER TYPE "AdminAuditAction" ADD VALUE 'SUBJECT_SAVED';

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'PROGRAM_UPDATE';

-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "program_enrollment_id" UUID,
ADD COLUMN     "rescheduled_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "programs" (
    "id" UUID NOT NULL,
    "tutor_profile_id" UUID NOT NULL,
    "subject_id" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "objectives" TEXT NOT NULL,
    "session_count" INTEGER NOT NULL,
    "session_minutes" INTEGER NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "weekdays" INTEGER[],
    "start_time" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "teaching_mode" "TeachingMode" NOT NULL DEFAULT 'ONLINE',
    "outline" JSONB NOT NULL DEFAULT '[]',
    "proposed_learner_id" UUID,
    "status" "ProgramStatus" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "programs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "program_enrollments" (
    "id" UUID NOT NULL,
    "program_id" UUID NOT NULL,
    "learner_id" UUID NOT NULL,
    "payer_id" UUID NOT NULL,
    "status" "ProgramEnrollmentStatus" NOT NULL DEFAULT 'REGISTERED',
    "price" DECIMAL(12,2) NOT NULL,
    "session_count" INTEGER NOT NULL,
    "assessment" TEXT,
    "goals" TEXT,
    "paid_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "program_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "program_topics" (
    "id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "stage" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "status" "TopicStatus" NOT NULL DEFAULT 'NOT_STARTED',

    CONSTRAINT "program_topics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_topics" (
    "booking_id" UUID NOT NULL,
    "topic_id" UUID NOT NULL,

    CONSTRAINT "booking_topics_pkey" PRIMARY KEY ("booking_id","topic_id")
);

-- CreateTable
CREATE TABLE "plan_changes" (
    "id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "summary" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plan_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "questions" (
    "id" UUID NOT NULL,
    "tutor_profile_id" UUID NOT NULL,
    "type" "QuestionType" NOT NULL,
    "prompt" TEXT NOT NULL,
    "options" TEXT[],
    "answer" INTEGER,
    "points" INTEGER NOT NULL DEFAULT 1,
    "tag" TEXT,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assignments" (
    "id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "kind" "AssignmentKind" NOT NULL,
    "title" TEXT NOT NULL,
    "instructions" TEXT NOT NULL DEFAULT '',
    "topic_id" UUID,
    "booking_id" UUID,
    "due_at" TIMESTAMPTZ(6),
    "time_limit_minutes" INTEGER,
    "items" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "submissions" (
    "id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "answers" JSONB NOT NULL DEFAULT '{}',
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submitted_at" TIMESTAMPTZ(6),
    "scores" JSONB NOT NULL DEFAULT '{}',
    "score" DOUBLE PRECISION,
    "max_score" DOUBLE PRECISION,
    "feedback" TEXT,
    "graded_at" TIMESTAMPTZ(6),

    CONSTRAINT "submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "learning_files" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "sha256" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "learning_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "learning_file_links" (
    "id" UUID NOT NULL,
    "file_id" UUID NOT NULL,
    "kind" "FileKind" NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "booking_id" UUID,
    "assignment_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "learning_file_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "program_disputes" (
    "id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "message" TEXT NOT NULL,
    "status" "SupportStatus" NOT NULL DEFAULT 'OPEN',
    "resolution" TEXT,
    "handled_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),

    CONSTRAINT "program_disputes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "programs_tutor_profile_id_status_idx" ON "programs"("tutor_profile_id", "status");

-- CreateIndex
CREATE INDEX "program_enrollments_program_id_idx" ON "program_enrollments"("program_id");

-- CreateIndex
CREATE INDEX "program_enrollments_learner_id_idx" ON "program_enrollments"("learner_id");

-- CreateIndex
CREATE INDEX "program_topics_enrollment_id_position_idx" ON "program_topics"("enrollment_id", "position");

-- CreateIndex
CREATE INDEX "plan_changes_enrollment_id_created_at_idx" ON "plan_changes"("enrollment_id", "created_at");

-- CreateIndex
CREATE INDEX "questions_tutor_profile_id_idx" ON "questions"("tutor_profile_id");

-- CreateIndex
CREATE INDEX "assignments_enrollment_id_idx" ON "assignments"("enrollment_id");

-- CreateIndex
CREATE UNIQUE INDEX "submissions_assignment_id_key" ON "submissions"("assignment_id");

-- CreateIndex
CREATE UNIQUE INDEX "learning_files_owner_id_sha256_key" ON "learning_files"("owner_id", "sha256");

-- CreateIndex
CREATE INDEX "learning_file_links_enrollment_id_idx" ON "learning_file_links"("enrollment_id");

-- CreateIndex
CREATE INDEX "learning_file_links_file_id_idx" ON "learning_file_links"("file_id");

-- CreateIndex
CREATE INDEX "program_disputes_status_created_at_idx" ON "program_disputes"("status", "created_at");

-- CreateIndex
CREATE INDEX "bookings_program_enrollment_id_idx" ON "bookings"("program_enrollment_id");

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_program_enrollment_id_fkey" FOREIGN KEY ("program_enrollment_id") REFERENCES "program_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "programs" ADD CONSTRAINT "programs_tutor_profile_id_fkey" FOREIGN KEY ("tutor_profile_id") REFERENCES "tutor_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "programs" ADD CONSTRAINT "programs_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_enrollments" ADD CONSTRAINT "program_enrollments_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "programs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_enrollments" ADD CONSTRAINT "program_enrollments_learner_id_fkey" FOREIGN KEY ("learner_id") REFERENCES "learner_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_topics" ADD CONSTRAINT "program_topics_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "program_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_topics" ADD CONSTRAINT "booking_topics_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_topics" ADD CONSTRAINT "booking_topics_topic_id_fkey" FOREIGN KEY ("topic_id") REFERENCES "program_topics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_changes" ADD CONSTRAINT "plan_changes_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "program_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_tutor_profile_id_fkey" FOREIGN KEY ("tutor_profile_id") REFERENCES "tutor_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "program_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_topic_id_fkey" FOREIGN KEY ("topic_id") REFERENCES "program_topics"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_file_links" ADD CONSTRAINT "learning_file_links_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "learning_files"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_file_links" ADD CONSTRAINT "learning_file_links_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "program_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_file_links" ADD CONSTRAINT "learning_file_links_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_disputes" ADD CONSTRAINT "program_disputes_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "program_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
