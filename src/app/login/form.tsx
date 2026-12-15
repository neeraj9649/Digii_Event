"use client";

import { type FormEvent, useState } from "react";
import { ArrowRight } from "lucide-react";
import { api } from "@/components/transport";

export function LoginForm() {
  const [mfa, setMfa] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const { data } = await api<{ data: { needsCode: boolean; portal?: boolean } }>("/api/auth/login", { method: "POST", body: JSON.stringify(fields) });
      if (data.needsCode) setMfa(true);
      else window.location.assign(data.portal ? "/portal" : "/");
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  return <form className="stack" onSubmit={onSubmit}>
    <label>Organisation slug<input name="organisation" autoComplete="organization" required maxLength={60} placeholder="your-organisation" readOnly={mfa}/></label>
    <label>Email<input name="email" autoComplete="username" type="email" required readOnly={mfa}/></label>
    <label>Password<input name="password" autoComplete="current-password" type="password" required readOnly={mfa}/></label>
    {mfa && <label>Authenticator code<input name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoFocus/></label>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="button primary" disabled={busy}>{busy ? "Signing in…" : mfa ? "Verify and sign in" : "Sign in"} <ArrowRight size={17}/></button>
    {mfa && <button className="button" type="button" onClick={() => { setMfa(false); setError(""); }}>Use different credentials</button>}
  </form>;
}
