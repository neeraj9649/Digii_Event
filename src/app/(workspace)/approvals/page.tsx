import Link from "next/link";
import { notFound } from "next/navigation";
import { DecideApproval } from "@/components/operations";
import { approvalInbox } from "@/server/admin";
import { can, pageActor, recordScope } from "@/server/auth";
import { db } from "@/server/db";
import { dateLabel } from "@/server/overview";

export default async function Page() {
  const actor = await pageActor();
  if (!can(actor, "approvals", "view")) notFound();
  const rows = await approvalInbox(actor);
  const entries = await Promise.all(rows.map(async row => {
    const [approve, reject] = row.state === "PENDING" && row.requestedBy !== actor.userId ? await Promise.all([
      db.record.count({ where: { ...recordScope(actor, row.record.kind, "approve"), id: row.recordId } }),
      db.record.count({ where: { ...recordScope(actor, row.record.kind, "reject"), id: row.recordId } }),
    ]) : [0, 0];
    return { ...row, approve: !!approve, reject: !!reject };
  }));
  return <><div className="page-heading"><h1>Approvals</h1></div><section className="panel section-panel"><h2>Approval inbox</h2>
    {entries.length ? <div className="table-scroll"><table><thead><tr><th>Record</th><th>Requested stage</th><th>Level</th><th>State</th><th>Requested</th><th>Action</th></tr></thead>
      <tbody>{entries.map(row => <tr key={row.id}><td><Link href={"/records/" + row.record.kind + "/" + row.recordId}>{row.record.title}</Link></td>
        <td>{row.targetStatus.replaceAll("-", " ")}</td><td>{row.level} / {row.totalLevels}</td><td>{row.state}</td><td>{dateLabel(row.requestedAt, actor.timezone)}</td>
        <td>{row.approve || row.reject ? <details><summary className="button small">Review</summary><DecideApproval id={row.id} approve={row.approve} reject={row.reject}/></details> : "—"}</td></tr>)}</tbody></table></div>
      : <p className="muted">There are no approval requests in your scope.</p>}</section></>;
}
