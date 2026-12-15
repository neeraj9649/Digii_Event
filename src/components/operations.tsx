"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { api } from "./transport";
import { Lookup, type Option } from "./record-form";
import { actions, scopes, type Grant } from "@/lib/policy";

export function ActionForm({ endpoint, method = "POST", children, submit = "Save", encode, reset = false, done }: {
  endpoint: string; method?: string; children?: ReactNode; submit?: string; encode?: (values: FormData) => unknown; reset?: boolean; done?: string;
}) {
  const router = useRouter();
  const [message, setMessage] = useState({ text: "", error: false });
  const [busy, setBusy] = useState(false);
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    setBusy(true);
    try {
      const values = new FormData(element);
      const payload = encode ? encode(values) : Object.fromEntries(values);
      const response = await api<{ data: { authenticatorKey?: string } }>(endpoint, { method, body: JSON.stringify(payload) });
      setMessage({ text: response.data?.authenticatorKey ? "Authenticator setup key. Share it securely with the member: " + response.data.authenticatorKey : done ?? "Saved.", error: false });
      if (reset) element.reset();
      router.refresh();
    } catch (error) { setMessage({ text: (error as Error).message, error: true }); }
    finally { setBusy(false); }
  }
  return <form onSubmit={send} className="stack">
    {children}
    <div className="button-row"><button className="button primary" disabled={busy}>{busy ? "Saving…" : submit}</button></div>
    {message.text && <p className={message.error ? "form-error" : "form-success"} role={message.error ? "alert" : "status"}>{message.text}</p>}
  </form>;
}

type Role = { id: string; name: string; requiresMfa: boolean; systemKey: string | null; grants: Grant[] };
type Member = { userId: string; active: boolean; city: string | null; portalKind: string | null; user: { name: string; email: string };
  roles: { roleId: string; role: { name: string } }[]; directGrants: Grant[] };
type ModuleOption = { kind: string; label: string };

