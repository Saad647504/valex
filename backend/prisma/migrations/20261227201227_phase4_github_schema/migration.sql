-- AlterTable
ALTER TABLE "public"."github_connections" ADD COLUMN     "accessLost" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lastCheckedAt" TIMESTAMP(3),
ADD COLUMN     "repositoryId" INTEGER;

-- CreateTable
CREATE TABLE "public"."github_commit_tasks" (
    "id" TEXT NOT NULL,
    "finishedTask" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "commitId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,

    CONSTRAINT "github_commit_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."github_webhook_deliveries" (
    "id" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "github_webhook_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."github_identities" (
    "id" TEXT NOT NULL,
    "githubUserId" INTEGER NOT NULL,
    "githubLogin" TEXT NOT NULL,
    "linkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT NOT NULL,

    CONSTRAINT "github_identities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "github_commit_tasks_commitId_taskId_key" ON "public"."github_commit_tasks"("commitId", "taskId");

-- CreateIndex
CREATE UNIQUE INDEX "github_identities_githubUserId_key" ON "public"."github_identities"("githubUserId");

-- CreateIndex
CREATE UNIQUE INDEX "github_identities_userId_key" ON "public"."github_identities"("userId");

-- AddForeignKey
ALTER TABLE "public"."github_commit_tasks" ADD CONSTRAINT "github_commit_tasks_commitId_fkey" FOREIGN KEY ("commitId") REFERENCES "public"."github_commits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."github_commit_tasks" ADD CONSTRAINT "github_commit_tasks_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "public"."tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."github_identities" ADD CONSTRAINT "github_identities_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
