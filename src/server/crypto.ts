import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const dummyHash = "00000000000000000000000000000000:" + "00".repeat(64);

export const hash = (input: string) => createHash("sha256").update(input).digest("hex");
export const randomToken = () => randomBytes(32).toString("base64url");

export async function passwordHash(password: string) {
  const salt = randomBytes(16).toString("hex");
  const derived = await scryptAsync(password, salt, 64) as Buffer;
  return salt + ":" + derived.toString("hex");
}

export async function verifyPassword(password: string, stored?: string) {
  const [salt, value] = (stored ?? dummyHash).split(":");
  const actual = await scryptAsync(password, salt, 64) as Buffer;
  const expected = Buffer.from(value, "hex");
  return !!stored && actual.length === expected.length && timingSafeEqual(actual, expected);
}

function encryptionKey() {
  const value = process.env.APP_ENCRYPTION_KEY ?? "";
  if (!/^[a-f0-9]{64}$/i.test(value)) throw new Error("Set APP_ENCRYPTION_KEY to 32 hex-encoded bytes.");
  return Buffer.from(value, "hex");
}

export function encrypt(secret: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const payload = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), payload].map(part => part.toString("base64url")).join(".");
}

export function decrypt(stored: string) {
  const [iv, tag, data] = stored.split(".").map(part => Buffer.from(part, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

export function newTotpSecret() {
  const bytes = randomBytes(20);
  const bits = [...bytes].map(byte => byte.toString(2).padStart(8, "0")).join("");
  return (bits.match(/.{5}/g) ?? []).map(segment => alphabet[parseInt(segment, 2)]).join("");
}

export function totp(secret: string, step: number) {
  const bits = [...secret].map(char => alphabet.indexOf(char).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map(part => parseInt(part, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", key).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  const code = (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, "0");
}

export function matchingStep(secret: string, code: string, now = Date.now()) {
  if (!/^\d{6}$/.test(code)) return null;
  const step = Math.floor(now / 30_000);
  return [step, step - 1, step + 1].find(candidate => timingSafeEqual(Buffer.from(totp(secret, candidate)), Buffer.from(code))) ?? null;
}