export function Administration({ roles, members, moduleOptions, ownId }: { roles: Role[]; members: Member[]; moduleOptions: ModuleOption[]; ownId: string }) {
  const [portal, setPortal] = useState("");
  const [subject, setSubject] = useState<Option[]>([]);
  const [department, setDepartment] = useState<Option[]>([]);
  const [programme, setProgramme] = useState<Option[]>([]);
  const [tab, setTab] = useState<"members" | "roles">("members");
  const availableRoles = roles.filter(role => role.systemKey !== "super-admin");
  const activePortalRole = ({ school: "school-representative", speaker: "speaker", sponsor: "sponsor" } as Record<string, string>)[portal];
  const portalRoles = ["school-representative", "speaker", "sponsor"];
  return <>
    <div className="tabs" role="tablist" aria-label="Administration sections">
      <button role="tab" aria-selected={tab === "members"} onClick={() => setTab("members")}>Members</button>
      <button role="tab" aria-selected={tab === "roles"} onClick={() => setTab("roles")}>Roles & permissions</button>
    </div>
    {tab === "members" ? <div className="stack">
      <section className="panel section-panel"><h2>Organisation members</h2><div className="table-scroll"><table>
        <thead><tr><th>Name</th><th>Email</th><th>Roles</th><th>Status</th><th>Manage</th></tr></thead><tbody>
          {members.map(member => <tr key={member.userId}><td>{member.user.name}</td><td>{member.user.email}</td><td>{member.roles.map(item => item.role.name).join(", ")}</td>
            <td>{member.active ? "Active" : "Suspended"}</td><td>{member.userId === ownId ? "Current account" : <details><summary className="button small">Change access</summary>
              <ActionForm endpoint={"/api/administration/members/" + member.userId} method="PATCH" submit="Update access"
                encode={data => ({ active: data.get("active") === "on", ...(member.portalKind ? {} : {
                  roles: data.getAll("roles"), directGrants: JSON.parse(String(data.get("grants") || "[]")),
                }) })}>
                <label className="checkbox-label"><input name="active" type="checkbox" defaultChecked={member.active}/> Active</label>
                {!member.portalKind && <><label>Roles<select name="roles" multiple required defaultValue={member.roles.map(item => item.roleId)}>
                  {availableRoles.filter(item => !portalRoles.includes(item.systemKey ?? "")).map(role => <option key={role.id} value={role.id}>{role.name}</option>)}
                </select></label><label>Individual grants (JSON)<textarea name="grants" defaultValue={JSON.stringify(member.directGrants, null, 2)}/></label></>}
              </ActionForm></details>}</td></tr>)}
        </tbody></table></div></section>
      <section className="panel section-panel"><h2>Add member</h2>
        <ActionForm endpoint="/api/administration/members" submit="Create account" reset encode={data => ({
          name: data.get("name"), email: data.get("email"), password: data.get("password"), roles: data.getAll("roles"),
          city: data.get("city") || undefined, departmentId: department[0]?.id, programmeId: programme[0]?.id,
          portalKind: portal || undefined, subjectId: subject[0]?.id,
        })}><div className="form-grid">
          <label>Full name<input name="name" required/></label><label>Email<input name="email" type="email" required/></label>
          <label>Initial password<input name="password" type="password" minLength={14} maxLength={128} autoComplete="new-password" required/></label>
          <label>City scope<input name="city"/></label>
          <label>Workspace access<select value={portal} onChange={event => { setPortal(event.target.value); setSubject([]); }}><option value="">Internal staff</option>
            <option value="school">School portal</option><option value="speaker">Speaker portal</option><option value="sponsor">Sponsor portal</option></select></label>
          <label>Roles<select multiple={!portal} key={portal} name="roles" required>{availableRoles.filter(item => portal ? item.systemKey === activePortalRole : !portalRoles.includes(item.systemKey ?? ""))
            .map(role => <option key={role.id} value={role.id}>{role.name}</option>)}</select></label>
          {portal ? <Lookup kind={portal === "school" ? "schools" : portal === "speaker" ? "speakers" : "sponsors"} label="Portal subject" value={subject} setValue={setSubject} required/> : <>
            <Lookup kind="departments" label="Department scope" value={department} setValue={setDepartment}/>
            <Lookup kind="programmes" label="Programme scope" value={programme} setValue={setProgramme}/></>}
        </div></ActionForm>
      </section>
    </div> : <div className="stack">
      <section className="panel section-panel"><h2>Role matrix</h2>
        {roles.map(role => <details key={role.id} className="timeline"><summary>{role.name}{role.requiresMfa ? " · MFA" : ""}</summary>
          {role.systemKey ? <p>{role.grants.length ? role.grants.some(grant => grant.module === "*") ? role.grants.map(grant => grant.action).join(", ") + " across all modules" :
            [...new Set(role.grants.map(grant => grant.module))].join(", ") : "Portal-specific access"}</p> : <RoleEditor role={role} moduleOptions={moduleOptions}/>}
        </details>)}
      </section><section className="panel section-panel"><h2>Create custom role</h2><RoleEditor moduleOptions={moduleOptions}/></section>
    </div>}
  </>;
}

