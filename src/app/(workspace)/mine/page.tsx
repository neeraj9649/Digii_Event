import Link from "next/link";
import { AttendanceActions } from "@/components/operations";
import { can, pageActor } from "@/server/auth";
import { listRecords } from "@/server/records";
import { dateLabel } from "@/server/overview";
export default async function Page() {
  const actor = await pageActor();
  const kinds = ["tasks", "meetings", "schools", "events", "attendance", "leave", "daily-reports"].filter(kind => can(actor, kind, "view"));
  const groups = await Promise.all(kinds.map(kind => listRecords(actor, kind, { assigned: "me" })));
  return <><div className="page-heading"><div><h1>My Workspace</h1><p>Assignments and activity for {actor.name}.</p></div></div>
    <div className="stack">{can(actor, "attendance", "create") && <AttendanceActions canCheckIn canCheckOut={can(actor, "attendance", "edit")}/>}
    <div className="section-columns">{groups.map(group => <section className="panel section-panel" key={group.module.kind}>
      <div className="panel-heading"><h2>{group.module.label}</h2><Link href={"/records/" + group.module.kind + "?assigned=me"}>View all</Link></div>
      {group.records.length ? <ul className="timeline">{group.records.slice(0, 5).map(record => <li key={record.id}>
        <Link href={"/records/" + record.kind + "/" + record.id}>{record.title}</Link> <small>{record.dueAt ? dateLabel(record.dueAt, actor.timezone) : record.status.replaceAll("-", " ")}</small>
      </li>)}</ul> : <p className="muted">No assigned records.</p>}
      {can(actor, group.module.kind, "create") && <Link className="button small" href={"/records/" + group.module.kind + "/new"}>New {group.module.singular.toLowerCase()}</Link>}
    </section>)}</div></div></>;
}
