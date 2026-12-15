import Link from "next/link";
import { notFound } from "next/navigation";
import { auditPage } from "@/server/admin";
import { can, pageActor } from "@/server/auth";
import { dateLabel } from "@/server/overview";
export default async function Page({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const actor = await pageActor();
  if (!can(actor, "audit", "view")) notFound();
  const page = Math.min(10000, Math.max(1, Number.parseInt((await searchParams).page ?? "1", 10) || 1));
  const rows = await auditPage(actor, page);
  return <><div className="page-heading"><h1>Audit Logs</h1></div><section className="panel section-panel"><div className="table-scroll"><table>
    <thead><tr><th>Action</th><th>Actor ID</th><th>Record ID</th><th>Time</th><th>Changed fields</th></tr></thead><tbody>
    {rows.slice(0, 40).map(row => <tr key={row.id}><td>{row.action}</td><td><code>{row.actorId ?? "System"}</code></td><td><code>{row.recordId ?? "—"}</code></td>
      <td>{dateLabel(row.occurredAt, actor.timezone)}</td><td><code>{JSON.stringify(row.changes)}</code></td></tr>)}</tbody></table></div>
    <div className="pagination"><small>Page {page}</small><div className="button-row">{page > 1 && <Link className="button small" href={"/audit?page=" + (page - 1)}>Previous</Link>}
      {rows.length > 40 && <Link className="button small" href={"/audit?page=" + (page + 1)}>Next</Link>}</div></div></section></>;
}
