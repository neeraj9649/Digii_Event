import { createHmac, timingSafeEqual } from "node:crypto";
import nodemailer from "nodemailer";
import { z } from "zod";
import { type Actor, rateLimit } from "./auth";
import { db } from "./db";
import { HttpError } from "./errors";
import { getRecord, log } from "./records";

export function integrations() {
  return {
    email: Boolean(process.env.SMTP_URL && process.env.SMTP_FROM),
    whatsapp: Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_ID && /^v\d+\.\d+$/.test(process.env.WHATSAPP_API_VERSION ?? "")),
    whatsappWebhook: Boolean(process.env.WHATSAPP_APP_SECRET && process.env.WHATSAPP_VERIFY_TOKEN),
    storage: Boolean(process.env.S3_BUCKET && process.env.S3_REGION),
    ai: Boolean(process.env.AI_API_KEY && process.env.AI_MODEL),
  };
}

export async function queueCommunication(actor: Actor, id: string) {
  await rateLimit("send:" + actor.orgId, 100, 3_600_000);
  return db.$transaction(async tx => {
    const row = await getRecord(actor, "communications", id, "approve", tx);
    if (row.status !== "approved") throw new HttpError(422, "Approve this communication before queueing it.");
    const details = row.details as { channel?: string; recipient?: string; body?: string; templateName?: string; language?: string };
    const channel = details.channel === "Email" ? "email" : details.channel === "WhatsApp" ? "whatsapp" : null;
    if (!channel) throw new HttpError(422, "This interaction uses an offline channel.");
    if (!integrations()[channel]) throw new HttpError(503, channel === "email" ? "Email is unconfigured. Set SMTP_URL and SMTP_FROM." : "WhatsApp is unconfigured. Set the access token, phone ID and Graph API version.");
    const recipient = details.recipient?.trim().toLowerCase() ?? "";
    if (channel === "email" && (!z.email().safeParse(recipient).success || !details.body?.trim())) throw new HttpError(422, "Provide a valid email address and message.");
    if (channel === "whatsapp" && (!/^\+\d{8,15}$/.test(recipient) || !/^[a-z0-9_]+$/.test(details.templateName ?? "") || !/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(details.language ?? ""))) {
      throw new HttpError(422, "Enter an E.164 number and an approved WhatsApp template with a language code.");
    }
    const contact = await tx.recordLink.findFirst({ where: { organisationId: actor.orgId, sourceId: id, relation: "contact" }, include: { target: true } });
    if (!contact || !consented(contact.target, channel, recipient)) throw new HttpError(422, "Link an active contact with documented consent for this destination.");
    const updated = await tx.record.updateMany({ where: { id, organisationId: actor.orgId, status: "approved", version: row.version }, data: { status: "queued", version: { increment: 1 }, updatedBy: actor.userId } });
    if (!updated.count) throw new HttpError(409, "The communication has already changed.");
    await tx.communication.create({ data: { organisationId: actor.orgId, recordId: id, recipient, channel } });
    await tx.job.create({ data: { organisationId: actor.orgId, type: "deliver", dedupeKey: "deliver:" + id, payload: { recordId: id }, runAt: row.startAt && row.startAt > new Date() ? row.startAt : new Date() } });
    await log(tx, actor, id, "communication-queued", { channel }, true);
  });
}

function consented(contact: { status: string; archivedAt: Date | null; details: unknown }, channel: string, recipient: string) {
  const data = contact.details as { email?: string; phone?: string; emailConsent?: boolean; whatsappConsent?: boolean; consentReason?: string };
  return contact.status === "active" && !contact.archivedAt && Boolean(data.consentReason?.trim())
    && (channel === "email" ? data.emailConsent && data.email?.toLowerCase() === recipient : data.whatsappConsent && data.phone === recipient);
}

