import { z } from "zod";
import type { Field, Module } from "./modules";

export const uuid = z.uuid();
export const stateKey = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80);
const timestamp = z.string().refine(value => /^\d{4}-\d{2}-\d{2}(?:T\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d))?$/.test(value) && Number.isFinite(Date.parse(value)), "Use a valid date or an ISO timestamp with timezone.");

export const recordInput = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(10000).default(""),
  status: stateKey.optional(),
  city: z.string().trim().max(120).nullable().optional(),
  programmeId: uuid.nullable().optional(),
  departmentId: uuid.nullable().optional(),
  ownerId: uuid.nullable().optional(),
  assignees: z.array(uuid).max(25).optional(),
  startAt: timestamp.nullable().optional(),
  dueAt: timestamp.nullable().optional(),
  amount: z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/).nullable().optional(),
  details: z.record(z.string().max(100), z.union([z.string().max(10000), z.number(), z.boolean(), z.null()])).default({}),
  links: z.record(z.string().max(100), z.array(uuid).max(30)).default({}),
}).strict();

export type RecordInput = z.input<typeof recordInput>;
export type ParsedRecord = z.output<typeof recordInput>;

function fieldSchema(field: Field): z.ZodType {
  switch (field.type) {
    case "checkbox": return z.boolean();
    case "number": return z.number().int().min(0).max(
      ["probability", "quality", "progress", "weight"].includes(field.key) ? 100 : field.key === "rating" ? 5 : 50_000_000,
    );
    case "email": return z.email().max(254).transform(value => value.toLowerCase());
    case "url": return z.url({ protocol: /^https?$/ }).max(1000);
    case "datetime":
    case "date": return timestamp;
    case "select": return z.string().refine(value => field.choices?.includes(value), "Select an available option.");
    default: return z.string().trim().max(field.type === "textarea" ? 10000 : 500);
  }
}

export function validateDetails(module: Module, details: ParsedRecord["details"]) {
  const result: ParsedRecord["details"] = {};
  const available = new Set(module.fields.map(field => field.key));
  for (const key of Object.keys(details)) {
    if (!available.has(key)) throw new z.ZodError([{ code: "custom", path: [key], message: "Unknown field." }]);
  }
  for (const field of module.fields) {
    const value = details[field.key];
    if (value === null || value === undefined || value === "") {
      if (field.required) throw new z.ZodError([{ code: "custom", path: [field.label], message: "Required." }]);
      continue;
    }
    const parsed = fieldSchema(field).safeParse(value);
    if (!parsed.success) throw new z.ZodError([{ code: "custom", path: [field.label], message: parsed.error.issues[0].message }]);
    result[field.key] = parsed.data as string | number | boolean;
  }
  return result;
}

export function minorUnits(value: string) {
  const [units, fraction = ""] = value.split(".");
  return BigInt(units) * 100n + BigInt(fraction.padEnd(2, "0"));
}

export function decimalAmount(minor: bigint | string) {
  const amount = BigInt(minor);
  const unsigned = amount < 0n ? -amount : amount;
  return (amount < 0n ? "-" : "") + String(unsigned / 100n) + "." + String(unsigned % 100n).padStart(2, "0");
}

export function safeCsv(value: string) {
  const protectedValue = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + protectedValue.replaceAll('"', '""') + '"';
}

export const listingQuery = z.object({
  q: z.string().trim().max(120).catch("").default(""), status: stateKey.optional().catch(undefined),
  city: z.string().trim().max(120).optional().catch(undefined),
  assigned: z.enum(["me", "all"]).catch("all").default("all"),
  slice: z.enum(["upcoming", "overdue", "pending"]).optional().catch(undefined),
  relationId: uuid.optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(100_000).catch(1).default(1),
  sort: z.enum(["title", "status", "city", "createdAt", "updatedAt", "startAt", "dueAt"]).catch("updatedAt").default("updatedAt"),
  order: z.enum(["asc", "desc"]).catch("desc").default("desc"),
  view: z.enum(["table", "board"]).catch("table").default("table"),
});

export type ListingQuery = z.output<typeof listingQuery>;
