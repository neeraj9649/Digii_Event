import { z } from "zod";
import { Prisma, type Record as WorkRecord } from "@/generated/prisma/client";
import { transitionChoices } from "@/lib/workflows";
import { calendarYear, leaveDays } from "@/lib/leave";
import { EVENT_TEMPLATE, moduleFor, modules, type Module } from "@/lib/modules";
import { decimalAmount, listingQuery, minorUnits, recordInput, validateDetails, type ParsedRecord } from "@/lib/validation";
import { type Actor, allow, can, recordScope, writableScope } from "./auth";
import { hash } from "./crypto";
import { db } from "./db";
import { configuredModule } from "./custom-fields";
import { HttpError } from "./errors";

type Tx = Prisma.TransactionClient;
const excludedRenewalStates = ["closed", "cancelled", "completed", "lost", "posted", "voided", "rejected", "withdrawn"];
const finalFinance = new Set(["approved", "posted", "voided"]);
const usableState = (status: string) => !["completed", "closed", "cancelled", "archived"].includes(status);
const pageSize = 25;

export function getModule(kind: string) {
  const entry = moduleFor(kind);
  if (!entry) throw new HttpError(404, "This workspace does not exist.");
  return entry;
}

export const serialise = (record: WorkRecord) => ({
  ...record, amountMinor: record.amountMinor?.toString() ?? null,
  amount: record.amountMinor === null ? null : decimalAmount(record.amountMinor),
  startAt: record.startAt?.toISOString() ?? null, dueAt: record.dueAt?.toISOString() ?? null,
  createdAt: record.createdAt.toISOString(), updatedAt: record.updatedAt.toISOString(), archivedAt: record.archivedAt?.toISOString() ?? null,
});
export type RecordDTO = ReturnType<typeof serialise>;

export async function stageOptions(orgId: string, kind: string) {
  return db.stage.findMany({ where: { organisationId: orgId, kind, active: true }, orderBy: [{ position: "asc" }, { key: "asc" }], select: { key: true, label: true } });
}

export function listFilter(actor: Actor, kind: string, raw: unknown, action: "view" | "export" = "view") {
  const filter = listingQuery.parse(raw);
  const terms: Prisma.RecordWhereInput[] = [recordScope(actor, kind, "view")];
  if (action !== "view") terms.push(recordScope(actor, kind, action));
  if (filter.q) terms.push({ OR: [
    { title: { contains: filter.q, mode: "insensitive" } }, { city: { contains: filter.q, mode: "insensitive" } },
    { description: { contains: filter.q, mode: "insensitive" } },
  ] });
  if (filter.status) terms.push({ status: filter.status });
  if (filter.city) terms.push({ city: { equals: filter.city, mode: "insensitive" } });
  if (filter.assigned === "me") terms.push({ OR: [{ ownerId: actor.userId }, { assignments: { some: { userId: actor.userId } } }] });
  if (filter.slice === "upcoming") terms.push({ startAt: { gte: new Date() }, status: { notIn: ["cancelled", "closed", "completed", "postponed"] } });
  if (filter.slice === "pending") terms.push({ status: { notIn: ["completed", "cancelled", "closed"] } });
  if (filter.slice === "overdue") terms.push({ dueAt: { lt: new Date() }, status: { notIn: ["completed", "cancelled", "closed"] } });
  if (filter.relationId) terms.push({ OR: [{ outgoing: { some: { targetId: filter.relationId } } }, { incoming: { some: { sourceId: filter.relationId } } }] });
  return { filter, where: { AND: terms } };
}

export async function listRecords(actor: Actor, kind: string, raw: unknown) {
  const definition = getModule(kind);
  allow(actor, kind, "view");
  const { filter, where } = listFilter(actor, kind, raw);
  const [records, count, stages] = await Promise.all([
    db.record.findMany({ where, skip: (filter.page - 1) * pageSize, take: pageSize, orderBy: [{ [filter.sort]: filter.order }, { id: "asc" }] }),
    db.record.count({ where }), stageOptions(actor.orgId, kind),
  ]);
  return { module: definition, filter, records: records.map(serialise), count, pageSize, stages };
}

export async function getRecord(actor: Actor, kind: string, id: string, action: "view" | "edit" | "delete" | "assign" | "approve" | "reject" = "view", tx: Tx = db) {
  getModule(kind);
  allow(actor, kind, action);
  if (action !== "view") allow(actor, kind, "view");
  const record = await tx.record.findFirst({ where: { id, AND: [recordScope(actor, kind), recordScope(actor, kind, action)] } });
  if (!record) throw new HttpError(404, "Record not found.");
  return record;
}

export async function recordDetail(actor: Actor, kind: string, id: string) {
  const row = await getRecord(actor, kind, id);
  const scope = { OR: allViewScopes(actor) };
  const [outgoing, incoming, activity, approvals, eventData, document, assignments] = await Promise.all([
    db.recordLink.findMany({ where: { organisationId: actor.orgId, sourceId: id, target: scope }, include: { target: { select: { id: true, kind: true, title: true, status: true } } }, take: 100 }),
    db.recordLink.findMany({ where: { organisationId: actor.orgId, targetId: id, source: scope }, include: { source: { select: { id: true, kind: true, title: true, status: true } } }, take: 100 }),
    db.activity.findMany({ where: { organisationId: actor.orgId, recordId: id, security: false }, orderBy: { occurredAt: "desc" }, take: 50 }),
    db.approval.findMany({ where: { organisationId: actor.orgId, recordId: id }, orderBy: { requestedAt: "desc" }, take: 15 }),
    kind === "events" ? db.eventData.findUnique({ where: { organisationId_recordId: { organisationId: actor.orgId, recordId: id } } }) : null,
    kind === "documents" ? db.documentVersion.findMany({ where: { organisationId: actor.orgId, recordId: id }, select: { number: true, fileName: true, size: true, createdAt: true }, orderBy: { number: "desc" } }) : [],
    db.assignment.findMany({ where: { organisationId: actor.orgId, recordId: id }, select: { userId: true } }),
  ]);
  return {
    record: serialise(row), outgoing: outgoing.map(link => ({ relation: link.relation, ...link.target })),
    incoming: incoming.map(link => ({ relation: link.relation, ...link.source })), activity, approvals, eventData, document,
    assignees: assignments.map(assignment => assignment.userId),
  };
}


