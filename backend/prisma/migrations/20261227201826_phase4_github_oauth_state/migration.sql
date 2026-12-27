-- CreateTable
CREATE TABLE "public"."github_oauth_states" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "options" JSONB,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT NOT NULL,
    "projectId" TEXT,

    CONSTRAINT "github_oauth_states_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "github_oauth_states_tokenHash_key" ON "public"."github_oauth_states"("tokenHash");

-- AddForeignKey
ALTER TABLE "public"."github_oauth_states" ADD CONSTRAINT "github_oauth_states_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."github_oauth_states" ADD CONSTRAINT "github_oauth_states_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "public"."projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
