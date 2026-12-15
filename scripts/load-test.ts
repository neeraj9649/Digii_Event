import "dotenv/config";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { createOrganisation } from "../src/server/bootstrap";
import { db } from "../src/server/db";
import { listRecords } from "../src/server/records";
import { type Actor } from "../src/server/auth";

const dbName = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/unknown").pathname;
if (!dbName.endsWith("_test") || process.env.RUN_DATABASE_TESTS !== "true") throw new Error("Use an isolated _test database.");
const count = Number(process.env.LOAD_SCHOOLS ?? 10_000);
if (!Number.isInteger(count) || count < 500 || count > 100_000) throw new Error("LOAD_SCHOOLS must be between 500 and 100,000.");
const slug = "load-" + randomUUID();
const { organisation } = await createOrganisation({ slug, name: "Synthetic load test", email: slug + "@example.com", admin: "Synthetic Administrator", password: randomUUID() });
const actor: Actor = {
  orgId: organisation.id, orgName: organisation.name, slug, timezone: organisation.timezone, currency: organisation.currency,
  demo: true, userId: organisation.userId, name: "Synthetic Administrator", email: slug + "@example.com",
  city: null, departmentId: null, programmeId: null, portalKind: null, subjectId: null,
  grants: [{ module: "schools", action: "view", scope: "ORGANISATION" }], roleNames: [],
};

try {
  await db.$executeRaw`
    INSERT INTO "Record" ("id", "organisationId", "kind", "title", "status", "city", "createdBy", "updatedBy", "updatedAt")
    SELECT gen_random_uuid(), ${actor.orgId}::uuid, 'schools', 'Synthetic Academy ' || number, 'identified',
      CASE WHEN MOD(number, 3) = 0 THEN 'Pune' WHEN MOD(number, 3) = 1 THEN 'Bengaluru' ELSE 'Mumbai' END,
      ${actor.userId}::uuid, ${actor.userId}::uuid, now()
    FROM generate_series(1, ${count}::integer) AS number
  `;
  await listRecords(actor, "schools", {});
  const durations: number[] = [];
  const started = performance.now();
  await Promise.all(Array.from({ length: 10 }, async (_, worker) => {
    for (let call = 0; call < 20; call++) {
      const sequence = worker * 20 + call;
      const operation = performance.now();
      const result = await listRecords(actor, "schools", sequence % 2
        ? { q: "Academy 8", city: "Pune", sort: "title", order: "asc" }
        : { page: sequence % 10 + 1, status: "identified" });
      if (!result.records.length) throw new Error("Unexpected empty query result.");
      durations.push(performance.now() - operation);
    }
  }));
  const elapsed = performance.now() - started;
  durations.sort((a, b) => a - b);
  const percentile = (p: number) => Math.round(durations[Math.ceil(durations.length * p) - 1] * 10) / 10;
  console.log(JSON.stringify({ fixtureRecords: count, queries: durations.length, concurrency: 10, p50Milliseconds: percentile(.5),
    p95Milliseconds: percentile(.95), p99Milliseconds: percentile(.99), queriesPerSecond: Math.round(durations.length * 1000 / elapsed) }));
} finally {
  await db.$disconnect();
}