function RoleEditor({ role, moduleOptions }: { role?: Role; moduleOptions: ModuleOption[] }) {
  const initial = role?.grants ?? [{ module: moduleOptions[0].kind, action: "view", scope: "ASSIGNED" as const }];
  const [grants, setGrants] = useState<Grant[]>(initial);
  const edit = (index: number, change: Partial<Grant>) => setGrants(grants.map((old, row) => index === row ? { ...old, ...change } : old));
  return <ActionForm endpoint={"/api/administration/roles" + (role ? "/" + role.id : "")} method={role ? "PATCH" : "POST"} submit={role ? "Save role" : "Create role"}
    encode={form => ({ name: form.get("name"), requiresMfa: form.get("mfa") === "on", grants })}>
    <label>Role name<input name="name" defaultValue={role?.name} required/></label>
    <label className="checkbox-label"><input type="checkbox" name="mfa" defaultChecked={role?.requiresMfa}/> Require authenticator MFA</label>
    {grants.map((grant, index) => <div className="form-grid" key={index}>
      <label>Module<select value={grant.module} onChange={event => edit(index, { module: event.target.value })}>{moduleOptions.map(item => <option key={item.kind} value={item.kind}>{item.label}</option>)}</select></label>
      <label>Permission<select value={grant.action} onChange={event => edit(index, { action: event.target.value })}>{actions.map(value => <option key={value}>{value}</option>)}</select></label>
      <label>Scope<select value={grant.scope} onChange={event => edit(index, { scope: event.target.value as Grant["scope"] })}>{scopes.map(value => <option key={value}>{value}</option>)}</select></label>
      <div className="button-row"><button className="button" type="button" disabled={grants.length <= 1} onClick={() => setGrants(grants.filter((_, row) => row !== index))}>Remove permission</button></div>
    </div>)}
    <div><button className="button" type="button" onClick={() => setGrants([...grants, { module: moduleOptions[0].kind, action: "view", scope: "ASSIGNED" }])}>Add permission</button></div>
  </ActionForm>;
}

export function StageConfig({ moduleOptions }: { moduleOptions: ModuleOption[] }) {
  const [kind, setKind] = useState(moduleOptions[0].kind);
  return <ActionForm endpoint={"/api/administration/stages/" + kind} submit="Save workflow stage"
    encode={data => ({ key: data.get("key") || undefined, label: data.get("label"), position: Number(data.get("position")), active: data.get("active") === "on" })}>
    <div className="form-grid">
      <label>Module<select value={kind} onChange={event => setKind(event.target.value)}>{moduleOptions.map(item => <option value={item.kind} key={item.kind}>{item.label}</option>)}</select></label>
      <label>Stage key<input name="key" pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="Leave blank to derive from label"/></label>
      <label>Stage label<input name="label" required maxLength={75}/></label>
      <label>Position<input name="position" type="number" required min={0} max={1000} defaultValue={100}/></label>
      <label className="checkbox-label"><input name="active" type="checkbox" defaultChecked/> Active</label>
    </div>
  </ActionForm>;
}

export function ApprovalLevels({ value }: { value: unknown }) {
  return <ActionForm endpoint="/api/settings/approval-levels" submit="Save approval policy" encode={form => JSON.parse(String(form.get("levels")))}>
    <label>Approval levels by module (JSON)<textarea name="levels" required defaultValue={JSON.stringify(value ?? {}, null, 2)}/></label>
  </ActionForm>;
}

export function DecideApproval({ id, approve, reject }: { id: string; approve: boolean; reject: boolean }) {
  return <ActionForm endpoint={"/api/approvals/" + id} submit="Submit decision">
    <label>Decision<select name="decision">{approve && <option value="APPROVED">Approve</option>}{reject && <>
      <option value="REJECTED">Reject</option><option value="REVISION">Request revisions</option></>}</select></label>
    <label>Decision note<textarea name="note" maxLength={2000}/></label>
  </ActionForm>;
}

