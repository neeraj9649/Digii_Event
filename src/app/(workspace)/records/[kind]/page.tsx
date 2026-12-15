import { notFound } from "next/navigation";
import { RecordList } from "@/components/record-list";
import { moduleFor } from "@/lib/modules";
import type { ListingQuery } from "@/lib/validation";
import { can, pageActor } from "@/server/auth";
import { db } from "@/server/db";
import { listRecords } from "@/server/records";
import { supportsImport } from "@/server/transfers";

export default async function Records({ params, searchParams }: { params: Promise<{ kind: string }>; searchParams: Promise<Record<string, string>> }) {
  const actor = await pageActor();
  const { kind } = await params;
  if (!moduleFor(kind) || !can(actor, kind, "view")) notFound();
  const query = await searchParams;
  const [result, views] = await Promise.all([
    listRecords(actor, kind, query),
    db.savedView.findMany({ where: { organisationId: actor.orgId, userId: actor.userId, kind }, orderBy: { name: "asc" }, take: 25 }),
  ]);
  return <RecordList key={JSON.stringify(result.filter)} {...result} views={views.map(view => ({ name: view.name, query: view.query as ListingQuery }))}
    canCreate={can(actor, kind, "create")} canEdit={can(actor, kind, "edit")} canAssign={can(actor, kind, "assign")} canArchive={can(actor, kind, "delete")}
    canExport={can(actor, kind, "export")} canImport={supportsImport(kind) && can(actor, kind, "import")} timezone={actor.timezone}/>;
}
