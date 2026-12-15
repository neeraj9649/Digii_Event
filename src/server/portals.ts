import { z } from "zod";
import { type Actor, portalOnly } from "./auth";
import { db } from "./db";
import { HttpError } from "./errors";
import { applyTransition, log } from "./records";
import { uuid } from "@/lib/validation";

export async function portalData(actor: Actor) {
  const subjectId = portalOnly(actor);
  const kind = ({ school: "schools", speaker: "speakers", sponsor: "sponsors" } as Record<string, string>)[actor.portalKind ?? ""];
  const subject = await db.record.findFirst({ where: { organisationId: actor.orgId, id: subjectId, kind, archivedAt: null }, select: { id: true, title: true, city: true, status: true } });
  if (!subject) throw new HttpError(404, "Portal subject is unavailable.");
  const ties = { OR: [{ incoming: { some: { sourceId: subjectId } } }, { outgoing: { some: { targetId: subjectId } } }] };
  const common = { organisationId: actor.orgId, archivedAt: null, ...ties };
  const select = { id: true, kind: true, title: true, status: true, startAt: true, dueAt: true } as const;
  const rows = await db.record.findMany({ where: { ...common, OR: undefined, AND: [ties, { OR: actor.portalKind === "school" ? [
    { kind: "events", status: { in: ["school-confirmation-pending", "school-confirmed", "planning", "speaker-confirmation", "sponsorship-confirmation", "ready-for-execution", "live", "completed", "reporting-pending", "financial-settlement-pending", "closed"] } },
    { kind: "partnerships", status: { in: ["active", "renewal-due", "renewed"] } }, { kind: "support", createdBy: actor.userId },
  ] : actor.portalKind === "speaker" ? [
    { kind: "invitations", status: { not: "draft" } }, { kind: "availability", createdBy: actor.userId },
  ] : [
    { kind: "deliverables", status: "verified" }, { kind: "proposals", status: "signed" },
    { kind: "events", status: { in: ["ready-for-execution", "live", "completed", "closed"] } },
  ] }] }, select, orderBy: { updatedAt: "desc" }, take: 100 });
  return { subject, rows, kind: actor.portalKind };
}

export async function portalRequest(actor: Actor, raw: unknown) {
  const subjectId = portalOnly(actor);
  if (actor.portalKind !== "school") throw new HttpError(403, "This action is available to school representatives.");
  const input = z.object({ title: z.string().trim().min(3).max(200), description: z.string().trim().min(3).max(3000),
    category: z.enum(["Event request", "Additional workshop", "Feedback", "Support", "Other"]) }).parse(raw);
  await portalData(actor);
  return db.$transaction(async tx => {
    const record = await tx.record.create({ data: { organisationId: actor.orgId, kind: "support", status: "new", createdBy: actor.userId,
      updatedBy: actor.userId, title: input.title, description: input.description, details: { category: input.category } } });
    await tx.recordLink.create({ data: { organisationId: actor.orgId, sourceId: record.id, targetId: subjectId, relation: "school" } });
    await log(tx, actor, record.id, "portal-request-created");
    return { id: record.id };
  });
}

export async function respondSpeaker(actor: Actor, raw: unknown) {
  const speakerId = portalOnly(actor);
  if (actor.portalKind !== "speaker") throw new HttpError(403, "Speaker access is required.");
  const input = z.object({ invitation: uuid, response: z.enum(["confirmed", "declined"]) }).parse(raw);
  await db.$transaction(async tx => {
    const record = await tx.record.findFirst({ where: { id: input.invitation, organisationId: actor.orgId, kind: "invitations",
      archivedAt: null, status: "invited", outgoing: { some: { relation: "speaker", targetId: speakerId, target: { archivedAt: null } } } },
    });
    if (!record) throw new HttpError(404, "Open invitation not found.");
    await applyTransition(tx, actor, record, record.version, input.response);
  });
}

