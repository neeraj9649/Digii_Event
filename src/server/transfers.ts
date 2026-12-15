import { parse } from "csv-parse/sync";
import { inflateRawSync } from "node:zlib";
import { zipSync } from "fflate";
import readXlsxFile from "read-excel-file/node";
import writeXlsxFile from "write-excel-file/node";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { z } from "zod";
import { allow, type Actor } from "./auth";
import { db } from "./db";
import { configuredModule } from "./custom-fields";
import { HttpError } from "./errors";
import { createRecord, listFilter, log, serialise } from "./records";
import { recordInput, safeCsv, validateDetails, type RecordInput } from "@/lib/validation";

const importLimit = 200;
const exportLimit = 2000;
const importKinds = ["schools", "contacts", "employees", "speakers", "sponsors", "government", "tasks"];
const attachment = (name: string, mime: string) => ({
  "Content-Type": mime, "Content-Disposition": "attachment; filename=" + name, "Cache-Control": "private, no-store",
});

async function columns(orgId: string, kind: string) {
  const definition = await configuredModule(orgId, kind);
  return ["title", "description", ...(definition.city ? ["city"] : []), ...(definition.schedule ? ["startAt"] : []),
    ...(definition.deadline ? ["dueAt"] : []), ...(definition.money ? ["amount"] : []),
    ...definition.fields.map(field => field.key), ...definition.links.map(link => "link_" + link.key)];
}

export async function importTemplate(actor: Actor, kind: string) {
  allow(actor, kind, "import");
  if (!importKinds.includes(kind)) throw new HttpError(422, "Import is unavailable for this module.");
  return new Response((await columns(actor.orgId, kind)).join(",") + "\r\n", { headers: attachment(kind + "-template.csv", "text/csv; charset=utf-8") });
}

export async function exportRecords(actor: Actor, kind: string, query: object, format: string) {
  allow(actor, kind, "export");
  const { where, filter } = listFilter(actor, kind, query, "export");
  const definition = await configuredModule(actor.orgId, kind);
  const raw = await db.record.findMany({ where, orderBy: [{ [filter.sort]: filter.order }, { id: "asc" }], take: exportLimit + 1 });
  if (raw.length > exportLimit) throw new HttpError(422, "Filter to 2,000 records or fewer before exporting.");
  const fields = ["title", "status", "city", "startAt", "dueAt", "amount", "currency", ...definition.fields.map(field => field.key)];
  const rows = raw.map(row => {
    const dto = serialise(row);
    const values = { ...dto, ...(dto.details as Record<string, unknown>) };
    return fields.map(field => String((values as Record<string, unknown>)[field] ?? ""));
  });
  await log(db, actor, null, "records-exported", { kind, format, count: rows.length }, true);
  if (format === "csv") return new Response([fields, ...rows].map(row => row.map(safeCsv).join(",")).join("\r\n") + "\r\n", { headers: attachment(kind + ".csv", "text/csv; charset=utf-8") });
  if (format === "xlsx") {
    const data = [fields, ...rows].map((row, index) => row.map(value => ({ value, type: String, ...(index === 0 ? { fontWeight: "bold" as const } : {}) })));
    const bytes = await writeXlsxFile(data, { sheet: definition.label.slice(0, 30) }).toBuffer();
    return new Response(Buffer.from(bytes), { headers: attachment(kind + ".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") });
  }
  if (format !== "pdf") throw new HttpError(422, "Unsupported export format.");
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const ascii = (value: string) => value.replace(/[^\x20-\x7e]/g, "?").slice(0, 116);
  for (let offset = 0; offset < Math.max(rows.length, 1); offset += 38) {
    const page = pdf.addPage([595, 842]);
    page.drawText(ascii(definition.label + " | " + actor.orgName), { x: 35, y: 795, font, size: 17 });
    page.drawText("Title  /  Status  /  City", { x: 35, y: 766, font, size: 10 });
    rows.slice(offset, offset + 38).forEach((row, index) => page.drawText(ascii(row.slice(0, 3).filter(Boolean).join("  /  ")), { x: 35, y: 744 - index * 18, font, size: 9 }));
  }
  return new Response(Buffer.from(await pdf.save()), { headers: attachment(kind + ".pdf", "application/pdf") });
}

