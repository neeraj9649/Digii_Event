import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createOrganisation } from "../src/server/bootstrap";
import { db } from "../src/server/db";
import { type Actor } from "../src/server/auth";
import { moduleFor } from "../src/lib/modules";
import { mergeContacts } from "../src/server/contacts";
import { attendanceAction } from "../src/server/attendance";
import { queueCommunication } from "../src/server/delivery";
import { portalData, respondSpeaker } from "../src/server/portals";
import { exportRecords, transferImport } from "../src/server/transfers";
import writeXlsxFile from "write-excel-file/node";
import { bulkRecords, createRecord, editRecord, getRecord, listRecords, transitionRecord } from "../src/server/records";
import { decideApproval, saveCustomField } from "../src/server/admin";
import { saveRule, runOneJob } from "../src/server/jobs";
import { roleDefaults } from "../src/lib/policy";
import { operateRegistration, publicRegister, verifyCertificate, withdrawRegistration } from "../src/server/events";
import { passwordHash } from "../src/server/crypto";

const database = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL).pathname : "";
const enabled = process.env.RUN_DATABASE_TESTS === "true" && database.endsWith("_test");
const describeDatabase = enabled ? describe : describe.skip;
const arbitraryPassword = "isolated-database-test-password";
let organisation: Actor;
let other: Actor;
let reviewer: Actor;

async function fixture(): Promise<Actor> {
  const slug = "test-" + randomUUID();
  const value = await createOrganisation({ slug, name: "Test organisation", email: slug + "@example.com", admin: "Test Administrator", password: arbitraryPassword });
  return { orgId: value.organisation.id, orgName: value.organisation.name, slug, timezone: "Asia/Kolkata", currency: "INR",
    demo: false, userId: value.organisation.userId, name: "Test Administrator", email: slug + "@example.com", city: null, departmentId: null, programmeId: null,
    portalKind: null, subjectId: null, roleNames: ["Organisation Admin"], grants: roleDefaults.find(role => role.key === "org-admin")!.grants };
}