export const allViewScopes = (actor: Actor) =>
  modules.filter(module => can(actor, module.kind, "view")).map(module => recordScope(actor, module.kind));

export async function recordSearch(actor: Actor, q: string, kind?: string) {
  const scope = kind ? [recordScope(actor, getModule(kind).kind)] : allViewScopes(actor);
  const terms: Prisma.RecordWhereInput[] = [{ OR: scope }];
  if (q) terms.push({ OR: [{ title: { contains: q, mode: "insensitive" } }, { city: { contains: q, mode: "insensitive" } }] });
  const values = await db.record.findMany({
    where: { AND: terms }, select: { id: true, title: true, kind: true, status: true }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 20,
  });
  return values;
}

export async function log(tx: Tx, actor: Actor, id: string | null, action: string, changes: Prisma.InputJsonValue = {}, security = false) {
  await tx.activity.create({ data: { organisationId: actor.orgId, actorId: actor.userId, recordId: id, action, changes, security } });
}

async function assertMember(tx: Tx, actor: Actor, ids: string[]) {
  const unique = [...new Set(ids)];
  if (!unique.length) return;
  const count = await tx.membership.count({ where: { organisationId: actor.orgId, userId: { in: unique }, active: true, portalKind: null, user: { active: true } } });
  if (count !== unique.length) throw new HttpError(422, "Select active organisation members.");
}

async function checkLinks(tx: Tx, actor: Actor, module: Module, params: ParsedRecord["links"], self?: string) {
  type ValidatedLink = { relation: string; targetId: string; kind: string };
  const all: ValidatedLink[] = [];
  for (const key of Object.keys(params)) {
    if (!module.links.some(link => link.key === key)) throw new HttpError(422, "This link is not supported.");
  }
  for (const definition of module.links) {
    const ids = [...new Set(params[definition.key] ?? [])];
    const prior = self && definition.required && !ids.length && !Object.hasOwn(params, definition.key) ? await tx.recordLink.findFirst({ where: {
      organisationId: actor.orgId, sourceId: self, relation: definition.key, target: { archivedAt: null },
    }, select: { targetId: true } }) : null;
    if ((definition.required && !ids.length && !prior) || (!definition.multiple && ids.length > 1)) {
      throw new HttpError(422, "Select " + definition.label.toLowerCase() + ".");
    }
    if (!ids.length) continue;
    if (self && ids.includes(self)) throw new HttpError(422, "A record cannot link to itself.");
    const count = await tx.record.count({ where: { ...recordScope(actor, definition.kind), id: { in: ids } } });
    if (count !== ids.length) throw new HttpError(422, "A selected relationship is not available.");
    all.push(...ids.map(targetId => ({ relation: definition.key, targetId, kind: definition.kind })));
  }
  return all;
}

