import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "./db";
import { type Actor, allow } from "./auth";
import { HttpError } from "./errors";
import { getModule, getRecord, log } from "./records";
import { stateKey, uuid } from "@/lib/validation";
import { deliver } from "./delivery";
import type { Job } from "@/generated/prisma/client";

const ruleInput = z.object({
  title: z.string().trim().min(2).max(160), kind: stateKey, trigger: z.enum(["created", "status-changed"]),
  status: stateKey.nullable().default(null), action: z.enum(["task", "notify", "assign"]),
  delayMinutes: z.number().int().min(0).max(525600), targetUserId: uuid.nullable(), active: z.boolean(),
});
export async function saveRule(actor: Actor, raw: unknown, id?: string) {
  allow(actor, "automation", "manage");
  const input = ruleInput.parse(raw);
  getModule(input.kind);
  if (input.status && !await db.stage.findUnique({ where: { organisationId_kind_key: { organisationId: actor.orgId, kind: input.kind, key: input.status } } })) throw new HttpError(422, "Choose a stage for this module.");
  if (input.targetUserId) {
    const recipient = await db.membership.findUnique({ where: { organisationId_userId: { organisationId: actor.orgId, userId: input.targetUserId } } });
    if (!recipient?.active || recipient.portalKind) throw new HttpError(422, "Choose an active staff recipient.");
  }
  if (input.action === "assign" && !input.targetUserId) throw new HttpError(422, "Select an assignee for this rule.");
  return db.$transaction(async tx => {
    if (id) {
      const changed = await tx.automationRule.updateMany({ where: { organisationId: actor.orgId, id }, data: input });
      if (!changed.count) throw new HttpError(404, "Automation rule not found.");
    }
    const rule = id ? await tx.automationRule.findUniqueOrThrow({ where: { id } }) : await tx.automationRule.create({ data: { ...input, organisationId: actor.orgId } });
    await log(tx, actor, null, "automation-configured", { id: rule.id }, true);
    return rule;
  });
}

export async function jobOverview(actor: Actor) {
  allow(actor, "automation", "view");
  return Promise.all([
    db.automationRule.findMany({ where: { organisationId: actor.orgId }, orderBy: { createdAt: "desc" }, take: 100 }),
    db.job.findMany({ where: { organisationId: actor.orgId }, select: { id: true, type: true, attempts: true, state: true, runAt: true, lastError: true }, orderBy: { createdAt: "desc" }, take: 100 }),
  ]);
}

export async function retryJob(actor: Actor, id: string) {
  allow(actor, "automation", "manage");
  await db.$transaction(async tx => {
    const update = await tx.job.updateMany({ where: { id, organisationId: actor.orgId, state: "FAILED" }, data: { state: "PENDING", attempts: 0, runAt: new Date(), lastError: null } });
    if (!update.count) throw new HttpError(409, "Only failed jobs can be retried.");
    await log(tx, actor, null, "job-retried", { id }, true);
  });
}

async function claim() {
  const lease = randomUUID();
  return db.$queryRaw<Job[]>`
    UPDATE "Job" j SET state = 'RUNNING', "attempts" = j."attempts" + 1,
      "leasedUntil" = NOW() + INTERVAL '90 seconds', "leaseToken" = ${lease}::uuid, "updatedAt" = NOW()
    WHERE j.id = (
      SELECT id FROM "Job" WHERE
        (state = 'PENDING' AND "runAt" <= NOW()) OR (state = 'RUNNING' AND "leasedUntil" <= NOW())
      ORDER BY "runAt" ASC, id ASC FOR UPDATE SKIP LOCKED LIMIT 1
    ) RETURNING j.*
  `;
}

async function executeAutomation(job: Job) {
  const payload = z.object({ ruleId: uuid, recordId: uuid, actorId: uuid }).parse(job.payload);
  await db.$transaction(async tx => {
    const jobChanged = await tx.job.updateMany({ where: { id: job.id, leaseToken: job.leaseToken, state: "RUNNING" }, data: {
      state: "SUCCEEDED", leaseToken: null, leasedUntil: null, lastError: null,
    } });
    if (!jobChanged.count) return;
    const [rule, record] = await Promise.all([
      tx.automationRule.findFirst({ where: { organisationId: job.organisationId, id: payload.ruleId, active: true } }),
      tx.record.findFirst({ where: { organisationId: job.organisationId, id: payload.recordId, archivedAt: null } }),
    ]);
    if (!rule || !record || rule.kind !== record.kind || (rule.status && rule.status !== record.status)) return;
    const userId = rule.targetUserId ?? record.ownerId ?? payload.actorId;
    const member = await tx.membership.findUnique({ where: { organisationId_userId: { organisationId: job.organisationId, userId } } });
    if (!member?.active || member.portalKind) return;
    if (rule.action === "notify") {
      await tx.notification.create({ data: { organisationId: job.organisationId, userId, title: rule.title, href: "/records/" + record.kind + "/" + record.id } });
    } else if (rule.action === "assign") {
      await tx.record.update({ where: { id: record.id }, data: { ownerId: userId, version: { increment: 1 } } });
    } else {
      const task = await tx.record.create({ data: {
        organisationId: job.organisationId, title: rule.title, kind: "tasks", status: "backlog", ownerId: userId,
        createdBy: payload.actorId, updatedBy: payload.actorId, dueAt: record.dueAt,
      } });
      await tx.recordLink.create({ data: { organisationId: job.organisationId, sourceId: task.id, targetId: record.id, relation: "automation-source" } });
    }
    await tx.activity.create({ data: { organisationId: job.organisationId, recordId: record.id, action: "automation-executed", changes: { ruleId: rule.id } } });
  });
}

