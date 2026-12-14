ALTER TYPE "AdminAuditAction" ADD VALUE IF NOT EXISTS 'REVIEW_HIDDEN';
ALTER TYPE "AdminAuditAction" ADD VALUE IF NOT EXISTS 'REVIEW_RESTORED';
ALTER TYPE "AdminAuditAction" ADD VALUE IF NOT EXISTS 'ANNOUNCEMENT_SENT';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SYSTEM_ANNOUNCEMENT';

CREATE TABLE "system_events" (
  "id" UUID NOT NULL,
  "kind" TEXT NOT NULL,
  "method" TEXT,
  "path" TEXT,
  "status" INTEGER,
  "user_id" UUID,
  "message" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "system_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "system_events_kind_created_at_idx" ON "system_events"("kind", "created_at");
-- Lists that administrators page through by date.
CREATE INDEX "users_created_at_idx" ON "users"("created_at");
CREATE INDEX "payments_created_at_idx" ON "payments"("created_at");
CREATE INDEX "bookings_starts_at_idx" ON "bookings"("starts_at");
CREATE INDEX "admin_audit_logs_created_at_idx" ON "admin_audit_logs"("created_at");
