import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { type Actor } from "./auth";
import { db } from "./db";
import { HttpError } from "./errors";
import { getRecord } from "./records";
import { decimalAmount } from "@/lib/validation";

export async function invoiceFile(actor: Actor, id: string) {
  const record = await getRecord(actor, "finance", id);
  const data = record.details as { category?: string; invoiceNumber?: string; taxNumber?: string; tax?: number; account?: string };
  const entry = await db.financeEntry.findUnique({ where: { organisationId_recordId: { organisationId: actor.orgId, recordId: id } } });
  if (!entry || entry.direction !== "RECEIVABLE" || !data.invoiceNumber) throw new HttpError(404, "Posted invoice not found.");
  const reversal = await db.financeEntry.count({ where: { organisationId: actor.orgId, direction: "REVERSAL_RECEIVABLE",
    record: { outgoing: { some: { relation: "reverses", targetId: id } } } } });
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const safe = (text: string) => text.replace(/[^\x20-\x7e]/g, "?").slice(0, 170);
  const write = (value: string, y: number, size = 12, heading = false) => page.drawText(safe(value), { x: 52, y, size, font: heading ? bold : regular, maxWidth: 490, lineHeight: 15 });
  write(actor.orgName, 779, 19, true);
  write(reversal ? "Invoice (reversed)" : "Invoice", 730, 27, true);
  write("Invoice number " + data.invoiceNumber, 691, 13, true);
  write("Posted " + entry.postedAt.toISOString().slice(0, 10), 665);
  if (record.dueAt) write("Due " + record.dueAt.toISOString().slice(0, 10), 643);
  if (data.taxNumber) write("GST number " + data.taxNumber, 620);
  write(record.title, 570, 15, true);
  write(data.account ?? entry.account, 535);
  const tax = BigInt(data.tax ?? 0);
  page.drawLine({ start: { x: 52, y: 507 }, end: { x: 540, y: 507 }, thickness: 1, color: rgb(.81, .83, .9) });
  write("Subtotal " + entry.currency + " " + decimalAmount(entry.minor - tax), 475);
  write("Tax " + entry.currency + " " + decimalAmount(tax), 450);
  write("Total " + entry.currency + " " + decimalAmount(entry.minor), 410, 17, true);
  const basename = data.invoiceNumber.replace(/[^a-z0-9_-]/gi, "-").slice(0, 60);
  return new Response(Buffer.from(await pdf.save()), { headers: {
    "Content-Type": "application/pdf", "Content-Disposition": "attachment; filename=invoice-" + basename + ".pdf", "Cache-Control": "private, no-store",
  } });
}
