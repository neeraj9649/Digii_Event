"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { Edit3, X } from "lucide-react";
import type { StageOption } from "@/lib/modules";
import { api } from "./transport";

export function RecordActions({ kind, id, version, stages, editable, removable, sendable }: { kind: string; id: string; version: number; stages: StageOption[]; editable: boolean; removable: boolean; sendable: boolean }) {
  const router = useRouter();
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState({ text: "", error: false });
  const confirmation = useRef<HTMLDialogElement>(null);
  const root = "/records/" + kind;

  async function perform(action: string) {
    if (busy) return;
    setBusy(true);
    try {
      const path = action === "archive" ? "/api" + root + "/archive" : "/api" + root + "/" + id + "/" + action;
      const payload = action === "archive" ? { ids: [id] } : action === "transition" ? { target, version } : {};
      const response = await api<{ data: { state?: string } }>(path, { method: "POST", body: JSON.stringify(payload) });
      if (action === "archive") { router.push(root); router.refresh(); return; }
      setInfo({ text: response.data.state === "pending-approval" ? "Approval requested." :
        action === "reminder" ? "In-app reminder sent." : action === "send" ? "Queued for provider processing." : "Status updated.", error: false });
      setTarget("");
      router.refresh();
    } catch (error) { setInfo({ text: (error as Error).message, error: true }); }
    finally { setBusy(false); confirmation.current?.close(); }
  }

  return <div className="stack">
    <div className="button-row">
      {editable && <Link className="button" href={root + "/" + id + "/edit"}><Edit3 size={16}/> Edit record</Link>}
      {editable && stages.length > 0 && <div className="button-row"><select aria-label="New status" value={target} onChange={event => setTarget(event.target.value)}>
        <option value="">Change status</option>{stages.map(stage => <option key={stage.key} value={stage.key}>{stage.label}</option>)}
      </select><button className="button primary" disabled={busy || !target} onClick={() => perform("transition")}>Apply</button></div>}
      {editable && <button className="button" disabled={busy} onClick={() => perform("reminder")}>Remind owner</button>}
      {sendable && <button className="button primary" disabled={busy} onClick={() => perform("send")}>Queue delivery</button>}
      {removable && <button className="button danger" onClick={() => confirmation.current?.showModal()}>Archive</button>}
    </div>
    {info.text && <p className={info.error ? "form-error" : "form-success"} role={info.error ? "alert" : "status"}>{info.text}</p>}
    <dialog ref={confirmation} className="dialog" aria-label="Archive record"><div className="stack"><h2>Archive this record?</h2>
      <div className="button-row"><button className="button danger" onClick={() => perform("archive")} disabled={busy}>Archive record</button>
        <button className="button" onClick={() => confirmation.current?.close()}>Cancel</button></div></div></dialog>
  </div>;
}

export function RecordNote({ url }: { url: string }) {
  const router = useRouter();
  const [status, setStatus] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      await api(url, { method: "POST", body: JSON.stringify({ note: new FormData(form).get("note") }) });
      form.reset(); setStatus(""); router.refresh();
    } catch (error) { setStatus((error as Error).message); }
  }
  return <form className="stack" onSubmit={submit}><label>Internal note<textarea required name="note" maxLength={5000}/></label>
    <div><button className="button primary">Add note</button></div>{status && <p className="form-error" role="alert">{status}</p>}</form>;
}

export function FileUpload({ url }: { url: string }) {
  const router = useRouter();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; setBusy(true);
    try { await api(url, { method: "POST", body: new FormData(form) }); form.reset(); setStatus(""); router.refresh(); }
    catch (error) { setStatus((error as Error).message); } finally { setBusy(false); }
  }
  return <form className="stack" onSubmit={submit}><label>New document version<input type="file" name="file" required accept=".pdf,.jpg,.jpeg,.png,.webp"/></label>
    <div><button className="button primary" disabled={busy}>Upload version</button></div>{status && <p className="form-error" role="alert">{status}</p>}</form>;
}

export function RegistrationAction({ endpoint, reference, actions }: { endpoint: string; reference?: string; actions: { value: string; label: string }[] }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = new FormData(event.currentTarget); setBusy(true);
    try {
      await api(endpoint, { method: "POST", body: JSON.stringify({ reference: data.get("reference") || reference, action: data.get("action") }) });
      setError(""); dialog.current?.close(); router.refresh();
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  if (!actions.length) return null;
  return <><button className="button small" onClick={() => dialog.current?.showModal()}>{reference ? "Actions" : "Check in by reference"}</button>
    <dialog className="dialog" ref={dialog} aria-label="Registration action"><div className="dialog-head"><h2>Registration action</h2>
      <button className="icon-button" aria-label="Close" onClick={() => dialog.current?.close()}><X size={17}/></button></div>
      <form className="stack" onSubmit={submit}>
        {!reference && <label>Registration reference<input name="reference" required/></label>}
        <label>Action<select name="action">{actions.map(action => <option key={action.value} value={action.value}>{action.label}</option>)}</select></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div><button className="button primary" disabled={busy}>Apply action</button></div>
      </form></dialog></>;
}