function validateWorkbook(bytes: Buffer) {
  const end = bytes.lastIndexOf(Buffer.from("504b0506", "hex"));
  if (end < 0 || end + 22 > bytes.length || bytes.readUInt16LE(end + 4) !== 0 || bytes.readUInt16LE(end + 6) !== 0) throw new HttpError(422, "Invalid Excel workbook.");
  const entries = bytes.readUInt16LE(end + 10);
  const limit = 12 * 1024 * 1024;
  if (entries > 200) throw new HttpError(413, "Too many Excel archive entries.");
  let offset = bytes.readUInt32LE(end + 16);
  let total = 0;
  const names = new Set<string>();
  const files: Record<string, Uint8Array> = {};
  for (let index = 0; index < entries; index++) {
    if (offset + 46 > end || bytes.readUInt32LE(offset) !== 0x02014b50) throw new HttpError(422, "Invalid Excel workbook.");
    const flags = bytes.readUInt16LE(offset + 8);
    const method = bytes.readUInt16LE(offset + 10);
    const compressed = bytes.readUInt32LE(offset + 20);
    const expanded = bytes.readUInt32LE(offset + 24);
    const nameLength = bytes.readUInt16LE(offset + 28);
    const name = bytes.subarray(offset + 46, offset + 46 + nameLength).toString("utf8");
    if (flags & 1 || ![0, 8].includes(method) || !/^[a-z0-9_.\[\]/-]+$/i.test(name) || name.startsWith("/") ||
        name.split("/").some(part => ["..", "__proto__", "constructor", "prototype"].includes(part)) || names.has(name)) {
      throw new HttpError(422, "The Excel archive has an unsupported entry.");
    }
    names.add(name);
    const local = bytes.readUInt32LE(offset + 42);
    if (local + 30 > end || bytes.readUInt32LE(local) !== 0x04034b50) throw new HttpError(422, "Invalid Excel archive entry.");
    const dataAt = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    total += expanded;
    if (dataAt + compressed > end || total > limit) throw new HttpError(413, "The Excel workbook expands beyond the import limit.");
    const data = bytes.subarray(dataAt, dataAt + compressed);
    const contents = method === 8 ? inflateRawSync(data, { maxOutputLength: Math.max(expanded, 1) }) : data;
    if (contents.byteLength !== expanded || (name.endsWith(".xml") && expanded > 4 * 1024 * 1024)) throw new HttpError(413, "Invalid or oversized workbook contents.");
    if (name.endsWith(".xml") || name.endsWith(".rels")) {
      if (/<!DOCTYPE|<!ENTITY/i.test(contents.toString("utf8"))) throw new HttpError(422, "Workbook declarations are not supported.");
      files[name] = contents;
    }
    offset += 46 + nameLength + bytes.readUInt16LE(offset + 30) + bytes.readUInt16LE(offset + 32);
  }
  return Buffer.from(zipSync(files, { level: 0 }));

}

async function sheetRows(file: File): Promise<string[][]> {
  if (/\.csv$/i.test(file.name)) {
    return parse(await file.text(), { bom: true, skip_empty_lines: true, relax_column_count: false, max_record_size: 40_000, to: importLimit + 2 }) as string[][];
  }
  if (!/\.xlsx$/i.test(file.name)) throw new HttpError(422, "Choose a CSV or XLSX file.");
  const bytes = Buffer.from(await file.arrayBuffer());
  const rows = await readXlsxFile(validateWorkbook(bytes));
  if (!rows.length || rows.length > importLimit + 1 || rows.some(row => row.length > 100)) throw new HttpError(422, "The first worksheet must contain up to 200 data rows and 100 columns.");
  return rows.map(row => row.map(value => value instanceof Date ? value.toISOString() : value === null ? "" : String(value)));

}

