import Link from "next/link";
import { notFound } from "next/navigation";
import { can, pageActor } from "@/server/auth";
import { dateLabel } from "@/server/overview";
import { listRecords } from "@/server/records";

export default async function Page() {
  const actor = await pageActor();
  if (!can(actor, "events", "view")) notFound();
  const states = [{ key: "live", label: "Live now" }, { key: "ready-for-execution", label: "Ready for execution" }, { key: "planning", label: "In planning" }];
  const groups = await Promise.all(states.map(state => listRecords(actor, "events", { status: state.key, sort: "startAt", order: "asc" })));
  return <><div className="page-heading"><div><h1>Event Execution</h1><p>Open the event workspace to coordinate sessions, checklists, issues and attendance.</p></div></div>
    <div className="stack">{groups.map((group, index) => <section className="panel section-panel" key={states[index].key}>
      <div className="panel-heading"><h2>{states[index].label}</h2><Link href={"/records/events?status=" + states[index].key}>View all</Link></div>
      {group.records.length ? <ul className="timeline">{group.records.map(record => <li className="stack" key={record.id}>
        <div><Link className="record-link" href={"/records/events/" + record.id}>{record.title}</Link> <small>{dateLabel(record.startAt, actor.timezone)}</small></div>
        <div className="button-row"><Link className="button small" href={"/records/events/" + record.id + "?tab=registrations"}>Attendance</Link>
          {can(actor, "agenda", "view") && <Link className="button small" href={"/records/events/" + record.id + "?tab=agenda"}>Agenda</Link>}
          {can(actor, "event-checklists", "view") && <Link className="button small" href={"/records/events/" + record.id + "?tab=event-checklists"}>Checklists</Link>}
          {can(actor, "event-issues", "view") && <Link className="button small" href={"/records/events/" + record.id + "?tab=event-issues"}>Issues</Link>}
        </div></li>)}</ul> : <p className="muted">No events in this stage.</p>}
    </section>)}</div></>;
}
