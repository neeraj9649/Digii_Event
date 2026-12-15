import "dotenv/config";
import { writeFile } from "node:fs/promises";
import { createOrganisation } from "../src/server/bootstrap";
import { db } from "../src/server/db";
import { createRecord } from "../src/server/records";
import type { Actor } from "../src/server/auth";
import { passwordHash } from "../src/server/crypto";
import { roleDefaults } from "../src/lib/policy";

const validEnvironment = () => {
  const database = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/unknown").pathname.slice(1);
  return process.env.NODE_ENV !== "production" && process.env.ALLOW_DEMO_SEED === "true" && database.endsWith("_demo");
};
const day = 86_400_000;
const time = (days: number, minutes = 0) => new Date(Date.now() + days * day + minutes * 60_000).toISOString();
const slug = process.env.DEMO_ORG_SLUG ?? "schoolbridge-demo";
const email = "admin@schoolbridge.example";

async function seed() {
  if (!validEnvironment()) throw new Error("Demo seeding requires a database ending in _demo and ALLOW_DEMO_SEED=true outside production.");
  const password = process.env.DEMO_ADMIN_PASSWORD;
  if (!password || password.length < 14) throw new Error("Set a local DEMO_ADMIN_PASSWORD of at least 14 characters.");
  if (await db.organisation.findUnique({ where: { slug } })) throw new Error("The demo organisation already exists. Use a new demo database or DEMO_ORG_SLUG.");
  const actualEmail = slug === "schoolbridge-demo" ? email : "admin+" + slug + "@schoolbridge.example";
  const { organisation: org, secret } = await createOrganisation({ slug, name: "Programme Operations", email: actualEmail, admin: "Demo Administrator", password }, true);
  if (process.env.DEMO_AUTHENTICATOR_FILE) await writeFile(process.env.DEMO_AUTHENTICATOR_FILE, secret, { mode: 0o600, flag: "wx" });
  else console.log("Demo authenticator setup key:", secret);
  const userId = org.userId;
  const actor: Actor = {
    orgId: org.id, orgName: org.name, slug, timezone: org.timezone, currency: org.currency, demo: true, userId,
    name: "Demo Administrator", email: actualEmail, city: null, departmentId: null, programmeId: null,
    portalKind: null, subjectId: null, roleNames: ["Organisation Admin"], grants: roleDefaults.find(role => role.key === "org-admin")!.grants,
  };
  const add = async (kind: string, title: string, input: Record<string, unknown> = {}, status?: string) => {
    const row = await createRecord(actor, kind, { title, ...input });
    if (status && row.status !== status) await db.record.update({ where: { id: row.id }, data: { status } });
    return row;
  };
  const department = await add("departments", "School Partnerships", { city: "Pune" });
  const operations = await add("departments", "Programme Operations", { city: "Bengaluru" });
  const programme = await add("programmes", "School Innovation Programme", { startAt: time(-35), dueAt: time(320), details: { theme: "Innovation and entrepreneurship" } }, "active");
  await add("employees", "Nisha Rao", { details: { employeeId: "DEMO-001", email: "nisha@schoolbridge.example", designation: "School Relationship Manager", employmentType: "Employee" },
    city: "Pune", startAt: time(-90), links: { department: [department.id] } }, "active");
  await add("employees", "Arjun Mehta", { details: { employeeId: "DEMO-002", email: "arjun@schoolbridge.example", designation: "Event Coordinator", employmentType: "Employee" },
    city: "Bengaluru", startAt: time(-60), links: { department: [operations.id] } }, "active");
  const fixtureRole = await db.role.findFirstOrThrow({ where: { organisationId: org.id, systemKey: "employee" } });
  const staff = await db.user.create({ data: { name: "Demo Team Member", email: "operator+" + slug + "@schoolbridge.example", passwordHash: await passwordHash(password) } });
  await db.membership.create({ data: { organisationId: org.id, userId: staff.id, departmentId: department.id, programmeId: programme.id, city: "Pune" } });
  await db.membershipRole.create({ data: { organisationId: org.id, userId: staff.id, roleId: fixtureRole.id } });
  const names = ["Riverstone", "Lakeview", "Northfield", "Cedar Grove", "Maple Ridge", "Horizon", "Silver Oak", "Oakfield", "Green Valley", "Parkside", "Springdale", "Hillcrest", "Bluebell", "Sunridge", "Orchard", "Valley Forge", "Starlight", "Pinebrook", "Westgate", "Meadowbrook", "Broadlands", "Evergreen", "Eastlake", "Stonebridge", "Woodland", "Clearwater", "Fairview", "Sandalwood", "Ridgeline", "Brookstone", "Lakeshore", "Summit"];
  const cities = ["Pune", "Bengaluru", "Mumbai", "Hyderabad", "Nashik"];
  const stages = ["identified", "contact-established", "interested", "meeting-scheduled", "proposal-shared", "annual-partnership-active"];
  const quotas = [12, 8, 5, 4, 2, 1];
  const stageKeys = stages.flatMap((stage, index) => Array.from({ length: quotas[index] }, () => stage));
  const schools = [];
  for (const [index, name] of names.entries()) {
    schools.push(await add("schools", name + (index % 2 ? " Academy" : " Secondary School"), {
      city: cities[index % cities.length], links: { programme: [programme.id] },
      details: { board: index % 2 ? "ICSE" : "CBSE", priority: index % 3 ? "Normal" : "High", students: 400 + index * 16 },
      dueAt: time(2 + index),
    }, stageKeys[index]));
  }
  const principal = await add("contacts", "Asha Kulkarni", { city: "Pune", details: { designation: "Principal", email: "principal@riverstone.example", category: "School management" }, links: { schools: [schools[0].id] } });
  const founder = await add("contacts", "Dev Shah", { details: { designation: "Founder", organisation: "Seedline Studio", email: "dev@seedline.example", category: "Founder" } });
  const speaker = await add("speakers", "Dev Shah", { details: { expertise: "Entrepreneurship", topics: "Prototype and pitch", organisation: "Seedline Studio" }, links: { contact: [founder.id] } }, "onboarded");
  const sponsor = await add("sponsors", "Fieldstone Foundation", { amount: "175000.00", details: { industry: "Education", funding: "Restricted CSR funding" } }, "proposal-shared");
  await add("government", "Regional Education Office", { city: "Pune", details: { department: "School Education", jurisdiction: "Regional operations" } }, "engaged");
  await add("ecosystem", "Northfield Innovation Centre", { city: "Pune", details: { category: "Incubation centre" } }, "active");
  const events = [
    ["School Leaders Roundtable", "Pune", 4, "school-confirmed", "School leadership roundtable"],
    ["STEM Programme Roadshow", "Bengaluru", 9, "planning", "School seminar"],
    ["Student Innovation Showcase", "Mumbai", 13, "ready-for-execution", "Startup exhibition"],
    ["Teacher Innovation Workshop", "Hyderabad", 21, "school-confirmed", "Faculty development programme"],
    ["AI Skills Workshop", "Pune", 26, "planning", "AI workshop"],
    ["Founder Interaction", "Nashik", -7, "completed", "Founder interaction"],
  ] as const;
  const eventRows = [];
  for (const [index, [title, city, start, status, type]] of events.entries()) {
    eventRows.push(await add("events", title, { city, startAt: time(start), dueAt: time(start, 120),
      links: { schools: [schools[index].id], programme: [programme.id] },
      details: { type, venue: city + " · School auditorium", capacity: 120, requireApproval: true, registrationOpen: index === 0, actualStudents: index === 5 ? 85 : 0 },
    }, status));
  }
  await add("invitations", "Founder session – Dev Shah", { startAt: time(4), dueAt: time(4, 60), links: { event: [eventRows[0].id], speaker: [speaker.id] } }, "confirmed");
  await add("partnerships", "Riverstone annual engagement", { startAt: time(-30), dueAt: time(335), amount: "72000.00", links: { school: [schools[0].id] } }, "active");
  await add("partnerships", "Lakeview innovation partnership", { startAt: time(-20), dueAt: time(345), amount: "48000.00", links: { school: [schools[1].id] } }, "active");
  await add("opportunities", "Riverstone innovation laboratory", { dueAt: time(25), amount: "220000.00", details: { probability: 45 }, links: { school: [schools[0].id], contact: [principal.id] } }, "requirement-assessment");
  await add("tasks", "Send briefing pack to participating schools", { dueAt: time(2), ownerId: staff.id, links: { event: [eventRows[0].id] }, details: { priority: "High" } }, "in-progress");
  await add("meetings", "Planning call with Riverstone", { startAt: time(6), dueAt: time(6, 45), links: { school: [schools[0].id], participants: [principal.id] } });
  await add("finance", "Venue and equipment budget", { amount: "26000.00", links: { event: [eventRows[0].id], sponsor: [sponsor.id] }, details: { category: "Budget", account: "Operating" } }, "submitted");
  await add("communications", "Programme introduction call", { startAt: time(-1), dueAt: time(3), links: { school: [schools[0].id], contact: [principal.id] }, details: { channel: "Phone call", body: "Discussed term dates and a school leadership session." } });
  const tasks = await db.record.findMany({ where: { organisationId: org.id, kind: "tasks", title: { contains: "School confirmation" } }, take: 3 });
  for (const task of tasks) await db.activity.create({ data: { organisationId: org.id, recordId: task.id, actorId: userId, action: "planning-reviewed" } });
  console.log("Fictional organisation seeded:", slug, actualEmail);
}

try { await seed(); }
catch (error) { console.error(error instanceof Error ? error.message : "Demo seed failed."); process.exitCode = 1; }
finally { await db.$disconnect(); }