export async function deliver(orgId: string, id: string) {
  const key = { organisationId: orgId, recordId: id };
  const message = await db.communication.findUnique({ where: { organisationId_recordId: key }, include: { record: true } });
  if (!message || ["PROVIDER_ACCEPTED", "DELIVERED", "FAILED", "UNCERTAIN"].includes(message.state)) return;
  const mark = async (state: string, status: string, providerId?: string) => {
    await db.$transaction([
      db.communication.update({ where: { organisationId_recordId: key }, data: { state, providerId, ...(providerId ? { sentAt: new Date() } : {}) } }),
      db.record.update({ where: { id }, data: { status, version: { increment: 1 } } }),
      db.activity.create({ data: { organisationId: orgId, recordId: id, action: "delivery-" + status } }),
    ]);
  };
  if (message.state === "DISPATCHING") return mark("UNCERTAIN", "delivery-uncertain");
  const contact = await db.recordLink.findFirst({ where: { organisationId: orgId, sourceId: id, relation: "contact" }, include: { target: true } });
  if (!contact || !consented(contact.target, message.channel, message.recipient)) return mark("FAILED", "failed");
  if (!integrations()[message.channel === "email" ? "email" : "whatsapp"]) throw new Error("Provider is unconfigured.");
  const changed = await db.communication.updateMany({ where: { ...key, state: "QUEUED" }, data: { state: "DISPATCHING", attemptCount: { increment: 1 } } });
  if (!changed.count) return;
  const details = message.record.details as { body?: string; templateName?: string; language?: string };
  let providerId: string | undefined;
  try {
    if (message.channel === "email") {
      const server = new URL(process.env.SMTP_URL!);
      const secure = server.protocol === "smtps:";
      if (!secure && server.protocol !== "smtp:") throw new Error("Invalid SMTP protocol.");
      const transporter = nodemailer.createTransport({
        host: server.hostname, port: Number(server.port || (secure ? 465 : 587)), secure, requireTLS: !secure,
        auth: server.username ? { user: decodeURIComponent(server.username), pass: decodeURIComponent(server.password) } : undefined,
        disableFileAccess: true, disableUrlAccess: true, socketTimeout: 20_000, connectionTimeout: 10_000,
      });
      const result = await transporter.sendMail({ from: process.env.SMTP_FROM, to: message.recipient, subject: message.record.title.replace(/[\r\n]+/g, " "), text: details.body,
        messageId: "<" + id + "@schoolbridge.invalid>" });
      if (!result.accepted?.length) return mark("FAILED", "failed");
      providerId = result.messageId;
    } else {
      const version = process.env.WHATSAPP_API_VERSION;
      const phone = z.string().regex(/^\d+$/).parse(process.env.WHATSAPP_PHONE_ID);
      const response = await fetch("https://graph.facebook.com/" + version + "/" + phone + "/messages", {
        method: "POST", signal: AbortSignal.timeout(15_000), headers: { Authorization: "Bearer " + process.env.WHATSAPP_ACCESS_TOKEN, "Content-Type": "application/json" },
        body: JSON.stringify({ messaging_product: "whatsapp", to: message.recipient.slice(1), type: "template",
          template: { name: details.templateName, language: { code: details.language } } }),
      });
      if (response.status >= 400 && response.status < 500) return mark("FAILED", "failed");
      if (!response.ok) throw new Error("Provider response could not be confirmed.");
      const payload = z.object({ messages: z.array(z.object({ id: z.string().min(1) })).min(1) }).parse(await response.json());
      providerId = payload.messages[0].id;
    }
  } catch {
    await mark("UNCERTAIN", "delivery-uncertain");
    return;
  }
  await mark("PROVIDER_ACCEPTED", "provider-accepted", providerId);
}

export function verifyWhatsappChallenge(params: URLSearchParams) {
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN;
  if (!verifyToken || params.get("hub.mode") !== "subscribe" || params.get("hub.verify_token") !== verifyToken) throw new HttpError(403, "Webhook verification failed.");
  return params.get("hub.challenge") ?? "";
}

export async function receiveWhatsapp(request: Request) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  const length = Number(request.headers.get("content-length"));
  if (!secret) throw new HttpError(503, "Webhook is unconfigured.");
  if (length > 1_048_576) throw new HttpError(413, "Webhook exceeds the accepted size.");
  const bytes = await request.text();
  if (Buffer.byteLength(bytes) > 1_048_576) throw new HttpError(413, "Webhook exceeds the accepted size.");
  const signature = request.headers.get("x-hub-signature-256") ?? "";
  const expected = "sha256=" + createHmac("sha256", secret).update(bytes).digest("hex");
  if (!/^sha256=[a-f0-9]{64}$/.test(signature) || !timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) throw new HttpError(401, "Webhook signature is invalid.");
  const statusSchema = z.object({ id: z.string().max(300), status: z.string().max(40) });
  const payload = z.object({ object: z.literal("whatsapp_business_account"),
    entry: z.array(z.object({ changes: z.array(z.object({ value: z.object({ statuses: z.array(statusSchema).optional() }) })).max(100) })).max(100),
  }).parse(JSON.parse(bytes));
  for (const entry of payload.entry) for (const change of entry.changes) for (const value of change.value.statuses ?? []) {
    if (!["delivered", "read", "failed"].includes(value.status)) continue;
    const message = await db.communication.findFirst({ where: { channel: "whatsapp", providerId: value.id } });
    if (!message) continue;
    const next = value.status === "failed" ? "FAILED" : "DELIVERED";
    await db.$transaction(async tx => {
      const updated = await tx.communication.updateMany({ where: { organisationId: message.organisationId, recordId: message.recordId,
        state: { in: next === "FAILED" ? ["PROVIDER_ACCEPTED"] : ["PROVIDER_ACCEPTED", "FAILED"] } }, data: { state: next } });
      if (updated.count) {
        await tx.record.update({ where: { id: message.recordId }, data: { status: next.toLowerCase(), version: { increment: 1 } } });
        await tx.activity.create({ data: { organisationId: message.organisationId, recordId: message.recordId, action: "delivery-" + next.toLowerCase() } });
      }
    });
  }
}
