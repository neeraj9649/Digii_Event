import "dotenv/config";
import { setTimeout as delay } from "node:timers/promises";
import { db } from "./db";
import { runOneJob } from "./jobs";

let stop = false;
process.on("SIGTERM", () => { stop = true; });
process.on("SIGINT", () => { stop = true; });
let nextCleanup = 0;
while (!stop) {
  try {
    const now = Date.now();
    if (now >= nextCleanup) {
      await db.$transaction([
        db.session.deleteMany({ where: { expiresAt: { lt: new Date(now) } } }),
        db.rateBucket.deleteMany({ where: { expiresAt: { lt: new Date(now - 86_400_000) } } }),
        db.idempotency.deleteMany({ where: { createdAt: { lt: new Date(now - 30 * 86_400_000) } } }),
      ]);
      nextCleanup = now + 3_600_000;
    }
    if (!await runOneJob()) await delay(1800);
  } catch {
    console.error(JSON.stringify({ event: "worker_error" }));
    await delay(5000);
  }
}
await db.$disconnect();
