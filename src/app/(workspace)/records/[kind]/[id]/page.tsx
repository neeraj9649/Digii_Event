import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Plus } from "lucide-react";
import { ActionForm, MergeContact } from "@/components/operations";
import { googleConfigured } from "@/server/google-calendar";
import { FileUpload, RecordActions, RecordNote, RegistrationAction } from "@/components/record-actions";
import { badgeClass } from "@/lib/badges";
import { moduleFor, modules } from "@/lib/modules";
import { transitionChoices } from "@/lib/workflows";
import { uuid } from "@/lib/validation";
import { schoolAssessment } from "@/lib/school-health";
import { configuredModule } from "@/server/custom-fields";
import { can, pageActor } from "@/server/auth";
import { integrations } from "@/server/delivery";
import { HttpError } from "@/server/errors";
import { eventRegistrations } from "@/server/events";
import { dateLabel } from "@/server/overview";
import { getRecord, recordDetail, stageOptions } from "@/server/records";

const schoolChildren = ["contacts", "communications", "meetings", "events", "tasks", "documents", "proposals", "partnerships", "opportunities", "finance"];
const eventChildren = ["agenda", "invitations", "teams", "tasks", "event-checklists", "event-issues", "event-feedback", "event-reports", "deliverables", "finance", "marketing", "documents"];

