"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Check, X } from "lucide-react";
import type { Module } from "@/lib/modules";
import type { RecordDTO } from "@/server/records";
import { api } from "./transport";

export type Option = { id: string; title: string };
type Existing = { record: RecordDTO; links: Record<string, Option[]>; assignees: string[] };

export function Lookup({ kind, label, value, setValue, multiple = false, required = false }: {
  kind: string; label: string; value: Option[]; setValue: (next: Option[]) => void; multiple?: boolean; required?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Option[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const search = new URLSearchParams({ q: query, kind });
      api<{ data: Option[] }>("/api/search?" + search, { signal: controller.signal })
        .then(result => { setRows(result.data); setError(""); })
        .catch(cause => { if (!controller.signal.aborted) setError((cause as Error).message); });
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [kind, open, query]);
  const choices = rows.filter(row => !value.some(selected => selected.id === row.id));
  return <div className="lookup">
    <label>{label}{required ? " *" : ""}<input type="search" value={query} placeholder={value.length ? "Search to change selection" : "Search records"}
      onFocus={() => setOpen(true)} onChange={event => { setOpen(true); setQuery(event.target.value); }}
      onKeyDown={event => { if (event.key === "Escape") setOpen(false); }} /></label>
    {value.length > 0 && <div className="chips">{value.map(row => <button type="button" aria-label={"Remove " + row.title} key={row.id}
      onClick={() => setValue(value.filter(selected => selected.id !== row.id))}>{row.title} <X size={12} aria-hidden="true"/></button>)}</div>}
    {open && <div className="lookup-options"><button type="button" className="muted" onClick={() => setOpen(false)}>Close results <X size={13}/></button>
      {error ? <p className="form-error">{error}</p> : choices.map(row => <button type="button" key={row.id} onClick={() => {
        setValue(multiple ? [...value, row] : [row]); setOpen(false); setQuery("");
      }}>{row.title}<Check size={13}/></button>)}
      {!error && !choices.length && <button type="button" onClick={() => setOpen(false)}>No matching records</button>}
    </div>}
  </div>;
}

function dateInput(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function RecordForm({ module, existing, preset, members }: { module: Module; existing?: Existing; preset?: Record<string, Option[]>; members: { userId: string; user: { name: string } }[] | null }) {
  const router = useRouter();
  const [links, setLinks] = useState(existing?.links ?? preset ?? {});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lastRequest = useRef<{ payload: string; key: string } | null>(null);
  const details = (existing?.record.details ?? {}) as Record<string, string | number | boolean>;
  const record = existing?.record;
  const listUrl = "/records/" + module.kind;
  const url = listUrl + (record ? "/" + record.id : "");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? "");
    const timestamp = (name: string) => text(name) ? new Date(text(name)).toISOString() : null;
    const lockedTime = module.kind === "attendance" && Boolean(record?.uniqueKey);
    const payload = {
      title: text("title"), description: text("description"), ...(module.city ? { city: text("city") || null } : {}),
      ...(module.schedule ? { startAt: lockedTime ? record?.startAt : timestamp("startAt") } : {}), ...(module.deadline ? { dueAt: lockedTime ? record?.dueAt : timestamp("dueAt") } : {}),
      ...(module.money ? { amount: text("amount") || null } : {}), ...(text("ownerId") ? { ownerId: text("ownerId") } : {}),
      ...(members && (module.kind === "tasks" || module.kind === "events") ? { assignees: data.getAll("assignees").map(String) } : {}),
      details: Object.fromEntries(module.fields.flatMap<[string, string | number | boolean]>(field => {
        const value = text("field_" + field.key);
        if (field.type === "checkbox") return [[field.key, value === "on"]];
        if (!value) return field.key.startsWith("custom-") ? [[field.key, ""]] : [];
        return [[field.key, field.type === "number" ? Number(value) : field.type === "datetime" ? new Date(value).toISOString() : value]];
      })),
      links: Object.fromEntries(module.links.flatMap(link => {
        const values = links[link.key];
        return values !== undefined ? [[link.key, values.map(value => value.id)]] : [];
      })),
    };
    const missing = module.links.find(link => link.required && !links[link.key]?.length && (!record || links[link.key]));
    if (missing) { setError("Select " + missing.label.toLowerCase() + "."); return; }
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const encoded = JSON.stringify(record ? { version: record.version, record: payload } : payload);
      if (lastRequest.current?.payload !== encoded) lastRequest.current = { payload: encoded, key: crypto.randomUUID() };
      const result = await api<{ data: RecordDTO }>("/api" + url, {
        method: record ? "PATCH" : "POST", body: encoded,
        headers: record ? undefined : { "Idempotency-Key": lastRequest.current.key },
      });
      router.push(listUrl + "/" + result.data.id);
      router.refresh();
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }

  return <form className="panel form-panel stack" onSubmit={save}>
    <section className="form-section"><h2>Record details</h2><div className="form-grid">
      <label className={module.city ? "" : "wide"}>{module.singular} name<input name="title" maxLength={200} required defaultValue={record?.title}/></label>
      {module.city && <label>City<input name="city" maxLength={120} defaultValue={record?.city ?? ""}/></label>}
      {module.schedule && <label>{module.schedule}<input name="startAt" type="datetime-local" readOnly={module.kind === "attendance" && Boolean(record?.uniqueKey)} required={module.kind === "events"} defaultValue={dateInput(record?.startAt)} suppressHydrationWarning /></label>}
      {module.deadline && <label>{module.deadline}<input name="dueAt" type="datetime-local" readOnly={module.kind === "attendance" && Boolean(record?.uniqueKey)} required={module.kind === "events"} defaultValue={dateInput(record?.dueAt)} suppressHydrationWarning /></label>}
      {module.money && <label>{module.money}<input name="amount" inputMode="decimal" placeholder="0.00" pattern="[0-9]{1,12}(\.[0-9]{1,2})?" defaultValue={record?.amount ?? ""}/></label>}
      <label className="wide">Description<textarea name="description" maxLength={10000} defaultValue={record?.description}/></label>
      {members && <label>Owner<select name="ownerId" defaultValue={record?.ownerId ?? ""}><option value="">Keep default owner</option>
        {members.map(member => <option key={member.userId} value={member.userId}>{member.user.name}</option>)}</select></label>}
      {members && ["events", "tasks"].includes(module.kind) && <label>Additional assignees<select multiple name="assignees" defaultValue={existing?.assignees ?? []}>
        {members.map(member => <option key={member.userId} value={member.userId}>{member.user.name}</option>)}</select></label>}
    </div></section>
    {module.fields.length > 0 && <section className="form-section"><h2>{module.singular} information</h2><div className="form-grid">
      {module.fields.map(field => {
        const fieldName = "field_" + field.key;
        const value = details[field.key];
        if (field.type === "checkbox") return <label className="checkbox-label" key={field.key}>
          <input name={fieldName} type="checkbox" defaultChecked={value === true || (value === undefined && field.key === "requireApproval")}/>{field.label}</label>;
        if (field.type === "textarea") return <label className="wide" key={field.key}>{field.label}<textarea name={fieldName} maxLength={10000} required={field.required} defaultValue={String(value ?? "")}/></label>;
        if (field.type === "select") return <label key={field.key}>{field.label}<select name={fieldName} required={field.required} defaultValue={String(value ?? "")}>
          <option value="">Select</option>{field.choices?.map(choice => <option key={choice}>{choice}</option>)}</select></label>;
        if (field.type === "datetime") return <label key={field.key}>{field.label}<input name={fieldName} type="datetime-local" defaultValue={dateInput(String(value ?? ""))} suppressHydrationWarning/></label>;
        return <label key={field.key}>{field.label}<input name={fieldName} type={field.type} required={field.required}
          min={field.type === "number" ? 0 : undefined} step={field.type === "number" ? 1 : undefined} defaultValue={String(value ?? "")}/></label>;
      })}
    </div></section>}
    {module.links.length > 0 && <section className="form-section"><h2>Relationships</h2><div className="form-grid">
      {module.links.map(link => <Lookup key={link.key} label={link.label} kind={link.kind} value={links[link.key] ?? []} multiple={link.multiple}
        required={link.required} setValue={values => setLinks(previous => ({ ...previous, [link.key]: values }))}/>)}
    </div></section>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="button-row"><button className="button primary" disabled={busy}>{busy ? "Saving…" : record ? "Save changes" : "Create " + module.singular.toLowerCase()}</button>
      <Link href={url} className="button">Cancel</Link></div>
  </form>;
}