async function buildData(tx: Tx, actor: Actor, module: Module, raw: unknown, current?: WorkRecord) {
  const input = recordInput.parse(raw);
  const details = validateDetails(module, input.details);
  if (current) {
    const stored = current.details as Record<string, string | number | boolean>;
    for (const field of module.fields.filter(item => item.key.startsWith("custom-"))) {
      if (!Object.hasOwn(input.details, field.key) && Object.hasOwn(stored, field.key)) details[field.key] = stored[field.key];
    }
  }
  if (module.kind === "documents") details.confidential = details.confidential === true;
  const links = await checkLinks(tx, actor, module, input.links, current?.id);
  const originalOwner = current ? current.ownerId : actor.userId;
  const ownerId = input.ownerId !== undefined ? input.ownerId : originalOwner;
  const city = module.city ? (input.city ?? null) : (current?.city ?? actor.city);
  const programmeId = input.programmeId !== undefined ? input.programmeId : (links.find(link => link.kind === "programmes")?.targetId ?? current?.programmeId ?? actor.programmeId);
  const departmentId = input.departmentId !== undefined ? input.departmentId : (links.find(link => link.kind === "departments")?.targetId ?? current?.departmentId ?? actor.departmentId);
  if ((ownerId !== originalOwner || input.assignees !== undefined) &&
      !can(actor, module.kind, "assign")) throw new HttpError(403, "You cannot change record assignments.");
  if (current && (ownerId !== current.ownerId || input.assignees !== undefined)) await getRecord(actor, module.kind, current.id, "assign", tx);
  await assertMember(tx, actor, [...(input.assignees ?? []), ...(ownerId && ownerId !== current?.ownerId ? [ownerId] : [])]);
  if (input.programmeId) await getRecord(actor, "programmes", input.programmeId, "view", tx);
  if (input.departmentId) await getRecord(actor, "departments", input.departmentId, "view", tx);
  if (module.kind === "communications") {
    const templateId = links.find(link => link.relation === "template")?.targetId;
    if (templateId) {
      const template = await tx.record.findFirst({ where: { id: templateId, organisationId: actor.orgId, kind: "communication-templates", status: "active", archivedAt: null } });
      if (!template) throw new HttpError(422, "Select an active communication template.");
      const templateFields = template.details as { body?: string; providerTemplate?: string; language?: string };
      if (!details.body && templateFields.body) details.body = templateFields.body;
      if (!details.templateName && templateFields.providerTemplate) details.templateName = templateFields.providerTemplate;
      if (!details.language && templateFields.language) details.language = templateFields.language;
    }
  }
  const sourceTitle = input.title.toLowerCase().normalize("NFKC").replace(/\s+/g, " ");
  const uniqueKey = module.unique === "title" ? sourceTitle + "|" + (city ?? "").toLowerCase() :
    module.unique === "email" && typeof details.email === "string" ? details.email.toLowerCase() : null;
  const startAt = input.startAt && module.schedule ? new Date(input.startAt) : null;
  const dueAt = input.dueAt && module.deadline ? new Date(input.dueAt) : null;
  if (startAt && dueAt && dueAt < startAt) throw new HttpError(422, "The end date must follow the start date.");
  if (module.kind === "attendance" && !startAt) throw new HttpError(422, "Enter a check-in time.");
  if (module.kind === "leave" && (!startAt || !dueAt)) throw new HttpError(422, "Enter the leave period.");
  if (module.kind === "events" && (!startAt || !dueAt || dueAt <= startAt)) throw new HttpError(422, "An event needs valid start and end times.");
  const amountMinor = input.amount && module.money ? minorUnits(input.amount) : null;
  return { input, links, data: { title: input.title, description: input.description, details, uniqueKey: current?.kind === "attendance" ? current.uniqueKey : uniqueKey, city,
    ownerId, programmeId, departmentId, startAt, dueAt, amountMinor, currency: amountMinor === null ? null : actor.currency,
    updatedBy: actor.userId,
  } };
}

async function updateRelations(tx: Tx, actor: Actor, recordId: string, links: { relation: string; targetId: string }[], assignees?: string[], editableLinks?: string[]) {
  const base = { organisationId: actor.orgId, sourceId: recordId };
  if (editableLinks?.length) await tx.recordLink.deleteMany({ where: { ...base, relation: { in: editableLinks }, target: { OR: allViewScopes(actor) } } });
  if (links.length) await tx.recordLink.createMany({ data: links.map(link => ({ ...base, relation: link.relation, targetId: link.targetId })), skipDuplicates: true });
  if (assignees !== undefined) {
    await tx.assignment.deleteMany({ where: { organisationId: actor.orgId, recordId } });
    if (assignees.length) await tx.assignment.createMany({
      data: [...new Set(assignees)].map(userId => ({ organisationId: actor.orgId, recordId, userId })), skipDuplicates: true,
    });
  }
}

async function eventSettings(tx: Tx, record: WorkRecord, details: ParsedRecord["details"]) {
  const values = {
    registrationOpen: details.registrationOpen === true, requireApproval: details.requireApproval !== false,
    capacity: Number(details.capacity ?? 0), actualStudents: Number(details.actualStudents ?? 0),
    registrationUntil: typeof details.registrationUntil === "string" ? new Date(details.registrationUntil) : null,
  };
  await tx.eventData.upsert({ where: { organisationId_recordId: { organisationId: record.organisationId, recordId: record.id } },
    create: { organisationId: record.organisationId, recordId: record.id, ...values }, update: values });
}

async function scheduleReminder(tx: Tx, actor: Actor, record: WorkRecord) {
  const deadline = record.kind === "events" ? record.startAt : record.dueAt;
  const offsets: Record<string, number> = { events: 7, schools: 1, tasks: 1, partnerships: 30, finance: 3, meetings: 1, leave: 1 };
  const offset = offsets[record.kind];
  if (!deadline || !record.ownerId || !offset || deadline.getTime() <= Date.now()) return;
  const when = new Date(Math.max(Date.now(), deadline.getTime() - offset * 86_400_000));
  await tx.job.createMany({ data: [{
    organisationId: actor.orgId, type: "reminder", dedupeKey: ["reminder", record.id, deadline.toISOString(), record.ownerId].join(":"),
    runAt: when, payload: { recordId: record.id, deadline: deadline.toISOString(), ownerId: record.ownerId },
  }], skipDuplicates: true });
}

async function automationEvents(tx: Tx, actor: Actor, record: WorkRecord, trigger: string) {
  const rules = await tx.automationRule.findMany({ where: {
    organisationId: actor.orgId, kind: record.kind, trigger, active: true, OR: [{ status: null }, { status: record.status }],
  }, take: 100 });
  if (rules.length) await tx.job.createMany({ data: rules.map(rule => ({
    organisationId: actor.orgId, type: "automation", dedupeKey: ["rule", rule.id, record.id, record.version].join(":"),
    runAt: new Date(Date.now() + rule.delayMinutes * 60_000),
    payload: { ruleId: rule.id, recordId: record.id, actorId: actor.userId },
  })), skipDuplicates: true });
}

