-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('ANALYSIS_COMPLETED', 'DOMAIN_REPORT_VALIDATED');

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL,
    "subject_id" VARCHAR(128) NOT NULL,
    "domain" VARCHAR(253) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "subject_id" VARCHAR(128) NOT NULL,
    "type" "NotificationType" NOT NULL,
    "domain" VARCHAR(253),
    "case_id" VARCHAR(128),
    "message" VARCHAR(500) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "read_at" TIMESTAMPTZ(3),
    "event_id" UUID NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "processed_events" (
    "event_id" UUID NOT NULL,
    "event_type" VARCHAR(64) NOT NULL,
    "processed_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "processed_events_pkey" PRIMARY KEY ("event_id")
);

-- CreateTable
CREATE TABLE "processed_requests" (
    "subject_id" VARCHAR(128) NOT NULL,
    "request_id" UUID NOT NULL,
    "response" JSONB NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "processed_requests_pkey" PRIMARY KEY ("subject_id","request_id")
);

-- CreateIndex
CREATE INDEX "subscriptions_subject_id_created_at_id_idx" ON "subscriptions"("subject_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "subscriptions_domain_idx" ON "subscriptions"("domain");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_subject_id_domain_key" ON "subscriptions"("subject_id", "domain");

-- CreateIndex
CREATE INDEX "notifications_subject_id_created_at_id_idx" ON "notifications"("subject_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "notifications_event_id_idx" ON "notifications"("event_id");

-- CreateIndex
CREATE INDEX "processed_requests_expires_at_idx" ON "processed_requests"("expires_at");

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "processed_events"("event_id") ON DELETE RESTRICT ON UPDATE CASCADE;
