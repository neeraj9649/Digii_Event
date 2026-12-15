import { z } from "zod";
import QRCode from "qrcode";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { Prisma } from "@/generated/prisma/client";
import { type Actor, rateLimit } from "./auth";
import { db } from "./db";
import { hash } from "./crypto";
import { HttpError } from "./errors";
import { getRecord, log } from "./records";
import { uuid } from "@/lib/validation";

const registrationsOpen = ["school-confirmed", "planning", "speaker-confirmation", "sponsorship-confirmation", "ready-for-execution"];
const publicSelect = { publicKey: true, registrationOpen: true, registrationUntil: true, capacity: true,
  record: { select: { id: true, title: true, status: true, startAt: true, dueAt: true, archivedAt: true, organisationId: true } },
} as const;

export async function registrationEvent(key: string) {
  const event = await db.eventData.findUnique({ where: { publicKey: key }, select: publicSelect });
  if (!event || !event.registrationOpen || !registrationsOpen.includes(event.record.status) || event.record.archivedAt) throw new HttpError(404, "This event is not accepting public registrations.");
  return {
    title: event.record.title, startAt: event.record.startAt, deadline: event.registrationUntil,
    accepting: (event.registrationUntil ?? event.record.startAt ?? new Date(0)) > new Date(),
  };
}

const registrationInput = z.object({ label: z.string().trim().min(2).max(100), size: z.number().int().min(1).max(100), authorised: z.literal(true) });

