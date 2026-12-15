import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";
import { decrypt, hash, matchingStep, randomToken, verifyPassword } from "./crypto";
import { HttpError } from "./errors";
import type { Action, Grant } from "@/lib/policy";
import { Prisma } from "@/generated/prisma/client";

export type Actor = {
  orgId: string; orgName: string; slug: string; timezone: string; currency: string; demo: boolean;
  userId: string; name: string; email: string; city: string | null;
  departmentId: string | null; programmeId: string | null;
  portalKind: string | null; subjectId: string | null; grants: Grant[]; roleNames: string[];
};

export const cookieName = "schoolbridge_session";
const memberInclude = { organisation: true, user: true, directGrants: true, roles: { include: { role: { include: { grants: true } } } } } as const;

export async function currentActor(): Promise<Actor | null> {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token || !/^[a-zA-Z0-9_-]{43}$/.test(token)) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: hash(token) }, include: { membership: { include: memberInclude } },
  });
  if (!session || session.expiresAt < new Date()) return null;
  const member = session.membership;
  if (!member.active || !member.user.active) return null;
  const roles = member.roles.map(item => item.role);
  if (roles.some(role => role.requiresMfa) && !session.mfa) return null;
  return {
    orgId: member.organisationId, orgName: member.organisation.name, slug: member.organisation.slug,
    timezone: member.organisation.timezone, currency: member.organisation.currency, demo: member.organisation.demo,
    userId: member.userId, name: member.user.name, email: member.user.email,
    city: member.city, departmentId: member.departmentId, programmeId: member.programmeId,
    portalKind: member.portalKind, subjectId: member.subjectId,
    grants: [...roles.flatMap(role => role.grants), ...member.directGrants], roleNames: roles.map(role => role.name),
  };
}

export async function pageActor() {
  const actor = await currentActor();
  if (!actor) redirect("/login");
  return actor;
}

export async function apiActor() {
  const actor = await currentActor();
  if (!actor) throw new HttpError(401, "Sign in to continue.");
  return actor;
}

function grantsFor(actor: Actor, kind: string, action: Action) {
  if (actor.portalKind) return [];
  return actor.grants.filter(grant => (grant.module === kind || grant.module === "*") && grant.action === action);
}

export const can = (actor: Actor, kind: string, action: Action) => grantsFor(actor, kind, action).length > 0;

export function allow(actor: Actor, kind: string, action: Action) {
  if (!can(actor, kind, action)) throw new HttpError(403, "You do not have permission for this action.");
}

export function recordScope(actor: Actor, kind: string, action: Action = "view"): Prisma.RecordWhereInput {
  const grants = grantsFor(actor, kind, action);
  const confidential: Prisma.RecordWhereInput = kind === "documents" && !can(actor, kind, "manage")
    ? { OR: [
      { details: { path: ["confidential"], equals: false } },
      { details: { path: ["confidential"], equals: Prisma.AnyNull } },
      { details: { path: ["confidential"], equals: true }, OR: [{ ownerId: actor.userId }, { createdBy: actor.userId }, { assignments: { some: { userId: actor.userId } } }] },
    ] } : {};
  const base = { organisationId: actor.orgId, kind, archivedAt: null, AND: [confidential] };
  if (grants.some(grant => grant.scope === "ORGANISATION")) return base;
  const conditions: Prisma.RecordWhereInput[] = [];
  for (const grant of grants) {
    switch (grant.scope) {
      case "ASSIGNED":
        conditions.push({ ownerId: actor.userId }, { createdBy: actor.userId }, { assignments: { some: { userId: actor.userId } } });
        break;
      case "CITY": if (actor.city) conditions.push({ city: actor.city }); break;
      case "DEPARTMENT": if (actor.departmentId) conditions.push({ departmentId: actor.departmentId }); break;
      case "PROGRAMME": if (actor.programmeId) conditions.push({ programmeId: actor.programmeId }); break;
    }
  }
  return { ...base, OR: conditions };
}

