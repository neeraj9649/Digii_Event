import { notFound } from "next/navigation";
import { ActionForm, ApprovalLevels, CustomFieldConfig, StageConfig } from "@/components/operations";
import { customFieldTypes } from "@/server/custom-fields";
import { modules } from "@/lib/modules";
import { getConfiguration } from "@/server/admin";
import { can, pageActor } from "@/server/auth";
import { googleConfigured } from "@/server/google-calendar";
import { integrations } from "@/server/delivery";

export default async function Page() {
  const actor = await pageActor();
  if (!can(actor, "settings", "manage")) notFound();
  const values = await getConfiguration(actor);
  const providers = integrations();
  return <><div className="page-heading"><div><h1>Settings</h1><p>{actor.orgName} · {actor.timezone} · {actor.currency}</p></div></div>
    <div className="stack">
      <section className="panel section-panel"><h2>Organisation profile</h2>
        <ActionForm endpoint="/api/settings/profile" submit="Save profile"><div className="form-grid">
          <label>Organisation name<input name="name" required maxLength={160} defaultValue={actor.orgName}/></label>
          <label>Time zone<input name="timezone" required maxLength={80} defaultValue={actor.timezone}/></label>
          <label>Currency code<input name="currency" required pattern="[A-Z]{3}" maxLength={3} defaultValue={actor.currency}/></label>
        </div></ActionForm>
      </section>
      <section className="panel section-panel"><h2>Integrations</h2><dl className="detail-grid">{[
        ["Email", providers.email, "SMTP_URL and SMTP_FROM"],
        ["WhatsApp", providers.whatsapp, "WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_ID and WHATSAPP_API_VERSION"],
        ["WhatsApp delivery webhooks", providers.whatsappWebhook, "WHATSAPP_APP_SECRET and WHATSAPP_VERIFY_TOKEN"],
        ["Private document storage", providers.storage, "S3_BUCKET and S3_REGION, plus workload credentials"],
        ["Google Calendar", googleConfigured(actor.slug), "GOOGLE_CALENDAR_ORG_SLUG, GOOGLE_CALENDAR_ID and the OAuth variables"],
        ["AI assistant", providers.ai, "AI_API_KEY and AI_MODEL"],
      ].map(([label, active, config]) => <div key={String(label)}><dt>{label}</dt><dd>{active ? <span className="badge success">Configured</span> : <span className="badge warning">Unconfigured</span>}</dd>
        <dd>{!active && <small>Set {config} in the server environment.</small>}</dd></div>)}</dl></section>
      {can(actor, "administration", "manage") && <section className="panel section-panel"><h2>Pipeline stages</h2>
        <p className="muted">Create a stage or update its label and position.</p><StageConfig moduleOptions={modules.map(({ kind, label }) => ({ kind, label }))}/></section>}
      {can(actor, "administration", "manage") && <section className="panel section-panel"><h2>Custom fields</h2>
        <p className="muted">Add an optional field or update the label of an existing field.</p>
        <CustomFieldConfig moduleOptions={modules.map(({ kind, label }) => ({ kind, label }))} fieldTypes={customFieldTypes}/>
      </section>}
      <section className="panel section-panel"><h2>Approval policy</h2><p className="muted">Configure one to three reviewers using module keys, such as finance.</p>
        <ApprovalLevels value={values.find(setting => setting.key === "approval-levels")?.value}/></section>
    </div></>;
}
