import { z } from "zod";
import { moduleFor, type Module } from "@/lib/modules";
import { db } from "./db";
import { HttpError } from "./errors";
import type { Prisma } from "@/generated/prisma/client";

export const customFieldTypes = ["text", "textarea", "email", "url", "number", "date", "datetime", "checkbox"] as const;
export const customFieldSchema = z.object({
  key: z.string().regex(/^custom-[a-z0-9]+(?:-[a-z0-9]+)*$/).max(65),
  label: z.string().trim().min(1).max(80), type: z.enum(customFieldTypes),
});
export const customFieldList = z.array(customFieldSchema).max(30);

export async function configuredModule(orgId: string, kind: string, tx: Prisma.TransactionClient = db): Promise<Module> {
  const definition = moduleFor(kind);
  if (!definition) throw new HttpError(404, "This workspace does not exist.");
  const config = await tx.setting.findUnique({ where: { organisationId_key: { organisationId: orgId, key: "fields:" + kind } } });
  const fields = customFieldList.catch([]).parse(config?.value ?? []);
  return fields.length ? { ...definition, fields: [...definition.fields, ...fields] } : definition;
}
