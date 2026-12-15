import { notFound } from "next/navigation";
import { ActionForm, RuleEditor } from "@/components/operations";
import { modules } from "@/lib/modules";
import { can, pageActor } from "@/server/auth";
import { db } from "@/server/db";
import { jobOverview } from "@/server/jobs";
import { dateLabel } from "@/server/overview";

export default async function Page() {
  const actor = await pageActor();
  if (!can(actor, "automation", "view")) notFound();
  const manage = can(actor, "automation", "manage");
  const [rules, jobs] = await jobOverview(actor);
  const staff = manage ? await db.membership.findMany({ where: { organisationId: actor.orgId, active: true, portalKind: null },
    select: { userId: true, user: { select: { name: true } } }, take: 200 }) : [];
  const members = staff.map(member => ({ id: member.userId, name: member.user.name }));
  return <><div className="page-heading"><h1>Automation</h1></div><div className="stack">
    <section className="panel section-panel"><h2>Rules</h2>{rules.length ? <ul className="timeline">{rules.map(rule => <li key={rule.id}><details>
      <summary>{rule.title} · {rule.kind} · {rule.active ? "Enabled" : "Paused"}</summary>
      {manage ? <RuleEditor moduleOptions={modules} members={members} rule={rule}/> : <p>{rule.trigger} → {rule.action}</p>}
    </details></li>)}</ul> : <p className="muted">No rules configured.</p>}</section>
    {manage && <section className="panel section-panel"><h2>Create rule</h2><RuleEditor moduleOptions={modules} members={members}/></section>}
    <section className="panel section-panel"><h2>Execution history</h2>{jobs.length ? <div className="table-scroll"><table>
      <thead><tr><th>Type</th><th>State</th><th>Scheduled</th><th>Attempts</th><th>Details</th></tr></thead><tbody>
        {jobs.map(job => <tr key={job.id}><td>{job.type}</td><td>{job.state}</td><td>{dateLabel(job.runAt, actor.timezone)}</td><td>{job.attempts}</td>
          <td>{job.lastError || "—"}{manage && job.state === "FAILED" && <ActionForm endpoint={"/api/automation/retry/" + job.id} submit="Retry"/>}</td></tr>)}
      </tbody></table></div> : <p className="muted">No jobs have run.</p>}</section>
  </div></>;
}
