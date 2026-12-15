CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX "Record_title_trgm_idx" ON "Record" USING gin (title gin_trgm_ops) WHERE "archivedAt" IS NULL;
CREATE INDEX "Record_description_trgm_idx" ON "Record" USING gin (description gin_trgm_ops) WHERE "archivedAt" IS NULL;
CREATE INDEX "Record_city_trgm_idx" ON "Record" USING gin (city gin_trgm_ops) WHERE "archivedAt" IS NULL;

ALTER TABLE "Record" ADD CONSTRAINT "Record_tenant_owner_fkey"
  FOREIGN KEY ("organisationId", "ownerId") REFERENCES "Membership" ("organisationId", "userId");
ALTER TABLE "Record" ADD CONSTRAINT "Record_tenant_creator_fkey"
  FOREIGN KEY ("organisationId", "createdBy") REFERENCES "Membership" ("organisationId", "userId");
ALTER TABLE "Record" ADD CONSTRAINT "Record_tenant_editor_fkey"
  FOREIGN KEY ("organisationId", "updatedBy") REFERENCES "Membership" ("organisationId", "userId");
ALTER TABLE "Record" ADD CONSTRAINT "Record_tenant_department_fkey"
  FOREIGN KEY ("organisationId", "departmentId") REFERENCES "Record" ("organisationId", "id");
ALTER TABLE "Record" ADD CONSTRAINT "Record_tenant_programme_fkey"
  FOREIGN KEY ("organisationId", "programmeId") REFERENCES "Record" ("organisationId", "id");
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_tenant_member_fkey"
  FOREIGN KEY ("organisationId", "userId") REFERENCES "Membership" ("organisationId", "userId");
ALTER TABLE "RecordLink" ADD CONSTRAINT "RecordLink_no_self_reference" CHECK ("sourceId" <> "targetId");
ALTER TABLE "FinanceEntry" ADD CONSTRAINT "FinanceEntry_positive_minor" CHECK (minor > 0);
ALTER TABLE "Registration" ADD CONSTRAINT "Registration_positive_party" CHECK ("partySize" BETWEEN 1 AND 100);
CREATE UNIQUE INDEX "Approval_one_pending" ON "Approval" ("organisationId", "recordId") WHERE state = 'PENDING';
CREATE UNIQUE INDEX "Finance_invoice_number" ON "Record" ("organisationId", lower(details->>'invoiceNumber'))
  WHERE kind = 'finance' AND details->>'category' = 'Invoice' AND length(details->>'invoiceNumber') > 0;

CREATE FUNCTION "forbid_immutable_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Immutable history may not be updated or deleted';
END;
$$;
CREATE TRIGGER "Activity_immutable" BEFORE UPDATE OR DELETE ON "Activity"
FOR EACH ROW EXECUTE FUNCTION "forbid_immutable_change"();
CREATE TRIGGER "FinanceEntry_immutable" BEFORE UPDATE OR DELETE ON "FinanceEntry"
FOR EACH ROW EXECUTE FUNCTION "forbid_immutable_change"();
