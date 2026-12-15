import { z } from "zod";
import { allow, type Actor } from "./auth";
import { db } from "./db";
import { HttpError } from "./errors";
import { getRecord, log } from "./records";

export async function mergeContacts(actor: Actor, targetId: string, raw: unknown) {
  allow(actor, "contacts", "manage");
  const input = z.object({ sourceId: z.uuid(), targetVersion: z.number().int().positive() }).parse(raw);
  if (targetId === input.sourceId) throw new HttpError(422, "Choose a different duplicate contact.");
  return db.$transaction(async tx => {
    for (const id of [targetId, input.sourceId].sort()) {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id}, 71))::text`;
    }
    const [target, source] = await Promise.all([
      getRecord(actor, "contacts", targetId, "edit", tx), getRecord(actor, "contacts", input.sourceId, "delete", tx),
    ]);
    const edges = await tx.recordLink.findMany({ where: { organisationId: actor.orgId,
      OR: [{ sourceId: source.id }, { targetId: source.id }] }, take: 501 });
    if (edges.length > 500) throw new HttpError(422, "This contact has more than 500 linked records. Use a staged migration.");
    const targetUpdated = await tx.record.updateMany({ where: { id: target.id, organisationId: actor.orgId, version: input.targetVersion, archivedAt: null },
      data: { updatedBy: actor.userId, version: { increment: 1 } } });
    const sourceArchived = await tx.record.updateMany({ where: { id: source.id, organisationId: actor.orgId, version: source.version, archivedAt: null },
      data: { archivedAt: new Date(), updatedBy: actor.userId, version: { increment: 1 } } });
    if (!targetUpdated.count || !sourceArchived.count) throw new HttpError(409, "A contact changed. Refresh and try again.");
    const relations = edges.flatMap(edge => {
      const from = edge.sourceId === source.id ? target.id : edge.sourceId;
      const to = edge.targetId === source.id ? target.id : edge.targetId;
      return from !== to ? [{ organisationId: actor.orgId, sourceId: from, targetId: to, relation: edge.relation }] : [];
    });
    await tx.recordLink.createMany({ data: relations, skipDuplicates: true });
    await tx.recordLink.deleteMany({ where: { organisationId: actor.orgId, OR: [{ sourceId: source.id }, { targetId: source.id }] } });
    await log(tx, actor, source.id, "contact-archived-after-merge", { targetId: target.id }, true);
    await log(tx, actor, target.id, "contact-merged", { sourceId: source.id, links: relations.length }, true);
    await log(tx, actor, target.id, "merged-duplicate", { sourceId: source.id });
    return { merged: true };
  }, { timeout: 20_000 });
}
