-- CreateEnum
CREATE TYPE "GenerationStatus" AS ENUM ('pending', 'running', 'completed', 'failed');

-- CreateEnum
CREATE TYPE "GenerationStep" AS ENUM ('requirement_analysis', 'architecture_plan', 'component_generation', 'validation', 'error_correction', 'final_output');

-- CreateEnum
CREATE TYPE "FailureReason" AS ENUM ('provider_error', 'invalid_output', 'validation_failed', 'max_retries_exceeded', 'server_interrupted', 'internal_error');

-- AlterTable
ALTER TABLE "user" ALTER COLUMN "credits" SET DEFAULT 50;

-- CreateTable
CREATE TABLE "GenerationRun" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "parentRunId" TEXT,
    "idempotencyKey" TEXT,
    "prompt" TEXT NOT NULL,
    "status" "GenerationStatus" NOT NULL DEFAULT 'pending',
    "currentStep" "GenerationStep" NOT NULL DEFAULT 'requirement_analysis',
    "stepsJson" JSONB NOT NULL DEFAULT '[]',
    "analysisJson" JSONB,
    "planJson" JSONB,
    "validationJson" JSONB,
    "correctionLogs" JSONB NOT NULL DEFAULT '[]',
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "lastSeq" INTEGER NOT NULL DEFAULT 0,
    "creditsCharged" INTEGER NOT NULL DEFAULT 0,
    "creditsRefunded" INTEGER NOT NULL DEFAULT 0,
    "failureReason" "FailureReason",
    "errorMessage" TEXT,
    "versionId" TEXT,
    "heartbeatAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GenerationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GenerationEvent" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "event" TEXT NOT NULL,
    "payloadJson" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GenerationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GenerationRun_projectId_createdAt_idx" ON "GenerationRun"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "GenerationRun_userId_status_idx" ON "GenerationRun"("userId", "status");

-- CreateIndex
CREATE INDEX "GenerationRun_status_heartbeatAt_idx" ON "GenerationRun"("status", "heartbeatAt");

-- CreateIndex
CREATE UNIQUE INDEX "GenerationRun_userId_idempotencyKey_key" ON "GenerationRun"("userId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "GenerationEvent_runId_seq_idx" ON "GenerationEvent"("runId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "GenerationEvent_runId_seq_key" ON "GenerationEvent"("runId", "seq");

-- AddForeignKey
ALTER TABLE "GenerationRun" ADD CONSTRAINT "GenerationRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "WebsiteProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GenerationRun" ADD CONSTRAINT "GenerationRun_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GenerationRun" ADD CONSTRAINT "GenerationRun_parentRunId_fkey" FOREIGN KEY ("parentRunId") REFERENCES "GenerationRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GenerationEvent" ADD CONSTRAINT "GenerationEvent_runId_fkey" FOREIGN KEY ("runId") REFERENCES "GenerationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Enforce at most one active (pending or running) GenerationRun per project at the database level
CREATE UNIQUE INDEX "GenerationRun_one_active_per_project_idx"
ON "GenerationRun" ("projectId")
WHERE "status" IN ('pending', 'running');
