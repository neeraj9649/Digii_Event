import Link from "next/link";
import { Icon } from "@/components/icons";
import { modules } from "@/lib/modules";
import { can, pageActor } from "@/server/auth";
export default async function Page() {
  const actor = await pageActor();
  return <><div className="page-heading"><h1>Module directory</h1></div><div className="module-directory">
    {modules.filter(module => can(actor, module.kind, "view")).map(module => <Link className="panel" key={module.kind} href={"/records/" + module.kind}>
      <Icon name={module.icon}/>{module.label}</Link>)}
  </div></>;
}