const parseMapping = z.record(z.string().max(120), z.string().max(100));
export async function transferImport(actor: Actor, kind: string, request: Request, commit: boolean) {
  allow(actor, kind, "import");
  allow(actor, kind, "create");
  if (!importKinds.includes(kind)) throw new HttpError(422, "Import is unavailable for this module.");
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (!contentLength || contentLength > 1_100_000) throw new HttpError(413, "Import files may be up to 1 MB.");
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size > 1_048_576) throw new HttpError(422, "Select a file under 1 MB.");
  const definition = await configuredModule(actor.orgId, kind);
  const allowed = await columns(actor.orgId, kind);
  let mapping: Record<string, string> = {};
  try { mapping = parseMapping.parse(JSON.parse(String(form.get("mapping") || "{}"))); } catch { throw new HttpError(422, "Column mapping must be a JSON object."); }
  let rows: string[][];
  try { rows = await sheetRows(file); } catch (error) { if (error instanceof HttpError) throw error; throw new HttpError(422, "The file could not be read."); }
  const [header, ...values] = rows;
  if (!header || !values.length || values.length > importLimit) throw new HttpError(422, "Import between 1 and 200 data rows at a time.");
  const names = header.map(title => Object.hasOwn(mapping, title.trim()) ? mapping[title.trim()] : title.trim());
  if (names.filter(name => allowed.includes(name)).length !== new Set(names.filter(name => allowed.includes(name))).size || !names.includes("title")) throw new HttpError(422, "Map one column to title and remove duplicate mappings.");
  const result: { row: number; title: string; result: string; id?: string }[] = [];
  const seen = new Set<string>();
  for (const [index, cells] of values.entries()) {
    const valuesByName = Object.fromEntries(names.map((name, i) => [name, cells[i]?.trim() ?? ""]));
    const input: RecordInput = { title: valuesByName.title, description: valuesByName.description ?? "", city: valuesByName.city || null,
      startAt: valuesByName.startAt || null, dueAt: valuesByName.dueAt || null, amount: valuesByName.amount || null,
      details: Object.fromEntries(definition.fields.filter(field => valuesByName[field.key]).map(field => {
        const value = valuesByName[field.key];
        return [field.key, field.type === "number" ? Number(value) : field.type === "checkbox" ? /^(yes|true|1)$/i.test(value) : value];
      })),
      links: Object.fromEntries(definition.links.filter(link => valuesByName["link_" + link.key]).map(link => [link.key, valuesByName["link_" + link.key].split("|").map(value => value.trim())])),
    };
    try {
      const parsed = recordInput.parse(input);
      validateDetails(definition, parsed.details);
      const uniqueKey = definition.unique === "title" ? parsed.title.toLowerCase().normalize("NFKC").replace(/\s+/g, " ") + "|" + (parsed.city ?? "").toLowerCase()
        : definition.unique === "email" && typeof parsed.details.email === "string" ? parsed.details.email.toLowerCase() : null;
      if (uniqueKey && (seen.has(uniqueKey) || await db.record.count({ where: { organisationId: actor.orgId, kind, uniqueKey } }))) {
        throw new HttpError(409, "Duplicate record.");
      }
      if (uniqueKey) seen.add(uniqueKey);
      if (commit) {
        const row = await createRecord(actor, kind, input);
        result.push({ row: index + 2, title: input.title, result: "Imported", id: row.id });
      } else result.push({ row: index + 2, title: input.title, result: "Ready to import" });
    } catch (error) {
      result.push({ row: index + 2, title: input.title, result: error instanceof z.ZodError ? error.issues[0]?.message ?? "Invalid input." :
        error instanceof HttpError ? error.message : "Row rejected or conflicts with another record." });
    }
  }
  if (commit) await log(db, actor, null, "records-imported", { kind, total: result.length, imported: result.filter(row => row.id).length }, true);
  return result;
}

export function supportsImport(kind: string) { return importKinds.includes(kind); }
