ALTER TABLE "ai_usage" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'OK',
ADD COLUMN "error_code" TEXT,
ADD COLUMN "latency_ms" INTEGER;

CREATE TYPE "StudyKind" AS ENUM ('QUIZ', 'FLASHCARDS', 'MINDMAP');

CREATE TABLE "knowledge_chunks" (
    "id" UUID NOT NULL,
    "source_key" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "locator" JSONB NOT NULL,
    "source_hash" TEXT NOT NULL,
    "embedding" REAL[],
    "embed_model" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "knowledge_chunks_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "knowledge_chunks_source_key_position_key" ON "knowledge_chunks"("source_key", "position");

CREATE TABLE "study_sets" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "learner_id" UUID,
    "topic_id" UUID,
    "kind" "StudyKind" NOT NULL,
    "title" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "source_keys" TEXT[],
    "source_hash" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "study_sets_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "study_sets_owner_id_source_hash_key" ON "study_sets"("owner_id", "source_hash");
CREATE INDEX "study_sets_owner_id_created_at_idx" ON "study_sets"("owner_id", "created_at");

CREATE TABLE "study_attempts" (
    "id" UUID NOT NULL,
    "set_id" UUID NOT NULL,
    "answers" JSONB NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "max_score" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "study_attempts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "study_attempts_set_id_created_at_idx" ON "study_attempts"("set_id", "created_at");

CREATE TABLE "card_reviews" (
    "set_id" UUID NOT NULL,
    "card" INTEGER NOT NULL,
    "reps" INTEGER NOT NULL DEFAULT 0,
    "lapses" INTEGER NOT NULL DEFAULT 0,
    "interval_days" INTEGER NOT NULL DEFAULT 0,
    "ease" DOUBLE PRECISION NOT NULL DEFAULT 2.5,
    "due_at" TIMESTAMPTZ(6) NOT NULL,
    "reviewed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "card_reviews_pkey" PRIMARY KEY ("set_id","card")
);

ALTER TABLE "study_sets" ADD CONSTRAINT "study_sets_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "study_attempts" ADD CONSTRAINT "study_attempts_set_id_fkey" FOREIGN KEY ("set_id") REFERENCES "study_sets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "card_reviews" ADD CONSTRAINT "card_reviews_set_id_fkey" FOREIGN KEY ("set_id") REFERENCES "study_sets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