export async function linkedChild(tx: Tx, actor: Actor, parent: WorkRecord, kind: string, title: string, relation: string, dueAt: Date | null = null) {
  const definition = getModule(kind);
  const child = await tx.record.create({ data: {
    organisationId: actor.orgId, kind, title: title.slice(0, 200), status: definition.stages[0].key, ownerId: parent.ownerId,
    createdBy: actor.userId, updatedBy: actor.userId, programmeId: parent.programmeId, departmentId: parent.departmentId, city: parent.city, dueAt,
  } });
  await tx.recordLink.create({ data: { organisationId: actor.orgId, sourceId: child.id, targetId: parent.id, relation } });
  await log(tx, actor, child.id, "generated", { source: parent.kind });
  return child;
}

async function planEvent(tx: Tx, actor: Actor, record: WorkRecord, templateId?: string) {
  const template = templateId ? await tx.record.findUnique({ where: { id: templateId }, select: { details: true } }) : null;
  const raw = template?.details as { steps?: string } | null;
  const steps: (readonly [number, string])[] = raw?.steps ? raw.steps.split("\n").filter(line => line.trim()).map(line => {
    const match = /^(-?\d{1,3})\s+(.+)$/.exec(line.trim());
    if (!match) throw new HttpError(422, "The event template has an invalid offset or task title.");
    return [Number(match[1]), match[2]];
  }) : [...EVENT_TEMPLATE];
  if (steps.length > 50) throw new HttpError(422, "An event template can contain up to 50 checklist items.");
  for (const [offset, title] of steps) {
    const due = new Date(record.startAt!.getTime() + offset * 86_400_000);
    await linkedChild(tx, actor, record, "tasks", title, "event", due);
    await linkedChild(tx, actor, record, "event-checklists", title, "event", due);
  }
}

export async function createRecord(actor: Actor, kind: string, raw: unknown, idempotencyKey?: string) {
  const definition = getModule(kind);
  allow(actor, kind, "create");
  const digest = hash(JSON.stringify({ kind, raw }));
  return db.$transaction(async tx => {
    const key = idempotencyKey ? { organisationId: actor.orgId, userId: actor.userId, key: idempotencyKey } : null;
    if (key) {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify(key)}, 11))::text`;
      const found = await tx.idempotency.findUnique({ where: { organisationId_userId_key: key } });
      if (found) {
        if (found.hash !== digest) throw new HttpError(409, "This idempotency key was used with a different request.");
        return getRecord(actor, kind, found.recordId, "view", tx);
      }
    }
    const { input, data, links } = await buildData(tx, actor, await configuredModule(actor.orgId, kind, tx), raw);
    if (!writableScope(actor, kind, data)) throw new HttpError(403, "The record falls outside your creation scope.");
    const defaultKey = definition.strict || kind === "communications" ? definition.stages[0].key : undefined;
    const first = await tx.stage.findFirst({ where: { organisationId: actor.orgId, kind, active: true,
      ...(defaultKey ? { key: defaultKey } : { key: { notIn: definition.approvals ?? [] } }) }, orderBy: { position: "asc" } });
    if (!first) throw new HttpError(422, "Configure an active workflow stage first.");
    if (input.status && input.status !== first.key) throw new HttpError(422, "New records must use the first workflow stage.");
    const record = await tx.record.create({ data: {
      ...data, kind, organisationId: actor.orgId, createdBy: actor.userId, status: first.key,
    } });
    await updateRelations(tx, actor, record.id, links, input.assignees);
    if (kind === "government-letters") {
      const year = calendarYear(record.startAt ?? new Date(), actor.timezone);
      const numberKey = "government-correspondence:" + year;
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${actor.orgId + numberKey}, 61))::text`;
      const previous = await tx.setting.findUnique({ where: { organisationId_key: { organisationId: actor.orgId, key: numberKey } } });
      const number = Number(previous?.value ?? 0) + 1;
      await tx.setting.upsert({ where: { organisationId_key: { organisationId: actor.orgId, key: numberKey } },
        create: { organisationId: actor.orgId, key: numberKey, value: number }, update: { value: number } });
      const reference = data.details.reference || "GOV/" + year + "/" + String(number).padStart(5, "0");
      const updated = await tx.record.update({ where: { id: record.id }, data: { details: { ...data.details, reference } } });
      record.details = updated.details;
    }
    if (kind === "events") {
      await eventSettings(tx, record, data.details);
      await planEvent(tx, actor, record, links.find(link => link.relation === "template")?.targetId);
    }
    if (data.ownerId && data.ownerId !== actor.userId) await tx.notification.create({ data: {
      organisationId: actor.orgId, userId: data.ownerId, title: "Assigned to " + record.title, href: "/records/" + kind + "/" + record.id,
    } });
    await log(tx, actor, record.id, "created");
    await automationEvents(tx, actor, record, "created");
    await scheduleReminder(tx, actor, record);
    if (key) await tx.idempotency.create({ data: { ...key, hash: digest, recordId: record.id } });
    return record;
  }, { timeout: 20_000 });
}

async function updateVersion(tx: Tx, actor: Actor, current: WorkRecord, version: number, data: Prisma.RecordUncheckedUpdateManyInput) {
  const result = await tx.record.updateMany({ where: { id: current.id, organisationId: actor.orgId, version, archivedAt: null }, data: {
    ...data, updatedBy: actor.userId, version: { increment: 1 },
  } });
  if (!result.count) throw new HttpError(409, "This record has changed. Reload it and try again.");
  return tx.record.findUniqueOrThrow({ where: { id: current.id } });
}