type Rule = { id: string; title: string; kind: string; trigger: string; status: string | null; action: string; delayMinutes: number; targetUserId: string | null; active: boolean };
export function RuleEditor({ moduleOptions, members, rule }: { moduleOptions: ModuleOption[]; members: { id: string; name: string }[]; rule?: Rule }) {
  return <ActionForm endpoint={"/api/automation/rules" + (rule ? "/" + rule.id : "")} submit={rule ? "Save rule" : "Create rule"}
    encode={form => ({ ...Object.fromEntries(form), status: form.get("status") || null, targetUserId: form.get("targetUserId") || null,
      active: form.get("active") === "on", delayMinutes: Number(form.get("delayMinutes")) })}>
    <div className="form-grid">
      <label>Title<input name="title" minLength={2} maxLength={160} required defaultValue={rule?.title}/></label>
      <label>Module<select name="kind" defaultValue={rule?.kind}>{moduleOptions.map(module => <option key={module.kind} value={module.kind}>{module.label}</option>)}</select></label>
      <label>Trigger<select name="trigger" defaultValue={rule?.trigger}><option value="created">Record created</option><option value="status-changed">Status changed</option></select></label>
      <label>Stage key (optional)<input name="status" defaultValue={rule?.status ?? ""}/></label>
      <label>Action<select name="action" defaultValue={rule?.action}><option value="task">Create follow-up task</option><option value="notify">Send in-app notification</option><option value="assign">Assign record</option></select></label>
      <label>Target member<select name="targetUserId" defaultValue={rule?.targetUserId ?? ""}><option value="">Use record owner</option>
        {members.map(member => <option value={member.id} key={member.id}>{member.name}</option>)}</select></label>
      <label>Delay in minutes<input name="delayMinutes" type="number" min={0} max={525600} required defaultValue={rule?.delayMinutes ?? 0}/></label>
      <label className="checkbox-label"><input name="active" type="checkbox" defaultChecked={rule?.active ?? true}/> Enabled</label>
    </div>
  </ActionForm>;
}

type Notice = { id: string; title: string; href: string | null; createdAt: string; readAt: string | null };
export function Notifications({ initial }: { initial: Notice[] }) {
  const [rows, setRows] = useState(initial);
  const [error, setError] = useState("");
  async function refresh() {
    try { setRows((await api<{ data: Notice[] }>("/api/notifications")).data); setError(""); }
    catch (cause) { setError((cause as Error).message); }
  }
  useEffect(() => {
    const timer = setInterval(() => { void refresh(); }, 15_000);
    return () => clearInterval(timer);
  }, []);
  async function mark(id: string) {
    try { await api("/api/notifications/" + id, { method: "POST" }); await refresh(); }
    catch (cause) { setError((cause as Error).message); }
  }
  return <section className="panel section-panel"><div className="panel-heading"><h2>Inbox</h2>
    {rows.some(row => !row.readAt) && <button className="button" onClick={() => mark("all")}>Mark all read</button>}</div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {rows.length ? <ul className="timeline">{rows.map(row => <li key={row.id} className="button-row">
      {row.href ? <Link href={row.href}>{row.title}</Link> : <strong>{row.title}</strong>}
      <small>{new Date(row.createdAt).toLocaleString("en-IN")}</small>
      {!row.readAt && <button className="button small" onClick={() => mark(row.id)}>Mark read</button>}</li>)}</ul> : <p className="muted">No notifications.</p>}
  </section>;
}

export function PortalRequest() {
  return <ActionForm endpoint="/api/portal" submit="Send request" reset done="Request submitted.">
    <label>Request type<select name="category">{["Event request", "Additional workshop", "Feedback", "Support", "Other"].map(value => <option key={value}>{value}</option>)}</select></label>
    <label>Subject<input name="title" minLength={3} maxLength={200} required/></label>
    <label>Details<textarea name="description" minLength={3} maxLength={3000} required/></label>
  </ActionForm>;
}

export function AttendanceActions({ canCheckIn, canCheckOut }: { canCheckIn: boolean; canCheckOut: boolean }) {
  return <section className="panel section-panel"><h2>My attendance</h2>
    <div className="section-columns">
      {canCheckIn && <ActionForm endpoint="/api/attendance" submit="Check in" done="Checked in."
        encode={form => ({ action: "in", mode: form.get("mode") })}><label>Work mode<select name="mode">
          <option>Office</option><option>Field visit</option><option>Work from home</option>
        </select></label></ActionForm>}
      {canCheckOut && <ActionForm endpoint="/api/attendance" submit="Check out" done="Checked out."
        encode={() => ({ action: "out" })}/>}
    </div>
  </section>;
}

