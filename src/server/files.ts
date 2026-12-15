import { randomUUID } from "node:crypto";
import { GetObjectCommand, PutObjectCommand, DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { type Actor } from "./auth";
import { db } from "./db";
import { HttpError } from "./errors";
import { getRecord, log } from "./records";

const maximumBytes = 15 * 1024 * 1024;
const types = new Map<string, { ext: string; matches: (bytes: Buffer) => boolean }>([
  ["application/pdf", { ext: "pdf", matches: value => value.subarray(0, 5).toString() === "%PDF-" }],
  ["image/png", { ext: "png", matches: value => value.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) }],
  ["image/jpeg", { ext: "jpg", matches: value => value.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex")) }],
  ["image/webp", { ext: "webp", matches: value => value.subarray(0, 4).toString() === "RIFF" && value.subarray(8, 12).toString() === "WEBP" }],
]);

function storage() {
  const bucket = process.env.S3_BUCKET;
  const region = process.env.S3_REGION;
  if (!bucket || !region) throw new HttpError(503, "Private file storage is unconfigured. Set S3_BUCKET and S3_REGION.");
  return { bucket, client: new S3Client({ region, endpoint: process.env.S3_ENDPOINT || undefined, forcePathStyle: Boolean(process.env.S3_ENDPOINT) }) };
}

export async function uploadDocument(actor: Actor, id: string, request: Request) {
  await getRecord(actor, "documents", id, "edit");
  const length = Number(request.headers.get("content-length") ?? 0);
  if (!length || length > maximumBytes + 32 * 1024) throw new HttpError(413, "Files may be up to 15 MB.");
  const value = (await request.formData()).get("file");
  if (!(value instanceof File) || !value.size || value.size > maximumBytes) throw new HttpError(422, "Select a file under 15 MB.");
  const bytes = Buffer.from(await value.arrayBuffer());
  const type = types.get(value.type);
  if (!type?.matches(bytes)) throw new HttpError(422, "Upload a valid PDF, JPEG, PNG or WebP file.");
  const { bucket, client } = storage();
  const fileName = (value.name.replace(/\.[^.]*$/, "").replace(/[^\p{L}\p{N} _-]/gu, "_").trim() || "document").slice(0, 130) + "." + type.ext;
  const objectKey = [actor.orgId, id, randomUUID()].join("/");
  await client.send(new PutObjectCommand({ Bucket: bucket, Key: objectKey, Body: bytes, ContentType: value.type,
    ServerSideEncryption: "AES256" }));
  try {
    return await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id}, 31))::text`;
      const record = await getRecord(actor, "documents", id, "edit", tx);
      if (record.status === "approved") throw new HttpError(409, "Create a revised document before replacing an approved file.");
      const previous = await tx.documentVersion.findFirst({ where: { organisationId: actor.orgId, recordId: id }, orderBy: { number: "desc" } });
      const version = await tx.documentVersion.create({ data: { organisationId: actor.orgId, recordId: id, number: (previous?.number ?? 0) + 1,
        objectKey, fileName, mime: value.type, size: value.size, uploadedBy: actor.userId } });
      await log(tx, actor, id, "document-uploaded", { version: version.number }, true);
      return { number: version.number, fileName: version.fileName };
    });
  } catch (error) {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey })).catch(() => {
      console.error(JSON.stringify({ event: "object_cleanup_failed", key: objectKey }));
    });
    throw error;
  }
}

export async function downloadDocument(actor: Actor, id: string, number: number) {
  await getRecord(actor, "documents", id);
  const version = await db.documentVersion.findUnique({ where: { organisationId_recordId_number: { organisationId: actor.orgId, recordId: id, number } } });
  if (!version) throw new HttpError(404, "File version not found.");
  const { bucket, client } = storage();
  const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: version.objectKey }));
  if (!result.Body) throw new HttpError(404, "File not found.");
  await log(db, actor, id, "document-downloaded", { version: number }, true);
  return new Response(result.Body.transformToWebStream(), { headers: {
    "Content-Type": "application/octet-stream", "Content-Length": String(version.size), "Cache-Control": "private, no-store",
    "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(version.fileName),
  } });
}