export default async function RecordPage({ params, searchParams }: { params: Promise<{ kind: string; id: string }>; searchParams: Promise<{ tab?: string; page?: string }> }) {
  const actor = await pageActor();
  const { kind, id } = await params;
  const query = await searchParams;
  const base = moduleFor(kind);
  if (!base || !uuid.safeParse(id).success || !can(actor, kind, "view")) notFound();
  const definition = await configuredModule(actor.orgId, kind);
  const detail = await recordDetail(actor, kind, id).catch(error => {
    if (error instanceof HttpError && error.status < 500) notFound();
    throw error;
  });
  const { record } = detail;
  const scopedPermission = (permission: "edit" | "delete" | "approve" | "reject") => can(actor, kind, permission)
    ? getRecord(actor, kind, id, permission).then(() => true).catch((error: unknown) => { if (error instanceof HttpError && [403, 404].includes(error.status)) return false; throw error; })
    : false;
  const [edit, archive, approve, reject, stageList] = await Promise.all([
    scopedPermission("edit"), scopedPermission("delete"), scopedPermission("approve"), scopedPermission("reject"), stageOptions(actor.orgId, kind),
  ]);
  const root = "/records/" + kind + "/" + id;
  const tabs = [["overview", "Overview"], ["relationships", "Relationships"], ["activity", "Activity timeline"]];
  const childKinds = kind === "schools" ? schoolChildren : kind === "events" ? eventChildren : [];
  for (const child of childKinds) if (can(actor, child, "view")) tabs.splice(tabs.length - 1, 0, [child, moduleFor(child)!.label]);
  if (kind === "events") tabs.splice(2, 0, ["registrations", "Registration & attendance"]);
  if (kind === "documents") tabs.splice(2, 0, ["files", "File versions"]);
  if (detail.approvals.length) tabs.push(["approvals", "Approvals"]);
  const tab = tabs.some(item => item[0] === query.tab) ? query.tab : "overview";
  const status = stageList.find(stage => stage.key === record.status)?.label ?? record.status.replaceAll("-", " ");
  const relationships = [...detail.outgoing, ...detail.incoming].filter((item, index, all) => all.findIndex(value => value.id === item.id) === index);
  const spec = moduleFor(tab ?? "");
  const related = tab === "relationships" ? relationships : relationships.filter(item => item.kind === tab);
  const matching = spec?.links.find(link => link.kind === kind);
  const pageNumber = Math.max(1, Math.min(Number.parseInt(query.page ?? "1", 10) || 1, 5000));
  const registrations = tab === "registrations" ? await eventRegistrations(actor, id, pageNumber) : null;
  const info = record.details as Record<string, string | number | boolean | null>;
  const viewDetails = (value: string | number | boolean | null) => typeof value === "boolean" ? (value ? "Yes" : "No") : String(value ?? "—");
  const nested = modules.filter(item => can(actor, item.kind, "create") && item.links.some(link => link.kind === kind))
    .map(item => ({ module: item, relation: item.links.find(link => link.kind === kind)!.key }));
  const panel = tab === "overview" || tab === "activity" || tab === "approvals" || registrations || tab === "files";
  const assessment = kind === "schools" ? schoolAssessment(record, info, relationships, new Date().getTime()) : null;

  return <>
    <Link href={"/records/" + kind} className="back-link"><ArrowLeft size={15}/> {definition.label}</Link>
    <div className="page-heading record-heading"><div><h1>{record.title}</h1><div className="button-row"><span className={badgeClass(record.status)}>{status}</span>
      {record.city && <span className="muted">{record.city}</span>}</div></div>
      {nested.length > 0 && <details className="dropdown"><summary className="button"><Plus size={16}/> Add related record</summary><div className="dropdown-menu">
        {nested.slice(0, 16).map(item => <Link key={item.module.kind} href={"/records/" + item.module.kind + "/new?related=" + id + "&relation=" + item.relation}>{item.module.singular}</Link>)}
      </div></details>}
    </div>
    <RecordActions key={record.version} kind={kind} id={id} version={record.version} stages={transitionChoices(definition, record.status, stageList)}
      editable={edit && !(kind === "finance" && ["approved", "posted", "voided"].includes(record.status))}
      removable={archive && !(kind === "finance" && ["approved", "posted", "voided"].includes(record.status))}
      sendable={kind === "communications" && record.status === "approved" && approve}/>
    {edit && ["events", "meetings"].includes(kind) && record.startAt && record.dueAt && googleConfigured(actor.slug) &&
      <ActionForm endpoint={"/api" + root + "/calendar-sync"} submit="Sync to Google Calendar" done="Google Calendar sync confirmed."/>}
    {kind === "finance" && record.status === "posted" && info.category === "Invoice" &&
      <div className="button-row"><a className="button" href={"/api" + root + "/invoice"}>Download invoice PDF</a></div>}
    {kind === "finance" && record.status === "approved" && edit && approve && <FinancePost id={id} version={record.version}/>}
    <nav className="tabs" aria-label="Record sections">{tabs.map(([key, label]) => <Link href={root + (key === "overview" ? "" : "?tab=" + key)}
      aria-current={tab === key ? "page" : undefined} key={key}>{label}</Link>)}</nav>
    {tab === "overview" && <div className="stack">
      <section className="panel section-panel"><h2>{definition.singular} details</h2><dl className="detail-grid">
        <div><dt>Record ID</dt><dd><code>{id}</code></dd></div><div><dt>Updated</dt><dd>{dateLabel(record.updatedAt, actor.timezone)}</dd></div>
        {definition.schedule && <div><dt>{definition.schedule}</dt><dd>{dateLabel(record.startAt, actor.timezone)}</dd></div>}
        {definition.deadline && <div><dt>{definition.deadline}</dt><dd>{dateLabel(record.dueAt, actor.timezone)}</dd></div>}
        {definition.money && <div><dt>{definition.money}</dt><dd>{record.amount ? record.currency + " " + record.amount : "—"}</dd></div>}
        {kind === "attendance" && record.startAt && record.dueAt && <div><dt>Working hours</dt><dd>{((Date.parse(record.dueAt) - Date.parse(record.startAt)) / 3_600_000).toFixed(2)}</dd></div>}
        {kind === "opportunities" && record.amountMinor && typeof info.probability === "number" && <div><dt>Weighted forecast (minor units)</dt><dd>{String(BigInt(record.amountMinor) * BigInt(info.probability) / 100n)}</dd></div>}
        {record.description && <div className="wide"><dt>Description</dt><dd>{record.description}</dd></div>}
        {definition.fields.filter(field => info[field.key] !== undefined).map(field => <div key={field.key}><dt>{field.label}</dt><dd>{viewDetails(info[field.key])}</dd></div>)}
      </dl></section>
      {kind === "contacts" && edit && can(actor, kind, "manage") && <MergeContact id={id} version={record.version}/>}
      {assessment && <section className="panel section-panel"><h2>Relationship health <span className="badge">{assessment.score}/100</span></h2>
        <dl className="detail-grid">{assessment.factors.map(factor => <div key={factor.label}><dt>{factor.label}</dt><dd>{factor.value} points</dd></div>)}</dl></section>}
    </div>}
    {tab === "activity" && <section className="panel section-panel"><h2>Activity timeline</h2>
      {detail.activity.length ? <ul className="timeline">{detail.activity.map(item => <li key={item.id}><strong className="activity-type">{item.action.replaceAll("-", " ")}</strong>
        <small> · {dateLabel(item.occurredAt, actor.timezone)}</small>
        {item.changes && typeof item.changes === "object" && !Array.isArray(item.changes) && "note" in item.changes && <p>{String(item.changes.note)}</p>}
        {item.changes && typeof item.changes === "object" && !Array.isArray(item.changes) && "from" in item.changes && <p>{String(item.changes.from)} → {String(item.changes.to)}</p>}
      </li>)}</ul> : <p className="muted">No activity recorded.</p>}
      {edit && <RecordNote url={"/api" + root + "/note"}/>}
    </section>}
    {tab === "approvals" && <section className="panel section-panel"><h2>Approval history</h2><div className="table-scroll"><table>
      <thead><tr><th>Requested stage</th><th>Level</th><th>Status</th><th>Requested</th><th>Decision note</th></tr></thead><tbody>
      {detail.approvals.map(item => <tr key={item.id}><td>{item.targetStatus.replaceAll("-", " ")}</td><td>{item.level} of {item.totalLevels}</td><td>{item.state}</td><td>{dateLabel(item.requestedAt, actor.timezone)}</td><td>{item.decisionNote || "—"}</td></tr>)}</tbody>
    </table></div></section>}
    {registrations && <section className="panel section-panel"><div className="panel-heading"><div><h2>Registration & attendance</h2>
      <p>{registrations.totals.map(row => row.status.toLowerCase().replaceAll("_", " ") + " " + row._sum.partySize).join(" · ") || "No registrations yet."}</p></div>
      {detail.eventData?.registrationOpen && <Link className="button" href={"/register/" + detail.eventData.publicKey}>Open registration page</Link>}
    </div>
      {edit && record.status === "live" && <RegistrationAction endpoint={"/api" + root + "/registrations"} actions={[{ value: "check-in", label: "Check in" }]}/>}
      {registrations.rows.length > 0 && <div className="table-scroll"><table><thead><tr><th>Registration</th><th>Group size</th><th>Status</th><th>Reference</th><th>Certificate</th><th>Actions</th></tr></thead>
        <tbody>{registrations.rows.slice(0, 30).map(row => {
          const certificate = row.certificates.find(item => !item.revokedAt);
          const actions = [
            ...(approve && ["PENDING", "WAITLISTED"].includes(row.status) ? [{ value: "confirm", label: "Confirm" }] : []),
            ...(reject && ["PENDING", "WAITLISTED", "CONFIRMED"].includes(row.status) ? [{ value: "reject", label: "Reject" }] : []),
            ...(edit && record.status === "live" && row.status === "CONFIRMED" ? [{ value: "check-in", label: "Check in" }] : []),
            ...(approve && !certificate && row.status === "CHECKED_IN" && ["completed", "reporting-pending", "financial-settlement-pending", "closed"].includes(record.status) ? [{ value: "certificate", label: "Issue certificate" }] : []),
            ...(approve && certificate ? [{ value: "revoke-certificate", label: "Revoke certificate" }] : []),
          ];
          return <tr key={row.id}><td>{row.displayName}</td><td>{row.partySize}</td><td>{row.status}</td><td><code>{row.reference}</code></td>
            <td>{certificate ? <a href={"/api" + root + "/certificates/" + certificate.verificationKey}>Download PDF</a> : "—"}</td>
            <td><RegistrationAction endpoint={"/api" + root + "/registrations"} reference={row.reference} actions={actions}/></td></tr>;
        })}</tbody></table></div>}
      <div className="pagination">{pageNumber > 1 && <Link className="button small" href={root + "?tab=registrations&page=" + (pageNumber - 1)}>Previous</Link>}
        {registrations.rows.length > 30 && <Link className="button small" href={root + "?tab=registrations&page=" + (pageNumber + 1)}>Next</Link>}</div>
    </section>}
    {tab === "files" && <section className="panel section-panel"><h2>File versions</h2>
      {detail.document.length ? <ul className="timeline">{detail.document.map(file => <li key={file.number}><a href={"/api" + root + "/files/" + file.number}>{file.fileName}</a>
        <small> · Version {file.number} · {dateLabel(file.createdAt, actor.timezone)}</small></li>)}</ul> : <p className="muted">No files uploaded.</p>}
      {!integrations().storage ? <p className="notice">Private storage is unconfigured. Set S3_BUCKET and S3_REGION.</p> : edit && record.status !== "approved" && <FileUpload url={"/api" + root + "/files"}/>}
    </section>}
    {!panel && <section className="panel section-panel"><div className="panel-heading"><div><h2>{spec?.label ?? "Linked records"}</h2></div>
      <div className="button-row">{spec && <Link className="button" href={"/records/" + spec.kind + "?relationId=" + id}>View all linked</Link>}
        {spec && matching && can(actor, spec.kind, "create") && <Link className="button primary" href={"/records/" + spec.kind + "/new?related=" + id + "&relation=" + matching.key}>Add {spec.singular.toLowerCase()}</Link>}</div></div>
      {related.length ? <div className="table-scroll"><table><thead><tr><th>Name</th><th>Module</th><th>Status</th></tr></thead><tbody>{related.map(item =>
        <tr key={item.id}><td><Link href={"/records/" + item.kind + "/" + item.id}>{item.title}</Link></td><td>{moduleFor(item.kind)?.label ?? item.kind}</td><td>{item.status.replaceAll("-", " ")}</td></tr>)}</tbody></table></div>
        : <p className="muted">No linked records.</p>}
    </section>}
  </>;
}

function FinancePost({ id, version }: { id: string; version: number }) {
  return <RecordActions kind="finance" id={id} version={version} stages={[{ key: "posted", label: "Post to ledger" }]} editable removable={false} sendable={false}/>;
}
