import { z } from "zod";
import { type Actor, allow, can, recordScope } from "./auth";
import { db } from "./db";
import { encrypt, newTotpSecret, passwordHash } from "./crypto";
import { HttpError } from "./errors";
import { actions, administrativeModules, scopes } from "@/lib/policy";
import { keyOf, moduleFor } from "@/lib/modules";
import { transitionChoices } from "@/lib/workflows";
import { stateKey, uuid } from "@/lib/validation";
import { applyTransition, getModule, getRecord, log } from "./records";

const grantSchema = z.object({
  module: z.string().refine(kind => Boolean(moduleFor(kind)) || administrativeModules.some(name => name === kind)),
  action: z.enum(actions), scope: z.enum(scopes),
});

const roleInput = z.object({ name: z.string().trim().min(2).max(100), requiresMfa: z.boolean(), grants: z.array(grantSchema).min(1).max(400) });
const memberInput = z.object({
  email: z.email().max(254), name: z.string().trim().min(2).max(160), password: z.string().min(14).max(128),
  roles: z.array(uuid).min(1).max(12), city: z.string().trim().max(120).optional(),
  departmentId: uuid.optional(), programmeId: uuid.optional(),
  portalKind: z.enum(["school", "speaker", "sponsor"]).optional(), subjectId: uuid.optional(),
});

export async function adminOverview(actor: Actor) {
  allow(actor, "administration", "manage");
  const [members, roles] = await Promise.all([
    db.membership.findMany({ where: { organisationId: actor.orgId }, take: 100, orderBy: [{ createdAt: "desc" }, { userId: "asc" }], select: {
      userId: true, active: true, city: true, portalKind: true, departmentId: true, programmeId: true, subjectId: true,
      user: { select: { name: true, email: true } }, roles: { select: { roleId: true, role: { select: { name: true } } } }, directGrants: { select: { module: true, action: true, scope: true } },
    } }),
    db.role.findMany({ where: { organisationId: actor.orgId }, orderBy: { name: "asc" }, select: {
      id: true, name: true, requiresMfa: true, systemKey: true, grants: { select: { module: true, action: true, scope: true } },
    } }),
  ]);
  return { members, roles };
}

export async function saveRole(actor: Actor, raw: unknown, id?: string) {
  allow(actor, "administration", "manage");
  const input = roleInput.parse(raw);
  const sensitive = input.grants.some(grant => ["administration", "finance", "audit", "automation", "settings"].includes(grant.module) && grant.action !== "view");
  const requiresMfa = input.requiresMfa || sensitive;
  return db.$transaction(async tx => {
    const existing = id ? await tx.role.findFirst({ where: { id, organisationId: actor.orgId } }) : null;
    if (id && (!existing || existing.systemKey)) throw new HttpError(404, "Custom role not found.");
    if (existing && requiresMfa && !existing.requiresMfa) {
      const users = await tx.membershipRole.findMany({ where: { organisationId: actor.orgId, roleId: existing.id }, select: { userId: true } });
      await tx.session.deleteMany({ where: { organisationId: actor.orgId, userId: { in: users.map(user => user.userId) } } });
    }
    let role;
    if (existing) {
      await tx.roleGrant.deleteMany({ where: { roleId: existing.id } });
      role = await tx.role.update({ where: { id: existing.id }, data: {
        name: input.name, requiresMfa, grants: { createMany: { data: input.grants, skipDuplicates: true } },
      } });
    } else {
      role = await tx.role.create({ data: {
        organisationId: actor.orgId, name: input.name, requiresMfa, grants: { createMany: { data: input.grants, skipDuplicates: true } },
      } });
    }
    await log(tx, actor, null, existing ? "role-updated" : "role-created", { roleId: role.id }, true);
    return role;
  });
}

