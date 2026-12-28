-- AlterTable
ALTER TABLE "public"."focus_sessions" ADD COLUMN     "pausedAt" TIMESTAMP(3),
ADD COLUMN     "pausedMs" INTEGER NOT NULL DEFAULT 0;
