import { z } from "zod";
import { allow, rateLimit, type Actor } from "./auth";
import { integrations } from "./delivery";
import { HttpError } from "./errors";
import { overview } from "./overview";
import { db } from "./db";
import { log } from "./records";

export const assistantFocus = {
  relationships: "Draft a relationship review checklist and follow-up priorities for school operations.",
  event: "Draft an event delivery checklist and a sample agenda with illustrative time blocks.",
  sponsorship: "Draft a sponsorship review outline and list the deliverable questions staff should verify.",
  speakers: "Draft a speaker matching rubric based on expertise, availability and audience suitability.",
  people: "Draft an employee workload review outline based on the provided aggregates.",
  executive: "Summarise operational counts and suggest questions for the weekly management meeting.",
} as const;

const input = z.object({ focus: z.enum(["relationships", "event", "sponsorship", "speakers", "people", "executive"]) });
export async function draftAssistant(actor: Actor, raw: unknown) {
  allow(actor, "reports", "view");
  if (!integrations().ai) throw new HttpError(503, "AI is unconfigured. Set AI_API_KEY and AI_MODEL.");
  await rateLimit("assistant:" + actor.orgId + ":" + actor.userId, 6, 3_600_000);
  const { focus } = input.parse(raw);
  const data = await overview(actor, "30");
  const totals = data.counts.map(item => [item.label, item.value]);
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST", signal: AbortSignal.timeout(30_000),
    headers: { Authorization: "Bearer " + process.env.AI_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ model: process.env.AI_MODEL, store: false, max_output_tokens: 900,
      instructions: "You are a school operations drafting assistant. Use only supplied aggregate values as facts. Clearly label suggestions and request missing information where necessary. Avoid personal information, named records, financial commitments, or any claim that an action has been taken.",
      input: assistantFocus[focus] + "\nAuthorised 30-day organisation aggregates: " + JSON.stringify(totals) }),
  });
  if (!response.ok) throw new HttpError(502, "The AI provider could not generate a draft.");
  const parsed = z.object({ output: z.array(z.object({ content: z.array(z.object({ type: z.string(), text: z.string().optional() })).optional() })) }).parse(await response.json());
  const draft = parsed.output.flatMap(item => item.content ?? []).filter(item => item.type === "output_text").map(part => part.text).filter(Boolean).join("\n");
  if (!draft) throw new HttpError(502, "The AI provider returned no draft.");
  await log(db, actor, null, "assistant-draft-generated", { focus }, true);
  return { draft };
}