export async function createMember(actor: Actor, raw: unknown) {
  allow(actor, "administration", "manage");
  const input = memberInput.parse(raw);
  const derived = await passwordHash(input.password);
  return db.$transaction(async tx => {
    const roleIds = [...new Set(input.roles)];
    const roles = await tx.role.findMany({ where: { organisationId: actor.orgId, id: { in: roleIds }, systemKey: { not: "super-admin" } } });
    const custom = await tx.role.findMany({ where: { organisationId: actor.orgId, id: { in: roleIds }, systemKey: null } });
    if (roles.length + custom.length !== roleIds.length) throw new HttpError(422, "Select roles from this organisation.");
    const portalKeys: Record<string, string> = { school: "school-representative", speaker: "speaker", sponsor: "sponsor" };
    const allRoles = [...roles, ...custom];
    const portalRole = allRoles.find(role => Object.values(portalKeys).includes(role.systemKey ?? ""));
    if (input.portalKind) {
      if (allRoles.length !== 1 || portalRole?.systemKey !== portalKeys[input.portalKind] || !input.subjectId) {
        throw new HttpError(422, "Select the matching portal role and subject record.");
      }
      const kind = ({ school: "schools", speaker: "speakers", sponsor: "sponsors" })[input.portalKind];
      await getRecord(actor, kind, input.subjectId, "view", tx);
    } else if (portalRole || input.subjectId) {
      throw new HttpError(422, "Choose a portal and subject for external roles.");
    }
    if (input.departmentId) await getRecord(actor, "departments", input.departmentId, "view", tx);
    if (input.programmeId) await getRecord(actor, "programmes", input.programmeId, "view", tx);
    const secret = allRoles.some(role => role.requiresMfa) ? newTotpSecret() : null;
    const user = await tx.user.create({ data: { email: input.email.toLowerCase(), name: input.name, passwordHash: derived, mfaSecret: secret ? encrypt(secret) : null } });
    await tx.membership.create({ data: {
      organisationId: actor.orgId, userId: user.id, city: input.city, programmeId: input.programmeId,
      departmentId: input.departmentId, portalKind: input.portalKind, subjectId: input.subjectId,
    } });
    await tx.membershipRole.createMany({ data: roleIds.map(roleId => ({ organisationId: actor.orgId, userId: user.id, roleId })) });
    await log(tx, actor, null, "member-created", { userId: user.id }, true);
    return { id: user.id, authenticatorKey: secret };
  });
}

export async function updateMember(actor: Actor, userId: string, raw: unknown) {
  allow(actor, "administration", "manage");
  if (userId === actor.userId) throw new HttpError(422, "Ask another administrator to change your access.");
  const input = z.object({ active: z.boolean(), roles: z.array(uuid).min(1).max(12).optional(), directGrants: z.array(grantSchema).max(100).optional() }).parse(raw);
  return db.$transaction(async tx => {
    const where = { organisationId: actor.orgId, userId };
    const member = await tx.membership.findUnique({ where: { organisationId_userId: where }, include: { user: true, roles: { include: { role: true } } } });
    if (!member) throw new HttpError(404, "Member not found.");
    if (member.roles.some(item => item.role.systemKey === "super-admin")) throw new HttpError(403, "This account is managed by the platform.");
    let secret: string | null = null;
    const direct = input.directGrants ?? [];
    if (member.portalKind && (input.roles || direct.length)) throw new HttpError(422, "Portal member access is fixed to the linked subject.");
    if (direct.some(grant => ["administration", "finance", "automation", "audit", "settings"].includes(grant.module))) {
      throw new HttpError(422, "Assign sensitive permissions through an MFA-protected role.");
    }
    if (input.roles) {
      const ids = [...new Set(input.roles)];
      const roles = await tx.role.findMany({ where: { organisationId: actor.orgId, id: { in: ids } } });
      if (roles.length !== ids.length || roles.some(role => ["super-admin", "school-representative", "speaker", "sponsor"].includes(role.systemKey ?? ""))) {
        throw new HttpError(422, "Select valid staff roles.");
      }
      if (roles.some(role => role.requiresMfa) && !member.user.mfaSecret) {
        secret = newTotpSecret();
        await tx.user.update({ where: { id: userId }, data: { mfaSecret: encrypt(secret), mfaLastStep: -1 } });
      }
      await tx.membershipRole.deleteMany({ where });
      await tx.membershipRole.createMany({ data: ids.map(roleId => ({ ...where, roleId })) });
    }
    if (input.directGrants) {
      await tx.membershipGrant.deleteMany({ where });
      await tx.membershipGrant.createMany({ data: direct.map(grant => ({ ...where, ...grant })), skipDuplicates: true });
    }
    await tx.membership.update({ where: { organisationId_userId: where }, data: { active: input.active } });
    await tx.session.deleteMany({ where });
    await log(tx, actor, null, "member-access-updated", { userId, active: input.active }, true);
    return { authenticatorKey: secret };
  });
}

