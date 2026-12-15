import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { RecordForm, type Option } from "@/components/record-form";
import { moduleFor } from "@/lib/modules";
import { uuid } from "@/lib/validation";
import { listAssignable } from "@/server/admin";
import { configuredModule } from "@/server/custom-fields";
import { can, pageActor } from "@/server/auth";
import { HttpError } from "@/server/errors";
import { getRecord, recordDetail } from "@/server/records";

export default async function EditRecord({ params }: { params: Promise<{ kind: string; id: string }> }) {
  const actor = await pageActor();
  const { kind, id } = await params;
  const base = moduleFor(kind);
  if (!base || !uuid.safeParse(id).success || !can(actor, kind, "edit")) notFound();
  const definition = await configuredModule(actor.orgId, kind);
  try { await getRecord(actor, kind, id, "edit"); } catch (error) { if (error instanceof HttpError) notFound(); throw error; }
  const [detail, members] = await Promise.all([recordDetail(actor, kind, id), can(actor, kind, "assign") ? listAssignable(actor, kind) : null]);
  const links: Record<string, Option[]> = {};
  for (const item of detail.outgoing) if (definition.links.some(link => link.key === item.relation)) (links[item.relation] ??= []).push({ id: item.id, title: item.title });
  return <><Link href={"/records/" + kind + "/" + id} className="back-link"><ArrowLeft size={15}/> {detail.record.title}</Link>
    <div className="page-heading"><h1>Edit {definition.singular.toLowerCase()}</h1></div>
    <RecordForm module={definition} members={members} existing={{ record: detail.record, links, assignees: detail.assignees }}/></>;
}
