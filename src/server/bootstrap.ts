import { z } from "zod";
import { modules } from "@/lib/modules";
import { roleDefaults } from "@/lib/policy";
import { db } from "./db";
import { communicationTemplates } from "./templates";
import { encrypt, newTotpSecret, passwordHash } from "./crypto";

const bootstrapSchema = z.object({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(60), name: z.string().trim().min(2).max(160),
  email: z.email().max(254), password: z.string().min(14).max(128), admin: z.string().trim().min(2).max(160),
});

export async function createOrganisation(input: z.input<typeof bootstrapSchema>, demo = false) {
  const data = bootstrapSchema.parse(input);
  const secret = newTotpSecret();
  const password = await passwordHash(data.password);
  const encrypted = encrypt(secret);
  const organisation = await db.$transaction(async tx => {
    const org = await tx.organisation.create({ data: { slug: data.slug, name: data.name, demo } });
    const user = await tx.user.create({ data: {
      email: data.email.toLowerCase(), name: data.admin, passwordHash: password, mfaSecret: encrypted,
    } });
    await tx.stage.createMany({ data: modules.flatMap(module => module.stages.map((stage, index) => ({
      organisationId: org.id, kind: module.kind, key: stage.key, label: stage.label, position: index,
    }))) });
    await tx.membership.create({ data: { organisationId: org.id, userId: user.id } });
    for (const role of roleDefaults) {
      const created = await tx.role.create({ data: {
        organisationId: org.id, name: role.name, systemKey: role.key, requiresMfa: role.mfa ?? false,
        grants: { createMany: { data: role.grants, skipDuplicates: true } },
      } });
      if (role.key === "org-admin") await tx.membershipRole.create({ data: { organisationId: org.id, userId: user.id, roleId: created.id } });
    }
    await tx.record.createMany({ data: communicationTemplates.map(([title, subject, body]) => ({
      organisationId: org.id, kind: "communication-templates", status: "active", title,
      createdBy: user.id, updatedBy: user.id, details: { subject, body },
    })) });
    await tx.activity.create({ data: { organisationId: org.id, actorId: user.id, action: "organisation-created", security: true } });
    return { ...org, userId: user.id };
  }, { timeout: 20_000 });
  return { organisation, secret };
}
