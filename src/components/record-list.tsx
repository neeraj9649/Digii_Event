"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, Filter, LayoutGrid, List, Plus, Search, Upload, X } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import type { Module, StageOption } from "@/lib/modules";
import type { ListingQuery } from "@/lib/validation";
import type { RecordDTO } from "@/server/records";
import { api } from "./transport";
import { Icon } from "./icons";
import { transitionChoices } from "@/lib/workflows";
import { badgeClass } from "@/lib/badges";

type View = { name: string; query: ListingQuery };
type RowResult = { row: number; title: string; result: string; id?: string };
type Props = {
  module: Module; filter: ListingQuery; records: RecordDTO[]; count: number; pageSize: number; stages: StageOption[];
  views: View[]; canCreate: boolean; canEdit: boolean; canAssign: boolean; canArchive: boolean; canExport: boolean; canImport: boolean; timezone: string;
};

export function formatDate(value: string | null, timezone: string) {
  return value ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: timezone }).format(new Date(value)) : "—";
}

function params(query: Partial<ListingQuery>) {
  return new URLSearchParams(Object.entries(query).filter(([, value]) => value !== undefined && value !== "").map(([key, value]) => [key, String(value)]));
}

export function RecordList({ module, filter, records, count, pageSize, stages, views, canCreate, canEdit, canAssign, canArchive, canExport, canImport, timezone }: Props) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>([]);
  const [columns, setColumns] = useState(["status", "city", "startAt", "dueAt", "amount", "updatedAt"]);
  const [feedback, setFeedback] = useState({ error: false, text: "" });
  const [busy, setBusy] = useState(false);
  const archive = useRef<HTMLDialogElement>(null);
  const bulkDialog = useRef<HTMLDialogElement>(null);
  const [assignees, setAssignees] = useState<{ userId: string; user: { name: string } }[]>([]);
  const [bulkMode, setBulkMode] = useState<"transition" | "assign">("transition");
  const canSelect = canArchive || canEdit || canAssign;
  const viewDialog = useRef<HTMLDialogElement>(null);
  const importDialog = useRef<HTMLDialogElement>(null);
  const [transfer, setTransfer] = useState<RowResult[]>([]);
  const [previewed, setPreviewed] = useState(false);
  const root = "/records/" + module.kind;
  const nextUrl = (change: Partial<ListingQuery>) => root + "?" + params({ ...filter, ...change }).toString();
  const label = (key: string) => stages.find(stage => stage.key === key)?.label ?? key.replaceAll("-", " ");
  const columnDefinitions: { key: ListingQuery["sort"] | "amount"; label: string }[] = [
    { key: "status", label: "Status" }, ...(module.city ? [{ key: "city" as const, label: "City" }] : []),
    ...(module.schedule ? [{ key: "startAt" as const, label: module.schedule }] : []),
    ...(module.deadline ? [{ key: "dueAt" as const, label: module.deadline }] : []),
    ...(module.money ? [{ key: "amount" as const, label: module.money }] : []), { key: "updatedAt", label: "Updated" },
  ];

  async function move(record: RecordDTO, status: string) {
    if (!canEdit || record.status === status || busy || !transitionChoices(module, record.status, stages).some(option => option.key === status)) return;
    setBusy(true);
    try {
      const res = await api<{ data: { state: string } }>("/api" + root + "/" + record.id + "/transition", {
        method: "POST", body: JSON.stringify({ target: status, version: record.version }),
      });
      setFeedback({ error: false, text: res.data.state === "pending-approval" ? "Approval requested." : "Status updated." });
      router.refresh();
    } catch (error) { setFeedback({ error: true, text: (error as Error).message }); }
    finally { setBusy(false); }
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setSelected([]);
    router.push(nextUrl({ q: String(data.get("q")), status: String(data.get("status") ?? "") || undefined,
      city: String(data.get("city") ?? "") || undefined, assigned: data.get("assigned") === "me" ? "me" : "all", page: 1 }));
  }

  async function doArchive() {
    setBusy(true);
    try {
      await api("/api" + root + "/archive", { method: "POST", body: JSON.stringify({ ids: selected }) });
      archive.current?.close(); setSelected([]); setFeedback({ error: false, text: "Records archived." }); router.refresh();
    } catch (error) { archive.current?.close(); setFeedback({ error: true, text: (error as Error).message }); }
    finally { setBusy(false); }
  }

  async function openBulk(mode: "transition" | "assign") {
    try {
      if (mode === "assign" && !assignees.length) {
        const response = await api<{ data: typeof assignees }>("/api" + root + "/assignees");
        setAssignees(response.data);
      }
      setBulkMode(mode);
      bulkDialog.current?.showModal();
    } catch (cause) { setFeedback({ error: true, text: (cause as Error).message }); }
  }

  async function bulk(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const rows = records.filter(row => selected.includes(row.id)).map(row => ({ id: row.id, version: row.version }));
    setBusy(true);
    try {
      const response = await api<{ data: { changed: number; approvals: number } }>("/api" + root + "/bulk", {
        method: "POST", body: JSON.stringify({ action: bulkMode, records: rows,
          ...(bulkMode === "assign" ? { ownerId: fields.get("destination") } : { target: fields.get("destination") }) }),
      });
      setFeedback({ error: false, text: response.data.changed + " updated. " + response.data.approvals + " sent for approval." });
      bulkDialog.current?.close(); setSelected([]); router.refresh();
    } catch (cause) { bulkDialog.current?.close(); setFeedback({ error: true, text: (cause as Error).message }); }
    finally { setBusy(false); }
  }

  async function saveView(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    try {
      await api("/api" + root + "/views", { method: "POST", body: JSON.stringify({ name: fields.get("name"), query: { ...filter, page: 1 } }) });
      viewDialog.current?.close(); router.refresh();
    } catch (error) { viewDialog.current?.close(); setFeedback({ error: true, text: (error as Error).message }); }
  }

  async function importRows(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const commit = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "commit";
    setBusy(true);
    try {
      const result = await api<{ data: RowResult[] }>("/api" + root + "/import/" + (commit ? "commit" : "preview"), { method: "POST", body: new FormData(form) });
      setTransfer(result.data);
      setPreviewed(!commit);
      if (commit) router.refresh();
    } catch (error) { setTransfer([{ row: 0, title: "", result: (error as Error).message }]); setPreviewed(false); }
    finally { setBusy(false); }
  }

  function display(row: RecordDTO, key: string) {
    if (key === "status") return <span className={badgeClass(row.status)}>{label(row.status)}</span>;
    if (key === "city") return row.city ?? "—";
    if (key === "amount") return row.amount ? (row.currency + " " + row.amount) : "—";
    return formatDate(row[key as "updatedAt" | "startAt" | "dueAt"], timezone);
  }

  return <>
    <div className="page-heading"><div><h1>{module.label}</h1><p>{count.toLocaleString("en-IN")} {count === 1 ? "record" : "records"}</p></div>
      <div className="heading-actions">
        {canImport && <button className="button" onClick={() => { setTransfer([]); setPreviewed(false); importDialog.current?.showModal(); }}><Upload size={16}/> Import</button>}
        {canExport && <details className="dropdown"><summary className="button"><Download size={16}/> Export</summary><div className="dropdown-menu">
          {["csv", "xlsx", "pdf"].map(format => <a key={format} href={"/api" + root + "/export?" + params(filter) + "&format=" + format}>{format.toUpperCase()}</a>)}</div></details>}
        {canCreate && <Link className="button primary" href={root + "/new"}><Plus size={17}/> New {module.singular.toLowerCase()}</Link>}
      </div></div>
    <section className="panel record-list">
      <form className="filters" onSubmit={search} key={params(filter).toString()}>
        <label className="search-field">Search<input name="q" type="search" placeholder={"Search " + module.label.toLowerCase()} defaultValue={filter.q}/></label>
        <label>Status<select name="status" defaultValue={filter.status ?? ""}><option value="">All statuses</option>
          {stages.map(stage => <option key={stage.key} value={stage.key}>{stage.label}</option>)}</select></label>
        {module.city && <label>City<input name="city" placeholder="Any city" defaultValue={filter.city ?? ""}/></label>}
        <label>Assignment<select name="assigned" defaultValue={filter.assigned}><option value="all">Everyone</option><option value="me">Assigned to me</option></select></label>
        <button className="button"><Search size={15}/> Search</button>
        {(filter.q || filter.status || filter.city || filter.assigned === "me" || filter.relationId || filter.slice) && <Link className="button" href={root}>Clear filters</Link>}
      </form>
      <div className="list-toolbar"><div className="button-row">
        {module.pipeline && <><Link className="button small" aria-current={filter.view === "table" ? "page" : undefined} href={nextUrl({ view: "table", page: 1 })}><List size={15}/> Table</Link>
          <Link className="button small" aria-current={filter.view === "board" ? "page" : undefined} href={nextUrl({ view: "board", page: 1 })}><LayoutGrid size={15}/> Pipeline</Link></>}
        {filter.view === "table" && <details className="dropdown"><summary className="button small"><Filter size={14}/> Columns</summary>
          <div className="dropdown-menu">{columnDefinitions.map(column => <label key={column.key}>
            <input type="checkbox" checked={columns.includes(column.key)} onChange={event => setColumns(event.target.checked ? [...columns, column.key] : columns.filter(key => key !== column.key))}/>{column.label}</label>)}</div></details>}
        <details className="dropdown"><summary className="button small">Saved views</summary><div className="dropdown-menu">
          {views.map(view => <Link key={view.name} href={root + "?" + params(view.query)}>{view.name}</Link>)}
          <button className="button small" onClick={() => viewDialog.current?.showModal()}>Save current view</button>
        </div></details>
      </div>
      {selected.length > 0 && <div className="button-row">
        {canEdit && <button className="button small" onClick={() => void openBulk("transition")}>Update {selected.length} statuses</button>}
        {canAssign && <button className="button small" onClick={() => void openBulk("assign")}>Assign selected</button>}
        {canArchive && <button className="button small danger" onClick={() => archive.current?.showModal()}>Archive {selected.length} selected</button>}
      </div>}
      </div>
      {feedback.text && <p className={feedback.error ? "form-error" : "form-success"} role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
      {filter.view === "board" && module.pipeline ? <div className="board" aria-label="Pipeline board">
        {stages.map(stage => <section className="lane" key={stage.key} onDragOver={event => { if (canEdit) event.preventDefault(); }}
          onDrop={event => { event.preventDefault(); const row = records.find(item => item.id === event.dataTransfer.getData("text/plain")); if (row) void move(row, stage.key); }}>
          <h3>{stage.label}<small>{records.filter(record => record.status === stage.key).length}</small></h3>
          {records.filter(record => record.status === stage.key).map(record => <article className="panel board-card" key={record.id} draggable={canEdit}
            onDragStart={event => event.dataTransfer.setData("text/plain", record.id)}><Link className="record-link" href={root + "/" + record.id}>{record.title}</Link>
              {record.city && <small>{record.city}</small>}
              {canEdit && <select aria-label={"Move " + record.title} value={record.status} disabled={busy} onChange={event => void move(record, event.target.value)}>
                <option value={record.status}>{label(record.status)}</option>{transitionChoices(module, record.status, stages).map(option => <option key={option.key} value={option.key}>{option.label}</option>)}</select>}
            </article>)}
        </section>)}
      </div> : records.length ? <div className="table-scroll"><table><thead><tr>
        {canSelect && <th><input type="checkbox" aria-label="Select all visible records" checked={records.length > 0 && selected.length === records.length}
          onChange={event => setSelected(event.target.checked ? records.map(row => row.id) : [])}/></th>}
        <th><Link href={nextUrl({ sort: "title", order: filter.sort === "title" && filter.order === "asc" ? "desc" : "asc", page: 1 })}>Name</Link></th>
        {columnDefinitions.filter(column => columns.includes(column.key)).map(column => <th key={column.key}>
          {column.key === "amount" ? column.label : <Link href={nextUrl({ sort: column.key, order: filter.sort === column.key && filter.order === "asc" ? "desc" : "asc", page: 1 })}>{column.label}{filter.sort === column.key ? (filter.order === "asc" ? " ↑" : " ↓") : ""}</Link>}</th>)}
      </tr></thead><tbody>{records.map(row => <tr key={row.id}>
        {canSelect && <td><input type="checkbox" aria-label={"Select " + row.title} checked={selected.includes(row.id)} onChange={event => setSelected(event.target.checked ? [...selected, row.id] : selected.filter(id => id !== row.id))}/></td>}
        <td><Link className="record-link" href={root + "/" + row.id}>{row.title}</Link></td>
        {columnDefinitions.filter(column => columns.includes(column.key)).map(column => <td key={column.key}>{display(row, column.key)}</td>)}
      </tr>)}</tbody></table></div> : <div className="empty"><Icon name={module.icon} size={29}/><h3>No records found</h3>
        {canCreate && <Link href={root + "/new"}>Create {module.singular.toLowerCase()}</Link>}</div>}
      <div className="pagination"><small>{count ? ((filter.page - 1) * pageSize + 1) + "–" + Math.min(filter.page * pageSize, count) + " of " + count : "0 records"}</small>
        <div className="button-row">{filter.page > 1 && <Link className="button small" href={nextUrl({ page: filter.page - 1 })}>Previous</Link>}
          {filter.page * pageSize < count && <Link className="button small" href={nextUrl({ page: filter.page + 1 })}>Next</Link>}</div>
      </div>
    </section>
    <dialog ref={bulkDialog} className="dialog" aria-label="Bulk update"><form onSubmit={bulk} className="stack">
      <h2>{bulkMode === "assign" ? "Assign selected records" : "Update selected statuses"}</h2>
      <label>{bulkMode === "assign" ? "New owner" : "New status"}<select name="destination" required key={bulkMode}>
        <option value="">Select</option>{bulkMode === "assign" ? assignees.map(item => <option key={item.userId} value={item.userId}>{item.user.name}</option>) :
          stages.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
      </select></label><div className="button-row"><button className="button primary" disabled={busy}>Apply to {selected.length} records</button>
        <button className="button" type="button" onClick={() => bulkDialog.current?.close()}>Cancel</button></div>
    </form></dialog>
    <dialog ref={archive} className="dialog" aria-label="Archive records"><div className="stack"><h2>Archive {selected.length} records?</h2><p>The records will be removed from active views.</p>
      <div className="button-row"><button className="button danger" onClick={doArchive} disabled={busy}>Archive selected</button><button className="button" onClick={() => archive.current?.close()}>Cancel</button></div></div></dialog>
    <dialog ref={viewDialog} className="dialog" aria-label="Save view"><form onSubmit={saveView} className="stack"><h2>Save current view</h2>
      <label>View name<input name="name" required maxLength={70}/></label>
      <div className="button-row"><button className="button primary">Save view</button><button className="button" type="button" onClick={() => viewDialog.current?.close()}>Cancel</button></div>
    </form></dialog>
    <dialog ref={importDialog} className="dialog" aria-label="Import records"><div className="dialog-head"><h2>Import {module.label.toLowerCase()}</h2>
      <button className="icon-button" onClick={() => importDialog.current?.close()} aria-label="Close import"><X size={18}/></button></div>
      <form className="stack" onSubmit={importRows} onChange={() => setPreviewed(false)}><a href={"/api" + root + "/template"}>Download CSV template</a>
        <label>CSV or Excel file<input required name="file" type="file" accept=".csv,.xlsx"/></label>
        <label>Column mapping (optional)<input name="mapping" placeholder='{"School Name":"title"}'/></label>
        <div className="button-row"><button className="button" disabled={busy} value="preview">Preview</button>
          {previewed && <button className="button primary" disabled={busy} value="commit">Import rows</button>}</div>
      </form>
      {transfer.length > 0 && <div className="table-scroll"><table><thead><tr><th>Row</th><th>Name</th><th>Result</th></tr></thead>
        <tbody>{transfer.map(row => <tr key={row.row}><td>{row.row || "—"}</td><td>{row.title || "—"}</td><td>{row.result}</td></tr>)}</tbody></table></div>}
    </dialog>
  </>;
}
