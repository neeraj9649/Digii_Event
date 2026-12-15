import { z } from "zod";
import { type Actor, allow, recordScope, writableScope } from "./auth";
import { db } from "./db";
import { HttpError } from "./errors";
import { log } from "./records";

const choice = z.object({ action: z.enum(["in", "out"]), mode: z.enum(["Office", "Field visit", "Work from home"]).optional() });

export async function attendanceAction(actor: Actor, raw: unknown) {
  const input = choice.parse(raw);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: actor.timezone, dateStyle: "short" }).format(new Date());
  const key = actor.userId + ":" + day;
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${actor.orgId + actor.userId}, 41))::text`;
    if (input.action === "in") {
      allow(actor, "attendance", "create");
      if (!writableScope(actor, "attendance", { ownerId: actor.userId, city: actor.city, departmentId: actor.departmentId, programmeId: actor.programmeId })) {
        throw new HttpError(403, "Attendance falls outside your creation scope.");
      }
      const ongoing = await tx.record.findFirst({ where: { organisationId: actor.orgId, kind: "attendance", archivedAt: null,
        ownerId: actor.userId, status: "checked-in", uniqueKey: { startsWith: actor.userId + ":" } } });
      if (ongoing) throw new HttpError(409, "You are already checked in. Check out first.");
      const completed = await tx.record.count({ where: { organisationId: actor.orgId, kind: "attendance", uniqueKey: key } });
      if (completed) throw new HttpError(409, "Attendance is already recorded for today.");
      const checkIn = await tx.record.create({ data: { organisationId: actor.orgId, kind: "attendance",
        title: actor.name + " · " + day, status: "checked-in", startAt: new Date(), details: { mode: input.mode ?? "Office" },
        createdBy: actor.userId, updatedBy: actor.userId, ownerId: actor.userId, uniqueKey: key,
        city: actor.city, programmeId: actor.programmeId, departmentId: actor.departmentId } });
      await log(tx, actor, checkIn.id, "checked-in");
      return { status: "checked-in" };
    }
    allow(actor, "attendance", "edit");
    const row = await tx.record.findFirst({ where: { ...recordScope(actor, "attendance", "edit"), ownerId: actor.userId, status: "checked-in", uniqueKey: { startsWith: actor.userId + ":" } } });
    if (!row) throw new HttpError(404, "There is no active check-in for your account.");
    const updated = await tx.record.updateMany({ where: { id: row.id, version: row.version, status: "checked-in" }, data: {
      dueAt: new Date(), status: "checked-out", updatedBy: actor.userId, version: { increment: 1 },
    } });
    if (!updated.count) throw new HttpError(409, "Attendance changed. Refresh and try again.");
    await log(tx, actor, row.id, "checked-out");
    return { status: "checked-out" };
  });
}
