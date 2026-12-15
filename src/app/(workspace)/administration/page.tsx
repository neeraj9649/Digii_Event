import { notFound } from "next/navigation";
import { Administration } from "@/components/operations";
import { modules } from "@/lib/modules";
import { administrativeModules } from "@/lib/policy";
import { adminOverview } from "@/server/admin";
import { can, pageActor } from "@/server/auth";

export default async function Page() {
  const actor = await pageActor();
  if (!can(actor, "administration", "manage")) notFound();
  const data = await adminOverview(actor);
  return <><div className="page-heading"><div><h1>Administration</h1><p>Manage access to {actor.orgName}.</p></div></div>
    <Administration {...data} ownId={actor.userId} moduleOptions={[...modules.map(({ kind, label }) => ({ kind, label })),
      ...administrativeModules.map(kind => ({ kind, label: kind[0].toUpperCase() + kind.slice(1) }))]}/></>;
}
