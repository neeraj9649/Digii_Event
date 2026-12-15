import { z } from "zod";
import { apiActor, rateLimit, requireOrigin, signIn, signOut } from "@/server/auth";
import { createRecord, editRecord, listRecords, serialise, transitionRecord, recordSearch, recordDetail, archiveRecords, bulkRecords, postNote } from "@/server/records";
import { adminOverview, createMember, updateMember, saveRole, saveStage, listAssignable, decideApproval, saveApprovalLevels, saveCustomField, saveOrganisationProfile } from "@/server/admin";
import { HttpError, respondError } from "@/server/errors";
import { notificationList, ownerReminder, readNotifications, retryJob, saveRule, saveView } from "@/server/jobs";
import { queueCommunication, receiveWhatsapp, verifyWhatsappChallenge } from "@/server/delivery";
import { certificatePdf, eventRegistrations, operateRegistration, publicRegister, registrationEvent, verifyCertificate, withdrawRegistration } from "@/server/events";
import { downloadDocument, uploadDocument } from "@/server/files";
import { exportRecords, importTemplate, transferImport } from "@/server/transfers";
import { confirmSchoolDate, portalAvailability, portalData, portalRequest, respondSpeaker } from "@/server/portals";
import { mergeContacts } from "@/server/contacts";
import { syncGoogleEvent } from "@/server/google-calendar";
import { invoiceFile } from "@/server/invoices";
import { attendanceAction } from "@/server/attendance";
import { draftAssistant } from "@/server/assistant";
import { calendarFile } from "@/server/overview";
import { stateKey, uuid } from "@/lib/validation";

export const runtime = "nodejs";
const version = z.number().int().positive();
const ok = (data: unknown, status = 200) => Response.json({ data }, { status, headers: { "Cache-Control": "private, no-store" } });
const validId = (value: string) => uuid.parse(value);
const idempotency = (request: Request) => {
  const value = request.headers.get("idempotency-key") ?? undefined;
  if (value && !/^[a-zA-Z0-9_-]{8,100}$/.test(value)) throw new HttpError(422, "Invalid idempotency key.");
  return value;
};
type Params = { params: Promise<{ path?: string[] }> };

async function body(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) throw new HttpError(415, "Use application/json.");
  if (Number(request.headers.get("content-length")) > 1_048_576) throw new HttpError(413, "The request exceeds 1 MB.");
  const text = await request.text();
  if (Buffer.byteLength(text) > 1_048_576) throw new HttpError(413, "The request exceeds 1 MB.");
  try { return JSON.parse(text) as unknown; } catch { throw new HttpError(400, "The request body must contain valid JSON."); }
}

