import { redirect } from "next/navigation";
import { GraduationCap } from "lucide-react";
import { PortalAvailability, PortalRequest, PortalRowAction } from "@/components/operations";
import { pageActor } from "@/server/auth";
import { dateLabel } from "@/server/overview";
import { portalData } from "@/server/portals";

export default async function Page() {
  const actor = await pageActor();
  if (!actor.portalKind) redirect("/");
  const data = await portalData(actor).catch(() => null);
  return <main className="portal-shell stack"><header className="page-heading"><div className="login-brand"><GraduationCap size={27}/> SchoolBridge</div>
    <form action={async () => { "use server"; const { signOut } = await import("@/server/auth"); await signOut(); redirect("/login"); }}><button className="button">Sign out</button></form></header>
    {!data ? <section className="panel section-panel"><h1>Portal unavailable</h1><p>Contact your organisation administrator.</p></section> : <>
      <div><h1>{data.subject.title}</h1><p className="muted">{actor.orgName}{data.subject.city ? " · " + data.subject.city : ""}</p></div>
      <section className="panel section-panel"><h2>{data.kind === "speaker" ? "Invitations and availability" : "Your related records"}</h2>
        {data.rows.length ? <div className="table-scroll"><table><thead><tr><th>Title</th><th>Status</th><th>Schedule</th><th>Action</th></tr></thead>
          <tbody>{data.rows.map(row => <tr key={row.id}><td>{row.title}</td><td>{row.status.replaceAll("-", " ")}</td><td>{dateLabel(row.startAt ?? row.dueAt, actor.timezone)}{row.startAt && row.dueAt ? " – " + dateLabel(row.dueAt, actor.timezone) : ""}</td>
            <td>{data.kind === "speaker" && row.kind === "invitations" && row.status === "invited" ? <PortalRowAction kind="speaker" id={row.id}/> :
              data.kind === "school" && row.kind === "events" && row.status === "school-confirmation-pending" ? <PortalRowAction kind="school" id={row.id}/> : "—"}</td></tr>)}</tbody></table></div>
          : <p className="muted">No records are available yet.</p>}
      </section>
      {data.kind === "speaker" && <section className="panel section-panel"><h2>Update availability</h2><PortalAvailability/></section>}
      {data.kind === "school" && <section className="panel section-panel"><h2>Request a programme or support</h2><PortalRequest/></section>}
    </>}
  </main>;
}