export async function editRecord(actor: Actor, kind: string, id: string, version: number, raw: unknown) {
  const definition = getModule(kind);
  return db.$transaction(async tx => {
    const current = await getRecord(actor, kind, id, "edit", tx);
    if (await tx.approval.count({ where: { organisationId: actor.orgId, recordId: id, state: "PENDING" } })) {
      throw new HttpError(409, "A pending approval locks this record until a reviewer makes a decision.");
    }
    if (kind === "finance" && finalFinance.has(current.status)) throw new HttpError(409, "Approved financial records are locked. Create an adjustment.");
    if (kind === "communications" && !["logged", "draft"].includes(current.status)) throw new HttpError(409, "Approved or queued communications are locked.");
    if (["proposals", "government-letters", "marketing", "documents"].includes(kind) && ["approved", "signed", "published", "dispatched"].includes(current.status)) {
      throw new HttpError(409, "Approved content is locked. Move it back to review or start a new revision.");
    }
    const { input, data, links } = await buildData(tx, actor, await configuredModule(actor.orgId, kind, tx), raw, current);
    if (kind === "attendance" && current.uniqueKey) {
      data.startAt = current.startAt;
      data.dueAt = current.dueAt;
    }
    if (input.status && input.status !== current.status) throw new HttpError(422, "Use a workflow transition to change the status.");
    const record = await updateVersion(tx, actor, current, version, data);
    const editableLinks = definition.links.filter(link => Object.hasOwn(input.links, link.key)).map(link => link.key);
    await updateRelations(tx, actor, id, links, input.assignees, editableLinks);
    if (kind === "events") await eventSettings(tx, record, data.details);
    const fields = Object.entries(data).filter(([key, value]) => key !== "updatedBy" && (() => {
      const old = (current as Record<string, unknown>)[key];
      return typeof value === "bigint" ? value !== old : JSON.stringify(value, (_, item) => typeof item === "bigint" ? String(item) : item)
        !== JSON.stringify(old, (_, item) => typeof item === "bigint" ? String(item) : item);
    })()).map(([key]) => key);
    await log(tx, actor, id, "updated", { fields });
    await scheduleReminder(tx, actor, record);
    if (data.ownerId && data.ownerId !== current.ownerId) await tx.notification.create({ data: {
      organisationId: actor.orgId, userId: data.ownerId, title: "Assigned to " + record.title, href: "/records/" + kind + "/" + id,
    } });
    return record;
  });
}


function governed(module: Module, current: WorkRecord, target: string) {
  return module.approvals?.includes(target) || (module.kind === "tasks" && target === "completed" && (current.details as { approvalRequired?: boolean }).approvalRequired);
}

