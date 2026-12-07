-- Allow an availability slot to be re-booked after a previous booking was cancelled,
-- while still enforcing at the DB level that at most one non-cancelled booking can hold a slot.
ALTER TABLE "bookings" DROP CONSTRAINT IF EXISTS "bookings_availability_slot_id_key";
DROP INDEX IF EXISTS "bookings_availability_slot_id_key";

CREATE INDEX IF NOT EXISTS "bookings_availability_slot_id_idx"
  ON "bookings"("availability_slot_id");

CREATE UNIQUE INDEX IF NOT EXISTS "bookings_availability_slot_id_active_key"
  ON "bookings"("availability_slot_id")
  WHERE "status" <> 'CANCELLED' AND "deleted_at" IS NULL;
