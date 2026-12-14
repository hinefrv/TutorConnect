-- Additive only: learner profiles, access grants, enrollments and the
-- booking columns that point at them.
ALTER TYPE "AdminAuditAction" ADD VALUE 'BOOKING_CANCELLED_BY_ADMIN';
ALTER TYPE "AdminAuditAction" ADD VALUE 'ENROLLMENTS_VIEWED';

CREATE TYPE "AccessLevel" AS ENUM ('MANAGE', 'VIEW');

CREATE TABLE "learner_profiles" (
    "id" UUID NOT NULL,
    "manager_id" UUID NOT NULL,
    "user_id" UUID,
    "full_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "learner_profiles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "access_grants" (
    "id" UUID NOT NULL,
    "learner_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "level" "AccessLevel" NOT NULL DEFAULT 'VIEW',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),
    CONSTRAINT "access_grants_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "enrollments" (
    "id" UUID NOT NULL,
    "learner_id" UUID NOT NULL,
    "tutor_profile_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "enrollments_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "bookings"
    ADD COLUMN "cancelled_by_id" UUID,
    ADD COLUMN "cancelled_at" TIMESTAMPTZ(6),
    ADD COLUMN "learner_id" UUID,
    ADD COLUMN "enrollment_id" UUID,
    ADD COLUMN "subject_id" UUID;

CREATE UNIQUE INDEX "learner_profiles_user_id_key" ON "learner_profiles"("user_id");
CREATE INDEX "learner_profiles_manager_id_idx" ON "learner_profiles"("manager_id");
CREATE UNIQUE INDEX "access_grants_learner_id_user_id_key" ON "access_grants"("learner_id", "user_id");
CREATE INDEX "access_grants_user_id_idx" ON "access_grants"("user_id");
CREATE UNIQUE INDEX "enrollments_learner_id_tutor_profile_id_key" ON "enrollments"("learner_id", "tutor_profile_id");
CREATE INDEX "enrollments_tutor_profile_id_idx" ON "enrollments"("tutor_profile_id");
CREATE INDEX "bookings_learner_id_starts_at_idx" ON "bookings"("learner_id", "starts_at");
CREATE INDEX "bookings_enrollment_id_idx" ON "bookings"("enrollment_id");

ALTER TABLE "learner_profiles" ADD CONSTRAINT "learner_profiles_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "learner_profiles" ADD CONSTRAINT "learner_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "access_grants" ADD CONSTRAINT "access_grants_learner_id_fkey" FOREIGN KEY ("learner_id") REFERENCES "learner_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "access_grants" ADD CONSTRAINT "access_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_learner_id_fkey" FOREIGN KEY ("learner_id") REFERENCES "learner_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_tutor_profile_id_fkey" FOREIGN KEY ("tutor_profile_id") REFERENCES "tutor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_learner_id_fkey" FOREIGN KEY ("learner_id") REFERENCES "learner_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: every account that already booked learns for itself.
INSERT INTO "learner_profiles" ("id", "manager_id", "user_id", "full_name", "updated_at")
SELECT gen_random_uuid(), u."id", u."id", u."full_name", CURRENT_TIMESTAMP
FROM "users" u
WHERE EXISTS (SELECT 1 FROM "bookings" b WHERE b."student_id" = u."id");

INSERT INTO "enrollments" ("id", "learner_id", "tutor_profile_id", "created_at")
SELECT gen_random_uuid(), l."id", b."tutor_profile_id", MIN(b."created_at")
FROM "bookings" b
JOIN "learner_profiles" l ON l."user_id" = b."student_id"
GROUP BY l."id", b."tutor_profile_id";

UPDATE "bookings" b
SET "learner_id" = l."id", "enrollment_id" = e."id"
FROM "learner_profiles" l, "enrollments" e
WHERE l."user_id" = b."student_id"
  AND e."learner_id" = l."id"
  AND e."tutor_profile_id" = b."tutor_profile_id";
