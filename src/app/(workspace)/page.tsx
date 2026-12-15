import Link from "next/link";
import { ArrowRight, CalendarDays, Plus } from "lucide-react";
import { modules } from "@/lib/modules";
import { Icon } from "@/components/icons";
import { can, pageActor } from "@/server/auth";
import { dateLabel, overview, rangeValues, statusLabel, type Range } from "@/server/overview";

const previewIcons: Record<string, string> = { schools: "school", events: "calendar", tasks: "task", partnerships: "handshake", meetings: "calendar", communications: "send" };

export default async function Home({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const actor = await pageActor();
  const raw = (await searchParams).range;
  const range = rangeValues.includes(raw as Range) ? raw as Range : "all";
  const result = await overview(actor, range);
  const mainMetrics = result.counts.slice(0, 4);
  const pipeline = result.pipeline.slice(0, 8);
  const max = Math.max(1, ...pipeline.map(stage => stage.count));
  const total = result.pipeline.reduce((sum, row) => sum + row.count, 0);
  const quick = ["schools", "events", "tasks", "contacts", "sponsors"].flatMap(kind => modules.filter(module => module.kind === kind && can(actor, kind, "create")));
  const monthDay = (value: Date, part: "month" | "day") => new Intl.DateTimeFormat("en", { timeZone: actor.timezone, [part]: part === "month" ? "short" : "2-digit" }).format(value);
  return <>
    <div className="page-heading"><div><h1>Overview</h1><p>School engagement and programme operations.</p></div>
      <div className="heading-actions">
        <details className="dropdown"><summary className="button"><CalendarDays size={17}/>{range === "all" ? "All dates" : "Last " + range + " days"}</summary>
          <div className="dropdown-menu">{rangeValues.map(value => <Link key={value} href={value === "all" ? "/" : "/?range=" + value}>{value === "all" ? "All dates" : "Last " + value + " days"}</Link>)}</div>
        </details>
        {quick.length > 0 && <details className="dropdown"><summary className="button primary"><Plus size={18}/> New record</summary>
          <div className="dropdown-menu">{quick.map(module => <Link key={module.kind} href={"/records/" + module.kind + "/new"}><Icon name={module.icon}/>{module.singular}</Link>)}</div>
        </details>}
      </div>
    </div>
    {mainMetrics.length > 0 && <section aria-label="Key metrics" className="metric-grid">
      {mainMetrics.map(metric => <Link key={metric.label} className="metric panel" href={metric.href}>
        <span className="metric-icon"><Icon name={previewIcons[metric.kind] ?? "report"} size={25}/></span><span><strong>{metric.value.toLocaleString("en-IN")}</strong>
          <span>{metric.label} <ArrowRight size={15}/></span></span>
      </Link>)}
    </section>}
    <div className="overview-grid">
      {can(actor, "schools", "view") && <section className="panel overview-panel"><div className="panel-heading"><div><h2>School acquisition pipeline</h2><p>School engagement by current stage.</p></div>
        <Link className="button small" href="/records/schools?view=board">View pipeline</Link></div>
        {pipeline.length ? <div className="pipeline">{pipeline.map(stage => <Link href={"/records/schools?status=" + stage.key} key={stage.key} className="pipeline-row">
          <span>{stage.label}</span><strong>{stage.count}</strong><span className="bar-track"><i style={{ width: (stage.count / max * 100) + "%" }}/></span>
          <small>{Math.round(stage.count / total * 100)}%</small>
        </Link>)}</div> : <div className="empty compact"><Icon name="school" size={24}/><p>No schools in this date range.</p>
          {can(actor, "schools", "create") && <Link href="/records/schools/new">Add a school</Link>}</div>}
      </section>}
      <section className="panel overview-panel"><div className="panel-heading"><div><h2>Upcoming schedule</h2><p>Scheduled events and meetings.</p></div><Link className="text-link" href="/calendar">View calendar <ArrowRight size={15}/></Link></div>
        {result.schedule.length ? <div className="schedule">{result.schedule.map(row => <Link href={"/records/" + row.kind + "/" + row.id} className="schedule-row" key={row.id}>
          <span className="date-block"><small>{monthDay(row.startAt!, "month")}</small><strong>{monthDay(row.startAt!, "day")}</strong></span>
          <span><strong>{row.title}</strong><small>{row.city || (row.kind === "events" ? "Event" : "Meeting")}</small></span>
          <span className="badge success">{statusLabel(row.kind, row.status)}</span>
        </Link>)}</div> : <div className="empty compact"><CalendarDays size={24}/><p>No upcoming events or meetings.</p><Link href="/calendar">Open calendar</Link></div>}
      </section>
    </div>
    <section className="panel overview-panel activity-panel"><div className="panel-heading"><div><h2>Recent activity</h2><p>Latest updates across schools, events and operations.</p></div></div>
      {result.activity.length ? <div className="table-scroll"><table><thead><tr><th>Activity</th><th>Record</th><th>Date</th></tr></thead><tbody>
        {result.activity.map(row => <tr key={row.id}><td><span className="activity-type"><Icon name={previewIcons[row.record?.kind ?? ""] ?? "file"} size={17}/>{row.action.replaceAll("-", " ")}</span></td>
          <td>{row.record && <Link href={"/records/" + row.record.kind + "/" + row.record.id}>{row.record.title}</Link>}</td><td>{dateLabel(row.occurredAt, actor.timezone)}</td></tr>)}
      </tbody></table></div> : <div className="empty compact"><Icon name="task" size={24}/><p>Record activity will appear here.</p></div>}
    </section>
    {result.counts.length > 4 && <section className="extra-metrics"><h2>Operational metrics</h2><div className="metric-grid secondary">
      {result.counts.slice(4).map(metric => <Link key={metric.label} className="metric panel" href={metric.href}><span><strong>{metric.value.toLocaleString("en-IN")}</strong><span>{metric.label}<ArrowRight size={14}/></span></span></Link>)}
      {can(actor, "events", "view") && <Link className="metric panel" href="/records/events"><span><strong>{result.students.toLocaleString("en-IN")}</strong><span>Students reached<ArrowRight size={14}/></span></span></Link>}
      {result.pending !== null && <Link className="metric panel" href="/approvals"><span><strong>{result.pending}</strong><span>Pending approvals<ArrowRight size={14}/></span></span></Link>}
    </div></section>}
  </>;
}