export async function portalAvailability(actor: Actor, raw: unknown) {
  const speakerId = portalOnly(actor);
  if (actor.portalKind !== "speaker") throw new HttpError(403, "Speaker access is required.");
  const input = z.object({ start: z.iso.datetime(), end: z.iso.datetime(), available: z.boolean() }).parse(raw);
  if (input.start >= input.end || Date.parse(input.start) < Date.now()) throw new HttpError(422, "Choose a future period with an end after its start.");
  await portalData(actor);
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${speakerId}, 17))::text`;
    if (!input.available) {
      const conflicts = await tx.record.count({ where: { organisationId: actor.orgId, kind: "invitations", status: "confirmed", archivedAt: null,
        startAt: { lt: new Date(input.end) }, dueAt: { gt: new Date(input.start) }, outgoing: { some: { relation: "speaker", targetId: speakerId } } } });
      if (conflicts) throw new HttpError(409, "This period overlaps a confirmed session. Contact the organiser.");
    }
    const record = await tx.record.create({ data: { organisationId: actor.orgId, kind: "availability", status: input.available ? "available" : "unavailable",
      title: input.available ? "Available period" : "Unavailable period", startAt: new Date(input.start), dueAt: new Date(input.end),
      createdBy: actor.userId, updatedBy: actor.userId } });
    await tx.recordLink.create({ data: { organisationId: actor.orgId, sourceId: record.id, targetId: speakerId, relation: "speaker" } });
    await log(tx, actor, record.id, "availability-recorded");
  });
}

export async function confirmSchoolDate(actor: Actor, raw: unknown) {
  const schoolId = portalOnly(actor);
  if (actor.portalKind !== "school") throw new HttpError(403, "School representative access is required.");
  const input = z.object({ eventId: uuid }).parse(raw);
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.eventId}, 53))::text`;
    const record = await tx.record.findFirst({ where: { id: input.eventId, organisationId: actor.orgId, kind: "events", status: "school-confirmation-pending",
      archivedAt: null, outgoing: { some: { relation: "schools", targetId: schoolId, target: { archivedAt: null } } } },
      select: { id: true, ownerId: true, version: true, status: true, title: true, startAt: true, dueAt: true },
    });
    if (!record?.startAt || !record.dueAt) throw new HttpError(404, "This proposed schedule is unavailable.");
    const request = record.startAt.toISOString() + "/" + record.dueAt.toISOString();
    const changes = { schoolId, schedule: request };
    const existing = await tx.activity.findFirst({ where: { organisationId: actor.orgId, recordId: record.id, action: "school-date-approved", changes: { equals: changes } } });
    if (!existing) await log(tx, actor, record.id, "school-date-approved", changes);
    const participating = await tx.recordLink.findMany({ where: { organisationId: actor.orgId, sourceId: record.id, relation: "schools", target: { archivedAt: null } }, select: { targetId: true } });
    const approved = await tx.activity.findMany({ where: { organisationId: actor.orgId, recordId: record.id, action: "school-date-approved",
      changes: { path: ["schedule"], equals: request } }, select: { changes: true } });
    const schools = new Set(approved.map(row => (row.changes as { schoolId?: string }).schoolId));
    if (participating.every(school => schools.has(school.targetId))) {
      const changed = await tx.record.updateMany({ where: { id: record.id, organisationId: actor.orgId, status: record.status, version: record.version },
        data: { status: "school-confirmed", version: { increment: 1 }, updatedBy: actor.userId } });
      if (!changed.count) throw new HttpError(409, "The event schedule changed. Review the new schedule and try again.");
      await log(tx, actor, record.id, "status-changed", { from: record.status, to: "school-confirmed" });
      if (record.ownerId) await tx.notification.create({ data: { organisationId: actor.orgId, userId: record.ownerId,
        title: "Schedule confirmed for " + record.title, href: "/records/events/" + record.id } });
      return { confirmed: true };
    }
    return { confirmed: false };
  });
}