async function transitionChecks(tx: Tx, actor: Actor, current: WorkRecord, target: string) {
  if (current.kind === "attendance" && target === "checked-out" && current.uniqueKey) throw new HttpError(422, "Use My Workspace to check out.");
  if (current.kind === "attendance" && ["correction-requested", "corrected"].includes(target)) {
    const details = current.details as { correction?: string; correctedIn?: string; correctedOut?: string };
    if (!details.correction?.trim() || !details.correctedIn || !details.correctedOut ||
        Date.parse(details.correctedIn) >= Date.parse(details.correctedOut) || Date.parse(details.correctedOut) > Date.now()) {
      throw new HttpError(422, "Enter a correction reason and a valid requested check-in and check-out in the past.");
    }
  }
  if (current.kind === "leave" && target === "approved") {
    if (!current.ownerId || !current.startAt || !current.dueAt) throw new HttpError(422, "Set a member and leave period before approval.");
    const year = calendarYear(current.startAt, actor.timezone);
    if (year !== calendarYear(current.dueAt, actor.timezone)) throw new HttpError(422, "Split leave periods across calendar years.");
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${actor.orgId + current.ownerId}, 59))::text`;
    const relation = await tx.recordLink.findFirst({ where: { organisationId: actor.orgId, sourceId: current.id, relation: "type",
      target: { archivedAt: null, status: "active" } }, include: { target: { select: { details: true } } } });
    if (!relation) throw new HttpError(422, "Select an active leave category.");
    const leave = await tx.record.findMany({ where: { organisationId: actor.orgId, kind: "leave", status: "approved", ownerId: current.ownerId,
      startAt: { gte: new Date(Date.UTC(year - 1, 11, 30)), lt: new Date(Date.UTC(year + 1, 0, 2)) }, archivedAt: null },
      select: { startAt: true, dueAt: true, outgoing: { where: { relation: "type" }, select: { targetId: true } } } });
    const overlapping = leave.some(row => row.startAt && row.dueAt &&
      (! (row.dueAt < current.startAt! || row.startAt > current.dueAt!) ||
        leaveDays(row.dueAt, current.startAt!, actor.timezone) === 1 || leaveDays(current.dueAt!, row.startAt, actor.timezone) === 1));
    if (overlapping) throw new HttpError(409, "This member already has leave for part of the requested period.");
    const allowance = (relation.target.details as { allowance?: number }).allowance;
    const used = leave.reduce((sum, row) => sum + (row.startAt && row.dueAt && calendarYear(row.startAt, actor.timezone) === year &&
      row.outgoing.some(link => link.targetId === relation.targetId) ? leaveDays(row.startAt, row.dueAt, actor.timezone) : 0), 0);
    if (allowance !== undefined && used + leaveDays(current.startAt, current.dueAt, actor.timezone) > allowance) throw new HttpError(422, "This request exceeds the annual balance for its category.");
  }
  if (current.kind === "events" && target === "closed") {
    const [checklists, openIssues, report, unsettled] = await Promise.all([
      tx.record.count({ where: { organisationId: actor.orgId, kind: "event-checklists", archivedAt: null, status: { notIn: ["completed", "waived"] }, outgoing: { some: { targetId: current.id, relation: "event" } } } }),
      tx.record.count({ where: { organisationId: actor.orgId, kind: "event-issues", archivedAt: null, status: { not: "resolved" }, outgoing: { some: { targetId: current.id, relation: "event" } } } }),
      tx.record.count({ where: { organisationId: actor.orgId, kind: "event-reports", status: "approved", archivedAt: null, outgoing: { some: { targetId: current.id, relation: "event" } } } }),
      tx.record.count({ where: { organisationId: actor.orgId, kind: "finance", status: { notIn: ["posted", "voided", "rejected"] }, archivedAt: null, outgoing: { some: { targetId: current.id, relation: "event" } } } }),
    ]);
    if ((checklists || openIssues || !report || unsettled) && !(current.details as { closureException?: string }).closureException?.trim()) {
      throw new HttpError(422, "Complete the checklists, resolve issues, approve the event report and settle financial entries, or record a closure exception.");
    }
  }
  if (current.kind === "finance" && ["submitted", "approved", "posted"].includes(target)) {
    const details = current.details as { category?: string; account?: string; invoiceNumber?: string };
    if (!current.amountMinor || current.amountMinor <= 0n || !details.category || !details.account) throw new HttpError(422, "Set a positive amount, a transaction type and a funding classification.");
    if (details.category === "Invoice" && !details.invoiceNumber?.trim()) throw new HttpError(422, "Enter an invoice number.");
    const tax = (current.details as { tax?: number }).tax;
    if (tax !== undefined && BigInt(tax) > current.amountMinor) throw new HttpError(422, "Tax cannot exceed the transaction amount.");
  }
  if (current.kind === "tasks" && target === "completed") {
    const count = await tx.recordLink.count({ where: { organisationId: actor.orgId, sourceId: current.id, relation: "dependencies", target: { status: { not: "completed" } } } });
    if (count) throw new HttpError(422, "Complete the task dependencies first.");
  }
  const requiredSignoffs: Record<string, { status: string; destinations: string[] }> = {
    sponsors: { status: "agreement-signed", destinations: ["advance-received", "active-sponsorship", "deliverables-completed", "final-payment-pending", "closed", "renewal-due"] },
    opportunities: { status: "contract-signed", destinations: ["won"] },
    marketing: { status: "approved", destinations: ["published"] },
    "government-letters": { status: "approved", destinations: ["dispatched"] },
    proposals: { status: "approved", destinations: ["shared", "signed"] },
  };
  const required = requiredSignoffs[current.kind];
  if (required?.destinations.includes(target)) {
    const signoff = await tx.approval.findFirst({ where: { organisationId: actor.orgId, recordId: current.id, state: "APPROVED", targetStatus: required.status },
      orderBy: { decidedAt: "desc" } });
    if (!signoff || signoff.level !== signoff.totalLevels) throw new HttpError(422, "This transition requires the prior " + required.status.replaceAll("-", " ") + " approval.");
  }
  if (current.kind === "documents" && target === "approved" && !await tx.documentVersion.count({ where: { organisationId: actor.orgId, recordId: current.id } })) {
    throw new HttpError(422, "Upload at least one document version before requesting approval.");
  }
  if (current.kind === "opportunities" && target === "lost" && !(current.details as { lostReason?: string }).lostReason?.trim()) throw new HttpError(422, "Enter the reason the opportunity was lost.");
  if (current.kind === "invitations" && target === "confirmed") {
    const speaker = await tx.recordLink.findFirst({ where: { organisationId: actor.orgId, sourceId: current.id, relation: "speaker" } });
    if (!speaker || !current.startAt || !current.dueAt) throw new HttpError(422, "Assign a speaker and set session start and end times.");
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${speaker.targetId}, 17))::text`;
    const conflicts = await tx.record.count({ where: {
      organisationId: actor.orgId, archivedAt: null, id: { not: current.id },
      startAt: { lt: current.dueAt }, dueAt: { gt: current.startAt },
      OR: [{ kind: "invitations", status: "confirmed" }, { kind: "availability", status: "unavailable" }],
      outgoing: { some: { relation: "speaker", targetId: speaker.targetId } },
    } });
    if (conflicts) throw new HttpError(409, "The speaker already has an overlapping confirmed session or is unavailable.");
  }
}

async function invoicePaid(tx: Tx, organisationId: string, invoiceId: string) {
  const invoice = { outgoing: { some: { relation: "invoice", targetId: invoiceId } } };
  const [payments, reversals] = await Promise.all([
    tx.financeEntry.aggregate({ _sum: { minor: true }, where: { organisationId, direction: "CASH_IN", record: invoice } }),
    tx.financeEntry.aggregate({ _sum: { minor: true }, where: { organisationId, direction: "REVERSAL_CASH_IN",
      record: { outgoing: { some: { relation: "reverses", target: invoice } } } } }),
  ]);
  return (payments._sum.minor ?? 0n) - (reversals._sum.minor ?? 0n);
}