export function writableScope(actor: Actor, kind: string, data: { ownerId: string | null; city: string | null; departmentId: string | null; programmeId: string | null }) {
  return grantsFor(actor, kind, "create").some(grant => {
    switch (grant.scope) {
      case "ORGANISATION": return true;
      case "ASSIGNED": return data.ownerId === actor.userId;
      case "CITY": return actor.city !== null && data.city === actor.city;
      case "DEPARTMENT": return actor.departmentId !== null && data.departmentId === actor.departmentId;
      case "PROGRAMME": return actor.programmeId !== null && data.programmeId === actor.programmeId;
    }
  });
}

export function requireOrigin(request: Request) {
  const configured = process.env.APP_URL;
  const expected = configured ? new URL(configured).origin : new URL(request.url).origin;
  if (request.headers.get("origin") !== expected) throw new HttpError(403, "The request origin is not allowed.");
}

export async function rateLimit(key: string, limit: number, milliseconds: number) {
  const now = new Date();
  const expires = new Date(now.getTime() + milliseconds);
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateBucket" ("key", "count", "expiresAt") VALUES (${hash(key)}, 1, ${expires})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateBucket"."expiresAt" <= ${now} THEN 1 ELSE LEAST("RateBucket"."count" + 1, ${limit + 1}) END,
      "expiresAt" = CASE WHEN "RateBucket"."expiresAt" <= ${now} THEN ${expires} ELSE "RateBucket"."expiresAt" END
    RETURNING "count"
  `;
  if (rows[0].count > limit) throw new HttpError(429, "Too many requests. Try again later.");
}

export async function signIn(input: { organisation: string; email: string; password: string; code?: string }) {
  const email = input.email.toLowerCase().trim();
  const slug = input.organisation.toLowerCase().trim();
  await rateLimit("login:" + slug + ":" + email, 8, 15 * 60_000);
  const member = await db.membership.findFirst({ where: { organisation: { slug }, user: { email } }, include: memberInclude });
  const validPassword = await verifyPassword(input.password, member?.user.passwordHash);
  if (!member?.active || !member.user.active || !validPassword) throw new HttpError(401, "The organisation, email or password is incorrect.");
  const requiresMfa = member.roles.some(item => item.role.requiresMfa);
  let step: number | null = null;
  if (requiresMfa) {
    if (!member.user.mfaSecret) throw new HttpError(403, "This account requires authenticator enrolment. Contact your administrator.");
    if (!input.code) return { needsCode: true as const };
    step = matchingStep(decrypt(member.user.mfaSecret), input.code);
    if (step === null) throw new HttpError(401, "The authenticator code is invalid or has expired.");
  }
  const token = randomToken();
  const expires = new Date(Date.now() + 12 * 60 * 60_000);
  await db.$transaction(async tx => {
    if (step !== null) {
      const changed = await tx.user.updateMany({
        where: { id: member.userId, mfaLastStep: { lt: BigInt(step) } }, data: { mfaLastStep: BigInt(step) },
      });
      if (!changed.count) throw new HttpError(401, "This authenticator code has already been used.");
    }
    await tx.session.create({ data: {
      tokenHash: hash(token), organisationId: member.organisationId, userId: member.userId, expiresAt: expires, mfa: step !== null,
    } });
    await tx.activity.create({ data: { organisationId: member.organisationId, actorId: member.userId, action: "signed-in", security: true } });
  });
  (await cookies()).set(cookieName, token, {
    httpOnly: true, secure: process.env.APP_URL?.startsWith("https://") ?? process.env.NODE_ENV === "production",
    sameSite: "lax", path: "/", expires,
  });
  return { needsCode: false as const, portal: member.portalKind !== null };
}

export async function signOut() {
  const jar = await cookies();
  const token = jar.get(cookieName)?.value;
  if (token) await db.session.deleteMany({ where: { tokenHash: hash(token) } });
  jar.delete(cookieName);
}

export function portalOnly(actor: Actor) {
  if (!actor.portalKind || !actor.subjectId) throw new HttpError(403, "This account does not have a portal assignment.");
  return actor.subjectId;
}
