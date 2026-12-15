"use client";

import { useRef, useState, type FormEvent } from "react";
import QRCode from "qrcode";
import Image from "next/image";
import { api } from "@/components/transport";

export function RegisterForm({ eventKey }: { eventKey: string }) {
  const [result, setResult] = useState<{ reference: string; withdrawalKey: string; status: string }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [withdrawn, setWithdrawn] = useState(false);
  const [qr, setQr] = useState("");
  const lastRequest = useRef<{ body: string; key: string } | null>(null);
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const body = JSON.stringify({ label: values.get("label"), size: Number(values.get("size")), authorised: values.get("consent") === "on" });
      if (lastRequest.current?.body !== body) lastRequest.current = { body, key: crypto.randomUUID() };
      const response = await api<{ data: { reference: string; withdrawalKey: string; status: string } }>("/api/public/registration/" + eventKey, {
        method: "POST", body, headers: { "Idempotency-Key": lastRequest.current.key },
      });
      setResult(response.data); setError("");
      void QRCode.toDataURL(response.data.reference, { margin: 1, width: 148 }).then(setQr).catch(() => {});
    } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); }
  }
  async function withdraw() {
    if (!result) return;
    setBusy(true);
    try { await api("/api/public/withdraw/" + result.withdrawalKey, { method: "POST" }); setWithdrawn(true); setError(""); }
    catch (cause) { setError((cause as Error).message); } finally { setBusy(false); }
  }
  if (withdrawn) return <p className="form-success" role="status">Registration withdrawn.</p>;
  if (result) return <div className="stack"><p className="form-success" role="status">Registration {result.status.toLowerCase()}.</p>
    <p>Show this reference to event staff at check-in.</p><code>{result.reference}</code>
    {qr && <Image src={qr} unoptimized width={148} height={148} alt="Check-in reference QR code"/>}
    <details><summary>Save consent withdrawal key</summary><p>Keep this key private.</p><code>{result.withdrawalKey}</code>
      <p><a href={"/withdraw/" + result.withdrawalKey}>Open withdrawal page</a></p></details>
    <div><button className="button danger" disabled={busy} onClick={withdraw}>Withdraw registration</button></div>
    {error && <p className="form-error" role="alert">{error}</p>}</div>;
  return <form className="stack" onSubmit={send}><label>School or group label<input name="label" minLength={2} maxLength={100} placeholder="Use a school or group label" required/></label>
    <label>Number of participants<input name="size" type="number" required min={1} max={100} defaultValue={1}/></label>
    <label className="checkbox-label"><input name="consent" type="checkbox" required/> I am authorised to register this group. I consent to the use of this information for attendance and event administration.</label>
    <p className="muted">Use a group label and keep individual student names private.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="button primary" disabled={busy}>Submit registration</button>
  </form>;
}