export async function listAssignable(actor: Actor, kind: string) {
  getModule(kind);
  allow(actor, kind, "assign");
  return db.membership.findMany({ where: { organisationId: actor.orgId, active: true, portalKind: null, user: { active: true } },
    select: { userId: true, user: { select: { name: true } } }, orderBy: { user: { name: "asc" } }, take: 250 });
}

export async function saveStage(actor: Actor, kind: string, raw: unknown) {
  allow(actor, "administration", "manage");
  const definition = getModule(kind);
  const input = z.object({ key: stateKey.optional(), label: z.string().trim().min(1).max(75), position: z.number().int().min(0).max(1000), active: z.boolean() }).parse(raw);
  const key = input.key ?? keyOf(input.label);
  if (!key) throw new HttpError(422, "Enter a stage name containing a letter or number.");
  if (definition.strict && !definition.stages.some(stage => stage.key === key)) throw new HttpError(422, "This workflow uses fixed transition keys.");
  if ((definition.approvals?.includes(key) || (definition.strict && definition.stages[0].key === key)) && !input.active) throw new HttpError(422, "This workflow stage is required.");
  return db.$transaction(async tx => {
    const stage = await tx.stage.upsert({ where: { organisationId_kind_key: { organisationId: actor.orgId, kind, key } },
      create: { organisationId: actor.orgId, kind, key, label: input.label, position: input.position, active: input.active },
      update: { label: input.label, position: input.position, active: input.active },
    });
    await log(tx, actor, null, "stage-updated", { kind, key }, true);
    return stage;
  });
}

export async function approvalInbox(actor: Actor) {
  allow(actor, "approvals", "view");
  const { allViewScopes } = await import("./records");
  return db.approval.findMany({ where: { organisationId: actor.orgId, record: { OR: allViewScopes(actor) } },
    include: { record: { select: { kind: true, title: true } } }, orderBy: { requestedAt: "desc" }, take: 100 });
}

export async function decideApproval(actor: Actor, id: string, raw: unknown) {
  const input = z.object({ decision: z.enum(["APPROVED", "REJECTED", "REVISION"]), note: z.string().trim().max(2000).default("") }).parse(raw);
  if (input.decision !== "APPROVED" && !input.note) throw new HttpError(422, "Enter a decision reason.");
  return db.$transaction(async tx => {
    const approval = await tx.approval.findFirst({ where: { organisationId: actor.orgId, id }, include: { record: true } });
    if (!approval) throw new HttpError(404, "Approval not found.");
    const record = await getRecord(actor, approval.record.kind, approval.recordId, input.decision === "APPROVED" ? "approve" : "reject", tx);
    if (approval.state !== "PENDING") throw new HttpError(409, "This request has already been decided.");
    if (actor.userId === approval.requestedBy || (record.kind === "finance" && actor.userId === record.createdBy)) {
      throw new HttpError(403, "Another authorised person must review this request.");
    }
    const prior = await tx.approval.count({ where: { organisationId: actor.orgId, recordId: record.id, targetStatus: approval.targetStatus,
      requestedBy: approval.requestedBy, state: "APPROVED", approverId: actor.userId } });
    if (prior && approval.level > 1) throw new HttpError(403, "Each approval level needs a different reviewer.");
    const options = await tx.stage.findMany({ where: { organisationId: actor.orgId, kind: record.kind, active: true } });
    if (!transitionChoices(getModule(record.kind), record.status, options).some(stage => stage.key === approval.targetStatus)) {
      throw new HttpError(409, "The record has moved beyond this approval request.");
    }
    const changed = await tx.approval.updateMany({ where: { id, state: "PENDING", organisationId: actor.orgId }, data: {
      state: input.decision, decisionNote: input.note, approverId: actor.userId, decidedAt: new Date(),
    } });
    if (!changed.count) throw new HttpError(409, "This request has already been decided.");
    if (input.decision === "APPROVED") {
      if (approval.level < approval.totalLevels) await tx.approval.create({ data: {
        organisationId: actor.orgId, recordId: record.id, requestedBy: approval.requestedBy, targetStatus: approval.targetStatus,
        level: approval.level + 1, totalLevels: approval.totalLevels,
      } });
      else await applyTransition(tx, actor, record, record.version, approval.targetStatus);
    } else {
      const rejectionStage = input.decision === "REVISION" ? ({ "daily-reports": "revision-requested", marketing: "revision-requested" } as Record<string, string>)[record.kind]
        : ({ finance: "rejected", leave: "rejected", attendance: "rejected" } as Record<string, string>)[record.kind];
      if (rejectionStage && options.some(stage => stage.key === rejectionStage)) await applyTransition(tx, actor, record, record.version, rejectionStage);
    }
    await log(tx, actor, record.id, "approval-" + input.decision.toLowerCase(), { approvalId: id, level: approval.level }, true);
    await tx.notification.create({ data: { organisationId: actor.orgId, userId: approval.requestedBy, title: "Approval decision for " + record.title,
      href: "/records/" + record.kind + "/" + record.id } });
  });
}

