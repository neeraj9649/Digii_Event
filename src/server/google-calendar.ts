import { z } from "zod";
import { type Actor, rateLimit } from "./auth";
import { db } from "./db";
import { HttpError } from "./errors";
import { getRecord, log } from "./records";

export function googleConfigured(slug: string) {
  return slug === process.env.GOOGLE_CALENDAR_ORG_SLUG && Boolean(process.env.GOOGLE_CALENDAR_ID &&
    process.env.GOOGLE_CALENDAR_CLIENT_ID && process.env.GOOGLE_CALENDAR_CLIENT_SECRET && process.env.GOOGLE_CALENDAR_REFRESH_TOKEN);
}

export async function syncGoogleEvent(actor: Actor, kind: string, id: string) {
  if (!["events", "meetings"].includes(kind)) throw new HttpError(422, "Only scheduled events and meetings can be synced.");
  await rateLimit("google-sync:" + actor.orgId + ":" + actor.userId, 20, 60_000);
  const record = await getRecord(actor, kind, id, "edit");
  if (!googleConfigured(actor.slug)) throw new HttpError(503, "Google Calendar is unconfigured for this organisation.");
  if (!record.startAt || !record.dueAt || record.startAt >= record.dueAt) throw new HttpError(422, "Set a complete schedule before syncing.");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", signal: AbortSignal.timeout(12_000),
    body: new URLSearchParams({
      grant_type: "refresh_token", refresh_token: process.env.GOOGLE_CALENDAR_REFRESH_TOKEN!,
      client_id: process.env.GOOGLE_CALENDAR_CLIENT_ID!, client_secret: process.env.GOOGLE_CALENDAR_CLIENT_SECRET!,
    }),
  });
  if (!response.ok) throw new HttpError(502, "Google Calendar authorisation failed.");
  const parsed = z.object({ access_token: z.string().min(1) }).parse(await response.json());
  const root = "https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(process.env.GOOGLE_CALENDAR_ID!) + "/events";
  const eventId = "sb" + id.replaceAll("-", "");
  const headers = { Authorization: "Bearer " + parsed.access_token, "Content-Type": "application/json" };
  const body = {
    summary: record.title, start: { dateTime: record.startAt.toISOString(), timeZone: actor.timezone },
    end: { dateTime: record.dueAt.toISOString(), timeZone: actor.timezone },
  };
  const cancelled = ["cancelled", "postponed"].includes(record.status);
  let result;
  if (cancelled) {
    result = await fetch(root + "/" + eventId + "?sendUpdates=none", { method: "DELETE", headers, signal: AbortSignal.timeout(15_000) });
  } else {
    result = await fetch(root + "?sendUpdates=none", {
      method: "POST", headers, signal: AbortSignal.timeout(15_000), body: JSON.stringify({ id: eventId, ...body }),
    });
    if (result.status === 409) result = await fetch(root + "/" + eventId + "?sendUpdates=none", {
      method: "PATCH", headers, signal: AbortSignal.timeout(15_000), body: JSON.stringify(body),
    });
  }
  if (!result.ok && !(cancelled && [404, 410].includes(result.status))) throw new HttpError(502, "Google Calendar did not confirm the sync.");
  await log(db, actor, id, cancelled ? "google-calendar-cancelled" : "google-calendar-synced");
  return { synced: true };
}