export function DraftAssistant({ configured }: { configured: boolean }) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const focus = new FormData(event.currentTarget).get("focus");
    setBusy(true); setError(""); setDraft("");
    try { setDraft((await api<{ data: { draft: string } }>("/api/assistant", { method: "POST", body: JSON.stringify({ focus }) })).data.draft); }
    catch (cause) { setError((cause as Error).message); } finally { setBusy(false); }
  }
  return <section className="panel section-panel">
    <h2>AI drafting assistant</h2>
    {configured ? <form className="stack" onSubmit={submit}><p className="muted">Uses aggregate counts from your authorised workspace. Review drafts before sharing them.</p>
      <label>Focus<select name="focus">{[
        ["relationships", "School relationships"], ["event", "Event planning"], ["sponsorship", "Sponsorship"], ["speakers", "Speaker matching rubric"],
        ["people", "Employee workload"], ["executive", "Executive summary"],
      ].map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></label>
      <div><button className="button primary" disabled={busy}>{busy ? "Generating…" : "Generate draft"}</button></div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {draft && <pre aria-live="polite">{draft}</pre>}
    </form> : <p className="notice">AI is unconfigured. Set AI_API_KEY and AI_MODEL.</p>}
  </section>;
}


export function PortalRowAction({ kind, id }: { kind: "speaker" | "school"; id: string }) {
  return kind === "school" ? <ActionForm endpoint="/api/portal/school-approval" submit="Approve dates" done="Date approval recorded."
    encode={() => ({ eventId: id })}/> :
    <ActionForm endpoint="/api/portal/speaker-response" submit="Send response" encode={data => ({ invitation: id, response: data.get("response") })}>
      <label>Response<select name="response"><option value="confirmed">Accept</option><option value="declined">Decline</option></select></label>
    </ActionForm>;
}

export function PortalAvailability() {
  return <ActionForm endpoint="/api/portal/availability" submit="Save availability" reset
    encode={data => ({ start: new Date(String(data.get("start"))).toISOString(), end: new Date(String(data.get("end"))).toISOString(), available: data.get("available") === "true" })}>
    <div className="form-grid">
      <label>Start<input type="datetime-local" name="start" required/></label>
      <label>End<input type="datetime-local" name="end" required/></label>
      <label>Availability<select name="available"><option value="true">Available</option><option value="false">Unavailable</option></select></label>
    </div>
  </ActionForm>;
}

export function CustomFieldConfig({ moduleOptions, fieldTypes }: { moduleOptions: ModuleOption[]; fieldTypes: readonly string[] }) {
  const [kind, setKind] = useState(moduleOptions[0].kind);
  return <ActionForm endpoint={"/api/administration/fields/" + kind} submit="Save custom field">
    <div className="form-grid">
      <label>Record module<select value={kind} onChange={event => setKind(event.target.value)}>{moduleOptions.map(item => <option key={item.kind} value={item.kind}>{item.label}</option>)}</select></label>
      <label>Field key<input name="key" required pattern="custom-[a-z0-9]+(-[a-z0-9]+)*" placeholder="custom-field-name"/></label>
      <label>Field label<input name="label" required maxLength={80}/></label>
      <label>Field type<select name="type">{fieldTypes.map(value => <option key={value}>{value}</option>)}</select></label>
    </div>
  </ActionForm>;
}

export function MergeContact({ id, version }: { id: string; version: number }) {
  const [source, setSource] = useState<Option[]>([]);
  return <details className="panel section-panel"><summary>Merge a duplicate contact</summary>
    <p className="muted">Keep this contact’s profile and consent. The other contact is archived and its relationships move here.</p>
    <ActionForm endpoint={"/api/records/contacts/" + id + "/merge"} submit="Merge selected contact" done="Contacts merged."
      encode={() => ({ sourceId: source[0]?.id, targetVersion: version })}>
      <Lookup kind="contacts" label="Duplicate contact" value={source} setValue={setSource} required/>
    </ActionForm>
  </details>;
}