export async function auditPage(actor: Actor, page: number) {
  allow(actor, "audit", "view");
  return db.activity.findMany({ where: { organisationId: actor.orgId, security: true }, orderBy: [{ occurredAt: "desc" }, { id: "asc" }], skip: (page - 1) * 40, take: 41 });
}

export async function getConfiguration(actor: Actor) {
  allow(actor, "settings", "manage");
  return db.setting.findMany({ where: { organisationId: actor.orgId }, orderBy: { key: "asc" } });
}

export async function saveApprovalLevels(actor: Actor, raw: unknown) {
  allow(actor, "settings", "manage");
  const value = z.record(z.string().refine(kind => !!moduleFor(kind)), z.number().int().min(1).max(3)).parse(raw);
  await db.$transaction(async tx => {
    await tx.setting.upsert({ where: { organisationId_key: { organisationId: actor.orgId, key: "approval-levels" } },
      create: { organisationId: actor.orgId, key: "approval-levels", value }, update: { value } });
    await log(tx, actor, null, "approval-policy-changed", {}, true);
  });
}

export const canDecide = (actor: Actor, kind: string) => can(actor, kind, "approve") || can(actor, kind, "reject");

export async function accessibleApprovals(actor: Actor) {
  const modules = await import("@/lib/modules");
  const scopes = modules.modules.filter(module => canDecide(actor, module.kind)).flatMap(module => [
    recordScope(actor, module.kind, "approve"), recordScope(actor, module.kind, "reject"),
  ]);
  return db.approval.count({ where: { organisationId: actor.orgId, state: "PENDING", record: { OR: scopes } } });
}

export async function saveOrganisationProfile(actor: Actor, raw: unknown) {
  allow(actor, "settings", "manage");
  const input = z.object({ name: z.string().trim().min(2).max(160), timezone: z.string().max(80).refine(zone => {
    try { new Intl.DateTimeFormat("en", { timeZone: zone }); return true; } catch { return false; }
  }, "Choose a valid IANA timezone."), currency: z.string().regex(/^[A-Z]{3}$/) }).parse(raw);
  await db.$transaction(async tx => {
    const organisation = await tx.organisation.findUniqueOrThrow({ where: { id: actor.orgId } });
    if (input.currency !== organisation.currency && await tx.record.count({ where: { organisationId: actor.orgId, amountMinor: { not: null } } })) {
      throw new HttpError(409, "The organisation already has monetary records. Keep its current currency until migration.");
    }
    await tx.organisation.update({ where: { id: actor.orgId }, data: input });
    await log(tx, actor, null, "organisation-profile-updated", { fields: ["name", "timezone", "currency"] }, true);
  });
}

export async function saveCustomField(actor: Actor, kind: string, raw: unknown) {
  allow(actor, "administration", "manage");
  getModule(kind);
  const { customFieldList, customFieldSchema } = await import("./custom-fields");
  const field = customFieldSchema.parse(raw);
  const key = "fields:" + kind;
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${actor.orgId + key}, 67))::text`;
    const prior = await tx.setting.findUnique({ where: { organisationId_key: { organisationId: actor.orgId, key } } });
    const fields = customFieldList.catch([]).parse(prior?.value ?? []);
    const existing = fields.find(item => item.key === field.key);
    if (existing && existing.type !== field.type) throw new HttpError(409, "An existing field’s type is locked to preserve saved values.");
    if (existing) existing.label = field.label;
    else fields.push(field);
    customFieldList.parse(fields);
    await tx.setting.upsert({ where: { organisationId_key: { organisationId: actor.orgId, key } },
      create: { organisationId: actor.orgId, key, value: fields }, update: { value: fields } });
    await log(tx, actor, null, "custom-field-updated", { module: kind, field: field.key }, true);
  });
}
