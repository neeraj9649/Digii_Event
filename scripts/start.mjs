import "dotenv/config";
import { cp } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = new URL("../.next/", import.meta.url);
await cp(new URL("static/", root), new URL("standalone/.next/static/", root), { recursive: true });
process.env.HOSTNAME = process.env.LISTEN_HOST ?? "127.0.0.1";
await import(fileURLToPath(new URL("standalone/server.js", root)));