async function handle(request: Request, context: Params) {
  const path = (await context.params).path ?? [];
  const [area, key, id, action, arg] = path;
  const method = request.method;
  const params = new URL(request.url).searchParams;
  const get = method === "GET";
  const post = method === "POST";
  const patch = method === "PATCH";
  if (area === "webhooks" && key === "whatsapp" && path.length === 2) {
    if (get) return new Response(verifyWhatsappChallenge(params));
    if (post) { await receiveWhatsapp(request); return ok({ received: true }); }
  }
  if (!get) requireOrigin(request);
  if (area === "auth" && key === "login" && post && path.length === 2) {
    const value = z.object({ organisation: z.string().max(60).min(1), email: z.email().max(254), password: z.string().max(128).min(1),
      code: z.string().regex(/^\d{6}$/).optional() }).parse(await body(request));
    return ok(await signIn(value));
  }
  if (area === "auth" && key === "logout" && post && path.length === 2) { await signOut(); return ok({ signedOut: true }); }
  if (area === "public" && path.length === 3) {
    if (key === "registration" && get) return ok(await registrationEvent(validId(id)));
    if (key === "registration" && post) return ok(await publicRegister(validId(id), await body(request), idempotency(request)), 201);
    if (key === "withdraw" && post) { await withdrawRegistration(validId(id)); return ok({ withdrawn: true }); }
    if (key === "certificate" && get) return ok(await verifyCertificate(validId(id)));
  }
  const actor = await apiActor();
  if (!get) await rateLimit("api:" + actor.orgId + ":" + actor.userId, 240, 60_000);
  if (area === "portal" && path.length === 1) {
    if (get) return ok(await portalData(actor));
    if (post) return ok(await portalRequest(actor, await body(request)), 201);
  }
  if (area === "portal" && path.length === 2 && post) {
    if (key === "speaker-response") { await respondSpeaker(actor, await body(request)); return ok({ saved: true }); }
    if (key === "availability") { await portalAvailability(actor, await body(request)); return ok({ saved: true }, 201); }
    if (key === "school-approval") return ok(await confirmSchoolDate(actor, await body(request)));
  }
  if (area === "notifications") {
    if (get && path.length === 1) return ok(await notificationList(actor));
    if (post && path.length <= 2) return ok({ updated: await readNotifications(actor, key && key !== "all" ? validId(key) : undefined) });
  }
  if (actor.portalKind) throw new HttpError(403, "Use the external portal for this account.");
  if (post && area === "attendance" && path.length === 1) return ok(await attendanceAction(actor, await body(request)));
  if (post && area === "assistant" && path.length === 1) return ok(await draftAssistant(actor, await body(request)));
  if (get && area === "search" && path.length === 1) return ok(await recordSearch(actor, (params.get("q") ?? "").trim().slice(0, 120), params.get("kind") ?? undefined));
  if (get && area === "calendar" && key === "ics" && path.length === 2) {
    const month = z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/).parse(params.get("month"));
    return new Response(await calendarFile(actor, month), { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": "attachment; filename=schoolbridge-" + month + ".ics", "Cache-Control": "private, no-store" } });
  }
  if (area === "records" && key) {
    if (path.length === 2 && get) return ok(await listRecords(actor, key, Object.fromEntries(params)));
    if (path.length === 2 && post) {
      return ok(serialise(await createRecord(actor, key, await body(request), idempotency(request))), 201);
    }
    if (path.length === 3 && get && id === "export") return exportRecords(actor, key, Object.fromEntries(params), params.get("format") ?? "csv");
    if (path.length === 3 && get && id === "template") return importTemplate(actor, key);
    if (path.length === 3 && get && id === "assignees") return ok(await listAssignable(actor, key));
    if (path.length === 3 && post && id === "bulk") return ok(await bulkRecords(actor, key, await body(request)));
    if (path.length === 3 && post && id === "archive") {
      const input = z.object({ ids: z.array(uuid).min(1).max(50) }).parse(await body(request));
      await archiveRecords(actor, key, input.ids);
      return ok({ archived: input.ids.length });
    }
    if (path.length === 3 && post && id === "views") {
      const input = z.object({ name: z.string().trim().min(1).max(70), query: z.record(z.string(), z.unknown()) }).parse(await body(request));
      return ok(await saveView(actor, key, input.name, input.query), 201);
    }
    if (path.length === 4 && post && id === "import" && ["preview", "commit"].includes(action)) return ok(await transferImport(actor, key, request, action === "commit"));
    if (id) {
      const recordId = validId(id);
      if (path.length === 3 && get) return ok(await recordDetail(actor, key, recordId));
      if (path.length === 3 && patch) {
        const input = z.object({ version, record: z.unknown() }).parse(await body(request));
        return ok(serialise(await editRecord(actor, key, recordId, input.version, input.record)));
      }
      if (path.length === 4 && post && action === "transition") {
        const input = z.object({ target: stateKey, version }).parse(await body(request));
        return ok(await transitionRecord(actor, key, recordId, input.version, input.target));
      }
      if (path.length === 4 && post && action === "merge" && key === "contacts") return ok(await mergeContacts(actor, recordId, await body(request)));
      if (path.length === 4 && post && action === "note") {
        const input = z.object({ note: z.string().trim().min(1).max(5000) }).parse(await body(request));
        await postNote(actor, key, recordId, input.note); return ok({ saved: true }, 201);
      }
      if (path.length === 4 && post && action === "calendar-sync") return ok(await syncGoogleEvent(actor, key, recordId));
      if (path.length === 4 && post && action === "reminder") return ok(await ownerReminder(actor, key, recordId), 201);
      if (path.length === 4 && get && action === "invoice" && key === "finance") return invoiceFile(actor, recordId);
      if (path.length === 4 && post && action === "send" && key === "communications") { await queueCommunication(actor, recordId); return ok({ queued: true }, 202); }
      if (path.length === 4 && get && action === "registrations" && key === "events") return ok(await eventRegistrations(actor, recordId, z.coerce.number().int().min(1).max(5000).catch(1).parse(params.get("page"))));
      if (path.length === 4 && post && action === "registrations" && key === "events") return ok(await operateRegistration(actor, recordId, await body(request)));
      if (path.length === 5 && get && action === "certificates" && key === "events") {
        return new Response(Buffer.from(await certificatePdf(actor, recordId, validId(arg))), { headers: { "Content-Type": "application/pdf", "Content-Disposition": "attachment; filename=certificate.pdf", "Cache-Control": "private, no-store" } });
      }
      if (path.length === 4 && post && action === "files" && key === "documents") return ok(await uploadDocument(actor, recordId, request), 201);
      if (path.length === 5 && get && action === "files" && key === "documents") return downloadDocument(actor, recordId, z.coerce.number().int().positive().parse(arg));
    }
  }
  if (area === "administration") {
    if (path.length === 1 && get) return ok(await adminOverview(actor));
    if (path.length === 2 && key === "members" && post) return ok(await createMember(actor, await body(request)), 201);
    if (path.length === 3 && key === "members" && patch) return ok(await updateMember(actor, validId(id), await body(request)));
    if (path.length === 2 && key === "roles" && post) return ok(await saveRole(actor, await body(request)), 201);
    if (path.length === 3 && key === "roles" && patch) return ok(await saveRole(actor, await body(request), validId(id)));
    if (path.length === 3 && key === "fields" && post) { await saveCustomField(actor, id, await body(request)); return ok({ saved: true }); }
    if (path.length === 3 && key === "stages" && post) return ok(await saveStage(actor, id, await body(request)));
  }
  if (area === "approvals" && path.length === 2 && post) { await decideApproval(actor, validId(key), await body(request)); return ok({ saved: true }); }
  if (area === "settings" && key === "profile" && path.length === 2 && post) { await saveOrganisationProfile(actor, await body(request)); return ok({ saved: true }); }
  if (area === "settings" && key === "approval-levels" && path.length === 2 && post) { await saveApprovalLevels(actor, await body(request)); return ok({ saved: true }); }
  if (area === "automation" && key === "rules" && post && path.length <= 3) return ok(await saveRule(actor, await body(request), id ? validId(id) : undefined));
  if (area === "automation" && key === "retry" && path.length === 3 && post) { await retryJob(actor, validId(id)); return ok({ queued: true }, 202); }
  throw new HttpError(404, "API route not found.");
}

async function route(request: Request, context: Params) {
  try { return await handle(request, context); } catch (error) { return respondError(error); }
}
export const GET = route;
export const POST = route;
export const PATCH = route;
