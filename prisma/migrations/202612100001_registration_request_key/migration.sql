ALTER TABLE "Registration" ADD COLUMN "withdrawalKey" UUID;
UPDATE "Registration" SET "withdrawalKey" = gen_random_uuid() WHERE "withdrawalKey" IS NULL;
ALTER TABLE "Registration" ALTER COLUMN "withdrawalKey" SET NOT NULL;
ALTER TABLE "Registration" ADD COLUMN "requestKey" TEXT, ADD COLUMN "requestHash" TEXT;

CREATE UNIQUE INDEX "Registration_withdrawalKey_key" ON "Registration"("withdrawalKey");
CREATE UNIQUE INDEX "Registration_organisationId_eventId_requestKey_key" ON "Registration"("organisationId", "eventId", "requestKey");