export async function applyTransition(tx: Tx, actor: Actor, current: WorkRecord, version: number, target: string) {
  await transitionChecks(tx, actor, current, target);
  if (current.kind === "finance" && target === "posted") {
    const details = current.details as { category: string; account: string };
    let direction = ({
      "Payment received": "CASH_IN", "Payment made": "CASH_OUT", Expense: "EXPENSE",
      Reimbursement: "EXPENSE", Invoice: "RECEIVABLE", Budget: "BUDGET", Adjustment: "ADJUSTMENT",
    } as Record<string, string>)[details.category];
    if (!direction) throw new HttpError(422, "Invalid financial category.");
    if (direction === "ADJUSTMENT") {
      const link = await tx.recordLink.findFirst({ where: { organisationId: actor.orgId, sourceId: current.id, relation: "reverses" } });
      if (!link) throw new HttpError(422, "Link the posted entry this adjustment reverses.");
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${link.targetId}, 23))::text`;
      const original = await tx.financeEntry.findUnique({ where: { organisationId_recordId: { organisationId: actor.orgId, recordId: link.targetId } } });
      if (!original || original.direction.startsWith("REVERSAL_") ||
          original.currency !== current.currency || original.minor !== current.amountMinor || original.account !== details.account) {
        throw new HttpError(422, "An adjustment must match the posted entry’s amount, currency and funding account.");
      }
      const prior = await tx.financeEntry.count({ where: { organisationId: actor.orgId, direction: { startsWith: "REVERSAL_" }, record: { outgoing: { some: { relation: "reverses", targetId: original.recordId } } } } });
      if (prior) throw new HttpError(409, "This entry has already been reversed.");
      if (original.direction === "RECEIVABLE" && await invoicePaid(tx, actor.orgId, original.recordId) !== 0n) {
        throw new HttpError(422, "Reconcile linked payments before reversing this invoice.");
      }
      if (original.direction === "CASH_IN") {
        const invoice = await tx.recordLink.findFirst({ where: { organisationId: actor.orgId, sourceId: original.recordId, relation: "invoice" } });
        if (invoice) await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${invoice.targetId}, 23))::text`;
      }
      direction = "REVERSAL_" + original.direction;
    }
    if (direction === "CASH_IN") {
      const invoiceLink = await tx.recordLink.findFirst({ where: { organisationId: actor.orgId, sourceId: current.id, relation: "invoice" } });
      if (invoiceLink) {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${invoiceLink.targetId}, 23))::text`;
        const invoice = await tx.financeEntry.findUnique({ where: { organisationId_recordId: { organisationId: actor.orgId, recordId: invoiceLink.targetId } } });
        const payments = await invoicePaid(tx, actor.orgId, invoiceLink.targetId);
        const reversals = await tx.financeEntry.count({ where: { organisationId: actor.orgId, direction: "REVERSAL_RECEIVABLE",
          record: { outgoing: { some: { relation: "reverses", targetId: invoiceLink.targetId } } } } });
        if (!invoice || reversals || invoice.direction !== "RECEIVABLE" || invoice.currency !== current.currency || invoice.account !== details.account ||
            payments + current.amountMinor! > invoice.minor) throw new HttpError(422, "The payment must match the posted invoice and fit its outstanding balance.");
      }
    }
    await tx.financeEntry.create({ data: {
      organisationId: actor.orgId, recordId: current.id, account: details.account, direction,
      minor: current.amountMinor!, currency: current.currency!,
    } });
  }
  const correction = current.kind === "attendance" && target === "corrected" ? current.details as { correctedIn: string; correctedOut: string } : null;
  const clockOut = current.kind === "attendance" && target === "checked-out" && !current.dueAt ? new Date() : null;
  const record = await updateVersion(tx, actor, current, version, { status: target,
    ...(correction ? { startAt: new Date(correction.correctedIn), dueAt: new Date(correction.correctedOut) } : {}),
    ...(clockOut ? { dueAt: clockOut } : {}),
  });
  await log(tx, actor, current.id, "status-changed", { from: current.status, to: target });
  await automationEvents(tx, actor, record, "status-changed");
  if (record.kind === "tasks" && target === "completed" && record.dueAt) {
    const days = (record.details as { recurrence?: number }).recurrence ?? 0;
    if (days > 0 && days <= 365) {
      const nextDate = new Date(record.dueAt.getTime() + days * 86_400_000);
      const key = "recurring:" + record.id + ":" + nextDate.toISOString();
      const prior = await tx.record.findUnique({ where: { organisationId_kind_uniqueKey: { organisationId: actor.orgId, kind: "tasks", uniqueKey: key } } });
      if (!prior) {
        const next = await tx.record.create({ data: {
          organisationId: actor.orgId, kind: "tasks", status: "backlog", uniqueKey: key, title: record.title,
          description: record.description, details: record.details as Prisma.InputJsonObject, city: record.city, ownerId: record.ownerId,
          departmentId: record.departmentId, programmeId: record.programmeId, dueAt: nextDate, createdBy: actor.userId, updatedBy: actor.userId,
        } });
        const related = await tx.recordLink.findMany({ where: { organisationId: actor.orgId, sourceId: record.id, relation: { notIn: ["parent", "dependencies", "previous-occurrence"] } } });
        await tx.recordLink.createMany({ data: [
          { organisationId: actor.orgId, sourceId: next.id, targetId: record.id, relation: "previous-occurrence" },
          ...related.map(link => ({ organisationId: actor.orgId, sourceId: next.id, targetId: link.targetId, relation: link.relation })),
        ] });
        await log(tx, actor, next.id, "recurrence-generated");
        if (!excludedRenewalStates.includes(next.status)) await scheduleReminder(tx, actor, next);
      }
    }
  }
  if (record.kind === "invitations" && target === "confirmed") {
    const link = await tx.recordLink.findFirst({ where: { organisationId: actor.orgId, sourceId: record.id, relation: "event" }, include: {
      target: { select: { id: true, ownerId: true, title: true } },
    } });
    if (link?.target.ownerId) await tx.notification.create({ data: {
      organisationId: actor.orgId, userId: link.target.ownerId, title: "Speaker confirmed for " + link.target.title, href: "/records/events/" + link.target.id,
    } });
  }
  if (record.kind === "meetings" && target === "completed") {
    const items = (record.details as { actionItems?: string }).actionItems?.split("\n").map(item => item.trim()).filter(Boolean) ?? [];
    if (items.length > 25) throw new HttpError(422, "A meeting can generate up to 25 action items.");
    for (const item of items) await linkedChild(tx, actor, record, "tasks", item, "meeting", record.dueAt);
  }
  return record;
}

async function performTransition(tx: Tx, actor: Actor, kind: string, id: string, version: number, target: string) {
  const definition = getModule(kind);
  const record = await getRecord(actor, kind, id, "edit", tx);
  if (record.version !== version) throw new HttpError(409, "This record has changed. Reload it and try again.");
  const options = await tx.stage.findMany({ where: { organisationId: actor.orgId, kind, active: true } });
  if (!transitionChoices(definition, record.status, options).some(stage => stage.key === target)) throw new HttpError(422, "This status transition is not available.");
  if (kind === "finance" && ["posted", "rejected"].includes(target)) await getRecord(actor, kind, id, target === "posted" ? "approve" : "reject", tx);
  const pending = await tx.approval.findFirst({ where: { organisationId: actor.orgId, recordId: id, state: "PENDING" } });
  if (pending) throw new HttpError(409, "An approval is already pending for this record.");
  if (governed(definition, record, target)) {
    await transitionChecks(tx, actor, record, target);
    const config = await tx.setting.findUnique({ where: { organisationId_key: { organisationId: actor.orgId, key: "approval-levels" } } });
    const policy = z.record(z.string(), z.number().int().min(1).max(3)).catch({}).parse(config?.value ?? {});
    await tx.approval.create({ data: { organisationId: actor.orgId, recordId: id, requestedBy: actor.userId, targetStatus: target, totalLevels: policy[kind] ?? 1 } });
    await updateVersion(tx, actor, record, version, {});
    await log(tx, actor, id, "approval-requested", { target });
    return { state: "pending-approval" as const };
  }
  return { state: "changed" as const, record: serialise(await applyTransition(tx, actor, record, version, target)) };
}

export async function transitionRecord(actor: Actor, kind: string, id: string, version: number, target: string) {
  return db.$transaction(tx => performTransition(tx, actor, kind, id, version, target));
}

export async function bulkRecords(actor: Actor, kind: string, raw: unknown) {
  const input = z.discriminatedUnion("action", [
    z.object({ action: z.literal("transition"), target: z.string().min(1).max(80), records: z.array(z.object({ id: z.uuid(), version: z.number().int().positive() })).min(1).max(25) }),
    z.object({ action: z.literal("assign"), ownerId: z.uuid(), records: z.array(z.object({ id: z.uuid(), version: z.number().int().positive() })).min(1).max(25) }),
  ]).parse(raw);
  const ids = input.records.map(row => row.id);
  if (new Set(ids).size !== ids.length) throw new HttpError(422, "Select each record once.");
  return db.$transaction(async tx => {
    let approvals = 0;
    if (input.action === "assign") await assertMember(tx, actor, [input.ownerId]);
    for (const item of [...input.records].sort((a, b) => a.id.localeCompare(b.id))) {
      if (input.action === "transition") {
        const result = await performTransition(tx, actor, kind, item.id, item.version, input.target);
        if (result.state === "pending-approval") approvals++;
      } else {
        const row = await getRecord(actor, kind, item.id, "assign", tx);
        if (kind === "finance" && finalFinance.has(row.status)) throw new HttpError(409, "Approved financial records are locked.");
        await updateVersion(tx, actor, row, item.version, { ownerId: input.ownerId });
        await log(tx, actor, item.id, "owner-assigned", { ownerId: input.ownerId });
        if (input.ownerId !== actor.userId && input.ownerId !== row.ownerId) await tx.notification.create({ data: {
          organisationId: actor.orgId, userId: input.ownerId, title: "Assigned to " + row.title, href: "/records/" + kind + "/" + item.id,
        } });
      }
    }
    return { changed: input.records.length - approvals, approvals };
  }, { timeout: 20_000 });
}

export async function archiveRecords(actor: Actor, kind: string, ids: string[]) {
  return db.$transaction(async tx => {
    for (const id of [...new Set(ids)].sort()) {
      const row = await getRecord(actor, kind, id, "delete", tx);
      if (await tx.approval.count({ where: { organisationId: actor.orgId, recordId: id, state: "PENDING" } })) throw new HttpError(409, "Resolve the pending approval before archiving.");
      if (kind === "finance" && finalFinance.has(row.status)) throw new HttpError(409, "Approved financial entries cannot be archived.");
      if (kind === "communications" && ["queued", "provider-accepted", "delivery-uncertain"].includes(row.status)) throw new HttpError(409, "Resolve delivery before archiving this communication.");
      if (kind === "events" && ["ready-for-execution", "live"].includes(row.status)) throw new HttpError(409, "Stop the event before archiving it.");
      await updateVersion(tx, actor, row, row.version, { archivedAt: new Date() });
      await log(tx, actor, id, "archived", {}, true);
    }
  });
}

export async function postNote(actor: Actor, kind: string, id: string, note: string) {
  await db.$transaction(async tx => {
    await getRecord(actor, kind, id, "edit", tx);
    await log(tx, actor, id, "note-added", { note });
  });
}

export function isPending(status: string) { return usableState(status); }