describeDatabase("PostgreSQL integration", () => {
  beforeAll(async () => {
    [organisation, other] = await Promise.all([fixture(), fixture()]);
    const user = await db.user.create({ data: { name: "Second Reviewer", email: randomUUID() + "@example.com", passwordHash: await passwordHash(arbitraryPassword) } });
    await db.membership.create({ data: { organisationId: organisation.orgId, userId: user.id } });
    reviewer = { ...organisation, userId: user.id, name: user.name, email: user.email };
  });
  afterAll(async () => { await db.$disconnect(); });

  it("isolates records at both permission and foreign-key layers", async () => {
    const school = await createRecord(organisation, "schools", { title: "Tenant Private School" });
    expect((await listRecords(other, "schools", { q: school.title })).count).toBe(0);
    await expect(getRecord(other, "schools", school.id)).rejects.toMatchObject({ status: 404 });
    const contact = await createRecord(other, "contacts", { title: "Other tenant contact" });
    await expect(db.recordLink.create({ data: { organisationId: other.orgId, sourceId: contact.id, targetId: school.id, relation: "schools" } }))
      .rejects.toMatchObject({ code: "P2003" });
    const scoped = { ...reviewer, grants: [{ module: "schools", action: "view", scope: "ASSIGNED" as const }] };
    expect((await listRecords(scoped, "schools", { q: school.title })).count).toBe(0);
  });

  it("handles duplicate submissions and stale concurrent edits", async () => {
    const input = { title: "Idempotent School", city: "Pune" };
    const [one, two] = await Promise.all([createRecord(organisation, "schools", input, "same-transaction-key"),
      createRecord(organisation, "schools", input, "same-transaction-key")]);
    expect(one.id).toBe(two.id);
    await expect(createRecord(organisation, "schools", input)).rejects.toMatchObject({ code: "P2002" });
    const outcomes = await Promise.allSettled([
      editRecord(organisation, "schools", one.id, one.version, { ...input, description: "First" }),
      editRecord(organisation, "schools", one.id, one.version, { ...input, description: "Second" }),
    ]);
    expect(outcomes.filter(outcome => outcome.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.find(outcome => outcome.status === "rejected")).toMatchObject({ reason: { status: 409 } });
  });

  it("posts precise financial records after independent approval and locks the ledger", async () => {
    const row = await createRecord(organisation, "finance", { title: "Event print expense", amount: "101.13", details: { category: "Expense", account: "Operating" } });
    await transitionRecord(organisation, "finance", row.id, row.version, "submitted");
    const submitted = await getRecord(organisation, "finance", row.id);
    await transitionRecord(organisation, "finance", row.id, submitted.version, "approved");
    const approval = await db.approval.findFirstOrThrow({ where: { organisationId: organisation.orgId, recordId: row.id, state: "PENDING" } });
    await expect(decideApproval(organisation, approval.id, { decision: "APPROVED" })).rejects.toMatchObject({ status: 403 });
    await decideApproval(reviewer, approval.id, { decision: "APPROVED" });
    const approved = await getRecord(reviewer, "finance", row.id);
    await expect(editRecord(reviewer, "finance", row.id, approved.version, { title: "New amount", amount: "111" })).rejects.toMatchObject({ status: 409 });
    await transitionRecord(reviewer, "finance", row.id, approved.version, "posted");
    const entry = await db.financeEntry.findUniqueOrThrow({ where: { organisationId_recordId: { organisationId: reviewer.orgId, recordId: row.id } } });
    expect(entry.minor).toBe(10113n);
    await expect(db.financeEntry.update({ where: { organisationId_recordId: { organisationId: reviewer.orgId, recordId: row.id } }, data: { minor: 1n } })).rejects.toThrow();
  });

  it("generates event plans, handles concurrent capacity, and issues and revokes certificates", async () => {
    const now = Date.now();
    const row = await createRecord(organisation, "events", { title: "Capacity test", startAt: new Date(now + 86_400_000).toISOString(),
      dueAt: new Date(now + 90_000_000).toISOString(), details: { capacity: 2, registrationOpen: true, requireApproval: false } });
    expect(await db.recordLink.count({ where: { organisationId: organisation.orgId, targetId: row.id } })).toBe(20);
    const event = await db.eventData.findUniqueOrThrow({ where: { organisationId_recordId: { organisationId: organisation.orgId, recordId: row.id } } });
    const firstStage = moduleFor("events")!.stages.find(stage => stage.key === "school-confirmed")!;
    await db.record.update({ where: { id: row.id }, data: { status: firstStage.key } });
    const results = await Promise.all([
      publicRegister(event.publicKey, { label: "First group", size: 2, authorised: true }, "replayable-group-1"),
      publicRegister(event.publicKey, { label: "Second group", size: 2, authorised: true }),
    ]);
    expect(results.map(result => result.status).sort()).toEqual(["CONFIRMED", "WAITLISTED"]);
    expect(await publicRegister(event.publicKey, { label: "First group", size: 2, authorised: true }, "replayable-group-1")).toEqual(results[0]);
    await expect(withdrawRegistration(results[0].reference)).rejects.toMatchObject({ status: 404 });
    const reference = results.find(result => result.status === "CONFIRMED")!.reference;
    await db.record.update({ where: { id: row.id }, data: { status: "live" } });
    await operateRegistration(organisation, row.id, { reference, action: "check-in" });
    await operateRegistration(organisation, row.id, { reference, action: "check-in" });
    await db.record.update({ where: { id: row.id }, data: { status: "completed" } });
    const certificate = await operateRegistration(organisation, row.id, { reference, action: "certificate" });
    expect(await verifyCertificate(certificate.verificationKey!)).toHaveProperty("valid", true);
    await operateRegistration(organisation, row.id, { reference, action: "revoke-certificate" });
    await expect(verifyCertificate(certificate.verificationKey!)).rejects.toMatchObject({ status: 404 });
  });

  it("executes durable automation with transactional deduplication", async () => {
    await saveRule(organisation, { title: "Follow-up review", kind: "schools", trigger: "created", action: "task", status: null,
      delayMinutes: 0, active: true, targetUserId: organisation.userId });
    const school = await createRecord(organisation, "schools", { title: "Automation School" });
    const outcomes = await Promise.all([runOneJob(), runOneJob()]);
    expect(outcomes).toContain(true);
    for (let attempt = 0; attempt < 15 && await runOneJob(); attempt++) {
      // Drain due reminders from preceding tests before checking the automation effect.
    }
    expect(await db.recordLink.count({ where: { organisationId: organisation.orgId, targetId: school.id, relation: "automation-source" } })).toBe(1);
  });

  it("rolls back a bulk action when any record version is stale", async () => {
    const one = await createRecord(organisation, "schools", { title: "Bulk first" });
    const two = await createRecord(organisation, "schools", { title: "Bulk second" });
    const records = [one, { ...two, version: two.version + 10 }].map(item => ({ id: item.id, version: item.version }));
    await expect(bulkRecords(organisation, "schools", { action: "transition", target: "interested", records })).rejects.toMatchObject({ status: 409 });
    expect((await getRecord(organisation, "schools", one.id)).status).toBe("identified");
  });

  it("retains times in self attendance and requires a second actor for corrections", async () => {
    const account = { ...reviewer, grants: [
      { module: "attendance", action: "create", scope: "ASSIGNED" as const },
      { module: "attendance", action: "edit", scope: "ASSIGNED" as const },
      { module: "attendance", action: "view", scope: "ASSIGNED" as const },
    ] };
    expect(await attendanceAction(account, { action: "in", mode: "Field visit" })).toMatchObject({ status: "checked-in" });
    await expect(attendanceAction(account, { action: "in" })).rejects.toMatchObject({ status: 409 });
    expect(await attendanceAction(account, { action: "out" })).toMatchObject({ status: "checked-out" });
    const checkIn = await db.record.findFirstOrThrow({ where: { organisationId: organisation.orgId, kind: "attendance", ownerId: account.userId } });
    const correctedIn = new Date(Date.now() - 3_600_000).toISOString();
    const correctedOut = new Date(Date.now() - 1_000).toISOString();
    const edit = await editRecord(account, "attendance", checkIn.id, checkIn.version, { title: checkIn.title,
      startAt: correctedIn, dueAt: correctedOut, details: { correction: "Approved offsite attendance", correctedIn, correctedOut },
    });
    expect(edit.startAt).toEqual(checkIn.startAt);
    await transitionRecord(account, "attendance", edit.id, edit.version, "correction-requested");
    const requested = await getRecord(account, "attendance", edit.id);
    await transitionRecord(account, "attendance", edit.id, requested.version, "corrected");
    const approval = await db.approval.findFirstOrThrow({ where: { organisationId: organisation.orgId, recordId: checkIn.id, state: "PENDING" } });
    await decideApproval(organisation, approval.id, { decision: "APPROVED" });
    expect((await getRecord(organisation, "attendance", checkIn.id)).startAt?.toISOString()).toBe(correctedIn);
  });

  it("exports a real workbook and previews and commits a bounded workbook import", async () => {
    const title = "Workbook School " + randomUUID().slice(0, 6);
    const bytes = await writeXlsxFile([[{ value: "School name", type: String }, { value: "city", type: String }],
      [{ value: title, type: String }, { value: "Pune", type: String }]]).toBuffer();
    const request = () => {
      const data = new FormData();
      data.append("file", new File([Uint8Array.from(bytes)], "schools.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      data.append("mapping", JSON.stringify({ "School name": "title" }));
      return new Request("http://localhost/api/records/schools/import/preview", {
        method: "POST", body: data, headers: { "Content-Length": String(bytes.length + 1000) },
      });
    };
    expect(await transferImport(organisation, "schools", request(), false)).toMatchObject([{ title, result: "Ready to import" }]);
    expect(await transferImport(organisation, "schools", request(), true)).toMatchObject([{ title, result: "Imported" }]);
    expect(await transferImport(organisation, "schools", request(), false)).toMatchObject([{ title, result: "Duplicate record." }]);
    const exportResult = await exportRecords(organisation, "schools", { q: title }, "xlsx");
    expect(Buffer.from(await exportResult.arrayBuffer()).subarray(0, 2).toString()).toBe("PK");
  });

  it("keeps an unconfigured communication unsent", async () => {
    const row = await createRecord(organisation, "communications", { title: "Unconfigured email", details: { channel: "Email" } });
    await db.record.update({ where: { id: row.id }, data: { status: "approved" } });
    const original = process.env.SMTP_URL;
    delete process.env.SMTP_URL;
    try {
      await expect(queueCommunication(organisation, row.id)).rejects.toMatchObject({ status: 503 });
      expect(await db.communication.count({ where: { organisationId: organisation.orgId, recordId: row.id } })).toBe(0);
    } finally {
      if (original) process.env.SMTP_URL = original;
    }
  });

  it("restricts school portal records and actions to the assigned school", async () => {
    const one = await createRecord(organisation, "schools", { title: "Portal School One" });
    const two = await createRecord(organisation, "schools", { title: "Portal School Two" });
    const event = await createRecord(organisation, "events", { title: "School One Event", startAt: new Date(Date.now() + 100_000).toISOString(),
      dueAt: new Date(Date.now() + 200_000).toISOString(), links: { schools: [one.id] } });
    await db.record.update({ where: { id: event.id }, data: { status: "school-confirmed" } });
    const portal = { ...reviewer, portalKind: "school", subjectId: two.id, grants: [{ module: "*", action: "view", scope: "ORGANISATION" as const }] };
    expect((await portalData(portal)).rows.map(row => row.id)).not.toContain(event.id);
    expect((await portalData({ ...portal, subjectId: one.id })).rows.map(row => row.id)).toContain(event.id);
    await expect(getRecord(portal, "schools", one.id)).rejects.toMatchObject({ status: 403 });
    await expect(respondSpeaker(portal, { invitation: event.id, response: "confirmed" })).rejects.toMatchObject({ status: 403 });
  });


  it("keeps custom fields and their values in the configured organisation", async () => {
    await saveCustomField(organisation, "schools", { key: "custom-club", label: "Innovation club", type: "text" });
    const details = { "custom-club": "Robotics" };
    const school = await createRecord(organisation, "schools", { title: "Custom School", details });
    expect(school.details).toMatchObject(details);
    await expect(createRecord(other, "schools", { title: "Different organisation", details })).rejects.toThrow();
    const updated = await editRecord(organisation, "schools", school.id, school.version, { title: "Custom School Updated" });
    expect(updated.details).toMatchObject(details);
  });

  it("merges duplicate contacts without transferring their messaging consent", async () => {
    const source = await createRecord(organisation, "contacts", { title: "Duplicate Contact", details: { email: "source@merge.example", emailConsent: true } });
    const target = await createRecord(organisation, "contacts", { title: "Canonical Contact", details: { email: "target@merge.example" } });
    const mail = await createRecord(organisation, "communications", { title: "Contact call history", links: { contact: [source.id] } });
    await mergeContacts(organisation, target.id, { sourceId: source.id, targetVersion: target.version });
    await expect(getRecord(organisation, "contacts", source.id)).rejects.toMatchObject({ status: 404 });
    const survivor = await getRecord(organisation, "contacts", target.id);
    expect(survivor.details).toEqual({ email: "target@merge.example" });
    expect(await db.recordLink.count({ where: { organisationId: organisation.orgId, sourceId: mail.id, targetId: target.id } })).toBe(1);
  });

});
