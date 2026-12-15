import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { RecordForm, type Option } from "@/components/record-form";
import { moduleFor } from "@/lib/modules";
import { uuid } from "@/lib/validation";
import { listAssignable } from "@/server/admin";
import { configuredModule } from "@/server/custom-fields";
import { can, pageActor } from "@/server/auth";
import { getRecord } from "@/server/records";

export default async function NewRecord({ params, searchParams }: { params: Promise<{ kind: string }>; searchParams: Promise<{ related?: string; relation?: string }> }) {
  const actor = await pageActor();
  const { kind } = await params;
  const query = await searchParams;
  const base = moduleFor(kind);
  if (!base || !can(actor, kind, "create")) notFound();
  const definition = await configuredModule(actor.orgId, kind);
  const members = can(actor, kind, "assign") ? await listAssignable(actor, kind) : null;
  const preset: Record<string, Option[]> = {};
  const link = definition.links.find(item => item.key === query.relation);
  if (link && query.related && uuid.safeParse(query.related).success && can(actor, link.kind, "view")) {
    const target = await getRecord(actor, link.kind, query.related).catch(() => null);
    if (target) preset[link.key] = [{ id: target.id, title: target.title }];
  }
  return <><Link href={"/records/" + kind} className="back-link"><ArrowLeft size={15}/> {definition.label}</Link>
    <div className="page-heading"><h1>New {definition.singular.toLowerCase()}</h1></div><RecordForm module={definition} members={members} preset={preset}/></>;
}