async function executeReminder(job: Job) {
  const payload = z.object({ recordId: uuid, ownerId: uuid, deadline: z.iso.datetime() }).parse(job.payload);
  await db.$transaction(async tx => {
    const completed = await tx.job.updateMany({ where: { id: job.id, leaseToken: job.leaseToken, state: "RUNNING" }, data: {
      state: "SUCCEEDED", leaseToken: null, leasedUntil: null, lastError: null,
    } });
    if (!completed.count) return;
    const record = await tx.record.findFirst({ where: { organisationId: job.organisationId, id: payload.recordId, archivedAt: null, ownerId: payload.ownerId } });
    if (!record || ["completed", "closed", "cancelled", "lost", "posted", "voided", "rejected", "withdrawn"].includes(record.status)) return;
    const deadline = record.kind === "events" ? record.startAt : record.dueAt;
    if (deadline?.toISOString() !== payload.deadline) return;
    const member = await tx.membership.findUnique({ where: { organisationId_userId: { organisationId: job.organisationId, userId: payload.ownerId } } });
    if (!member?.active || member.portalKind) return;
    await tx.notification.create({ data: { organisationId: job.organisationId, userId: payload.ownerId,
      title: "Upcoming deadline for " + record.title, href: "/records/" + record.kind + "/" + record.id } });
  });
}

export async function runOneJob() {
  const [job] = await claim();
  if (!job) return false;
  try {
    if (job.type === "automation") await executeAutomation(job);
    else if (job.type === "reminder") await executeReminder(job);
    else if (job.type === "deliver") {
      const data = z.object({ recordId: uuid }).parse(job.payload);
      await deliver(job.organisationId, data.recordId);
      await db.job.updateMany({ where: { id: job.id, leaseToken: job.leaseToken }, data: { state: "SUCCEEDED", leasedUntil: null, leaseToken: null, lastError: null } });
    } else throw new Error("Unknown job type.");
  } catch (error) {
    const failed = job.attempts >= job.maxAttempts;
    const lastError = error instanceof Error && error.message === "Provider is unconfigured." ? error.message : "Execution failed. Inspect the worker event log.";
    await db.job.updateMany({ where: { id: job.id, leaseToken: job.leaseToken }, data: {
      state: failed ? "FAILED" : "PENDING", lastError,
      runAt: new Date(Date.now() + Math.min(3_600_000, 1000 * 2 ** job.attempts)), leasedUntil: null, leaseToken: null,
    } });
    console.error(JSON.stringify({ event: "job_failed", id: job.id, type: job.type, attempts: job.attempts, terminal: failed }));
  }
  return true;
}

export async function notificationList(actor: Actor) {
  return db.notification.findMany({ where: { organisationId: actor.orgId, userId: actor.userId }, orderBy: { createdAt: "desc" }, take: 60 });
}

export async function readNotifications(actor: Actor, id?: string) {
  const result = await db.notification.updateMany({ where: { id, organisationId: actor.orgId, userId: actor.userId, readAt: null }, data: { readAt: new Date() } });
  return result.count;
}

export async function saveView(actor: Actor, kind: string, name: string, query: object) {
  getModule(kind);
  allow(actor, kind, "view");
  const parsed = (await import("@/lib/validation")).listingQuery.parse(query);
  return db.savedView.upsert({ where: { organisationId_userId_kind_name: { organisationId: actor.orgId, userId: actor.userId, kind, name } },
    create: { organisationId: actor.orgId, userId: actor.userId, kind, name, query: parsed },
    update: { query: parsed } });
}

export async function ownerReminder(actor: Actor, kind: string, id: string) {
  const record = await getRecord(actor, kind, id, "edit");
  if (!record.ownerId) throw new HttpError(422, "Assign an owner before sending a reminder.");
  return db.notification.create({ data: { organisationId: actor.orgId, userId: record.ownerId, title: "Follow up on " + record.title, href: "/records/" + kind + "/" + id } });
}