async function lockEvent(tx: Prisma.TransactionClient, eventId: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${eventId}, 37))::text`;
}

export async function publicRegister(key: string, raw: unknown, requestKey?: string) {
  const input = registrationInput.parse(raw);
  const requestHash = requestKey ? hash(JSON.stringify(input)) : undefined;
  const keyEntry = await db.eventData.findUnique({ where: { publicKey: key }, select: { recordId: true } });
  if (!keyEntry) throw new HttpError(404, "This event is not accepting public registrations.");
  await rateLimit("register:" + key, 300, 15 * 60_000);
  return db.$transaction(async tx => {
    await lockEvent(tx, keyEntry.recordId);
    const event = await tx.eventData.findUnique({ where: { publicKey: key }, include: { record: true } });
    if (event && requestKey) {
      const existing = await tx.registration.findUnique({ where: { organisationId_eventId_requestKey: {
        organisationId: event.organisationId, eventId: event.recordId, requestKey,
      } } });
      if (existing) {
        if (existing.requestHash !== requestHash) throw new HttpError(409, "The request key was already used with different registration details.");
        return { reference: existing.reference, withdrawalKey: existing.withdrawalKey, status: existing.status };
      }
    }
    if (!event || !event.registrationOpen || event.record.archivedAt || !registrationsOpen.includes(event.record.status) ||
        (event.registrationUntil ?? event.record.startAt ?? new Date(0)) <= new Date()) throw new HttpError(409, "Registration has closed.");
    const existing = await tx.registration.aggregate({ where: { organisationId: event.organisationId, eventId: event.recordId, status: { in: ["PENDING", "CONFIRMED", "CHECKED_IN"] } }, _sum: { partySize: true } });
    const status = event.capacity && (existing._sum.partySize ?? 0) + input.size > event.capacity ? "WAITLISTED" : event.requireApproval ? "PENDING" : "CONFIRMED";
    const registration = await tx.registration.create({ data: {
      organisationId: event.organisationId, eventId: event.recordId, displayName: input.label, partySize: input.size,
      status, consentAt: new Date(), requestKey, requestHash,
    } });
    await tx.activity.create({ data: { organisationId: event.organisationId, recordId: event.recordId, action: "registration-received" } });
    return { reference: registration.reference, withdrawalKey: registration.withdrawalKey, status };
  });
}

export async function withdrawRegistration(withdrawalKey: string) {
  return db.$transaction(async tx => {
    const entry = await tx.registration.findUnique({ where: { withdrawalKey } });
    if (!entry || entry.revokedAt) throw new HttpError(404, "Registration not found.");
    await lockEvent(tx, entry.eventId);
    const changed = await tx.registration.updateMany({ where: { id: entry.id, revokedAt: null },
      data: { status: "WITHDRAWN", revokedAt: new Date(), displayName: "Withdrawn registration" } });
    if (!changed.count) throw new HttpError(404, "Registration not found.");
    await tx.certificate.updateMany({ where: { organisationId: entry.organisationId, registrationId: entry.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.activity.create({ data: { organisationId: entry.organisationId, recordId: entry.eventId, action: "registration-consent-withdrawn" } });
  });
}

export async function eventRegistrations(actor: Actor, id: string, page = 1) {
  await getRecord(actor, "events", id);
  const where = { organisationId: actor.orgId, eventId: id };
  const [rows, totals] = await Promise.all([
    db.registration.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip: (page - 1) * 30, take: 31,
      select: { id: true, displayName: true, partySize: true, status: true, reference: true, checkedInAt: true, certificates: { select: { verificationKey: true, revokedAt: true } } } }),
    db.registration.groupBy({ by: ["status"], where, _sum: { partySize: true }, _count: true }),
  ]);
  return { rows, totals };
}

export async function operateRegistration(actor: Actor, eventId: string, raw: unknown) {
  const input = z.object({ reference: uuid, action: z.enum(["confirm", "reject", "check-in", "certificate", "revoke-certificate"]) }).parse(raw);
  return db.$transaction(async tx => {
    await lockEvent(tx, eventId);
    const event = await getRecord(actor, "events", eventId, "edit", tx);
    const staffPermission = input.action === "reject" ? "reject" : ["confirm", "certificate", "revoke-certificate"].includes(input.action) ? "approve" : "edit";
    await getRecord(actor, "events", eventId, staffPermission, tx);
    const row = await tx.registration.findFirst({ where: { organisationId: actor.orgId, eventId, reference: input.reference, revokedAt: null } });
    if (!row) throw new HttpError(404, "Registration not found for this event.");
    let verificationKey: string | undefined;
    if (input.action === "check-in" && row.status === "CHECKED_IN") return { status: row.status };
    if (input.action === "check-in") {
      if (event.status !== "live" || row.status !== "CONFIRMED") throw new HttpError(422, "Check-in requires a live event and a confirmed registration.");
      await tx.registration.update({ where: { id: row.id }, data: { status: "CHECKED_IN", checkedInAt: new Date() } });
    } else if (input.action === "confirm") {
      if (!["PENDING", "WAITLISTED"].includes(row.status)) throw new HttpError(422, "This registration cannot be confirmed.");
      const data = await tx.eventData.findUniqueOrThrow({ where: { organisationId_recordId: { organisationId: actor.orgId, recordId: eventId } } });
      const aggregate = await tx.registration.aggregate({ where: { organisationId: actor.orgId, eventId, status: { in: ["CONFIRMED", "CHECKED_IN"] } }, _sum: { partySize: true } });
      if (data.capacity && (aggregate._sum.partySize ?? 0) + row.partySize > data.capacity) throw new HttpError(409, "The event is at capacity.");
      await tx.registration.update({ where: { id: row.id }, data: { status: "CONFIRMED" } });
    } else if (input.action === "reject") {
      if (!["PENDING", "WAITLISTED", "CONFIRMED"].includes(row.status)) throw new HttpError(422, "This registration cannot be rejected.");
      await tx.registration.update({ where: { id: row.id }, data: { status: "REJECTED" } });
    } else if (input.action === "certificate") {
      if (!["completed", "reporting-pending", "financial-settlement-pending", "closed"].includes(event.status) || row.status !== "CHECKED_IN") {
        throw new HttpError(422, "Certificates require a completed event and confirmed attendance.");
      }
      const certificate = await tx.certificate.upsert({
        where: { organisationId_registrationId: { organisationId: actor.orgId, registrationId: row.id } },
        create: { organisationId: actor.orgId, registrationId: row.id }, update: {},
      });
      if (certificate.revokedAt) throw new HttpError(409, "This certificate was revoked.");
      verificationKey = certificate.verificationKey;
    } else {
      await tx.certificate.updateMany({ where: { organisationId: actor.orgId, registrationId: row.id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    await log(tx, actor, eventId, "registration-" + input.action, {}, input.action.includes("certificate"));
    return { status: input.action, verificationKey };
  });
}

export async function verifyCertificate(key: string) {
  const certificate = await db.certificate.findUnique({ where: { verificationKey: key }, select: {
    issuedAt: true, revokedAt: true, registration: { select: { revokedAt: true } },
  } });
  if (!certificate || certificate.revokedAt || certificate.registration.revokedAt) throw new HttpError(404, "Certificate is invalid or has been revoked.");
  return { valid: true, issuedDate: certificate.issuedAt.toISOString().slice(0, 10) };
}

export async function certificatePdf(actor: Actor, eventId: string, key: string) {
  await getRecord(actor, "events", eventId);
  const certificate = await db.certificate.findFirst({ where: { verificationKey: key, organisationId: actor.orgId, revokedAt: null,
    registration: { eventId, revokedAt: null } }, include: { registration: { include: { event: true } } } });
  if (!certificate) throw new HttpError(404, "Certificate not found.");
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([792, 540]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.11, 0.14, 0.24);
  const accent = rgb(0.31, 0.27, 0.9);
  const ascii = (value: string) => value.replace(/[^\x20-\x7e]/g, "?").slice(0, 100);
  const draw = (value: string, y: number, size: number, strong = false) => {
    const chosen = strong ? bold : font;
    const safe = ascii(value);
    const width = chosen.widthOfTextAtSize(safe, size);
    page.drawText(safe, { x: Math.max(58, (792 - width) / 2), y, size, font: chosen, color: ink, maxWidth: 675 });
  };
  page.drawRectangle({ x: 28, y: 28, width: 736, height: 484, borderWidth: 2, borderColor: accent });
  draw(actor.orgName, 455, 16, true);
  draw("Certificate of Participation", 380, 34, true);
  draw(certificate.registration.displayName, 303, 24, true);
  draw("For participation in", 260, 15);
  draw(certificate.registration.event.title, 225, 18, true);
  draw("Issued " + certificate.issuedAt.toISOString().slice(0, 10), 171, 12);
  const origin = process.env.APP_URL ?? "http://localhost:3000";
  const qr = await pdf.embedPng(await QRCode.toBuffer(origin + "/verify/" + key, { type: "png", margin: 1 }));
  page.drawImage(qr, { x: 360, y: 78, width: 72, height: 72 });
  draw("Verification ID " + key, 51, 9);
  return pdf.save();
}
