import type { Prisma } from "@/generated/prisma/client";
import { type Actor, can, recordScope } from "./auth";
import { db } from "./db";
import { activeStageLabel, moduleFor } from "@/lib/modules";
import { decimalAmount } from "@/lib/validation";
import { accessibleApprovals } from "./admin";
import { allViewScopes } from "./records";

export const rangeValues = ["all", "30", "90", "365"] as const;
export type Range = typeof rangeValues[number];
const activeEvents = { notIn: ["cancelled", "completed", "closed", "postponed"] };
const pendingTasks = { notIn: ["completed", "cancelled"] };

export async function overview(actor: Actor, range: Range) {
  const from = range === "all" ? null : new Date(Date.now() - Number(range) * 86_400_000);
  const now = new Date();
  const filtered = (kind: string, extra: Prisma.RecordWhereInput = {}, byTime = false): Prisma.RecordWhereInput => ({
    AND: [recordScope(actor, kind), extra, from && byTime ? { createdAt: { gte: from } } : {}],
  });
  const specs = [
    ["schools", "Total schools", {}, "/records/schools"],
    ["events", "Upcoming events", { startAt: { gte: now }, status: activeEvents }, "/records/events?slice=upcoming"],
    ["tasks", "Pending tasks", { status: pendingTasks }, "/records/tasks?slice=pending"],
    ["partnerships", "Active partnerships", { status: "active" }, "/records/partnerships?status=active"],
    ["schools", "Schools contacted", { status: { notIn: ["identified", "research-completed"] } }, "/records/schools"],
    ["meetings", "Meetings scheduled", { status: "scheduled" }, "/records/meetings?status=scheduled"],
    ["events", "Live events", { status: "live" }, "/records/events?status=live"],
    ["events", "Completed events", { status: { in: ["completed", "reporting-pending", "financial-settlement-pending", "closed"] } }, "/records/events?status=completed"],
    ["events", "Cancelled events", { status: "cancelled" }, "/records/events?status=cancelled"],
    ["speakers", "Registered speakers", {}, "/records/speakers"],
    ["invitations", "Confirmed invitations", { status: "confirmed" }, "/records/invitations?status=confirmed"],
    ["government", "Government stakeholders", {}, "/records/government"],
    ["opportunities", "Open opportunities", { status: { notIn: ["won", "lost"] } }, "/records/opportunities"],
    ["opportunities", "Converted clients", { status: "won" }, "/records/opportunities?status=won"],
    ["employees", "Active employees", { status: "active" }, "/records/employees?status=active"],
    ["attendance", "Checked in", { status: "checked-in" }, "/records/attendance?status=checked-in"],
    ["tasks", "Overdue tasks", { dueAt: { lt: now }, status: pendingTasks }, "/records/tasks?slice=overdue"],
  ] as const;
  const metrics = specs.filter(([kind]) => can(actor, kind, "view"));
  const [counts, schoolGroups, configuredStages, schedule, activity, financeGroups, sponsorValue, students, pending, cities] = await Promise.all([
    Promise.all(metrics.map(([kind, label, where, href]) => db.record.count({ where: filtered(kind, where as Prisma.RecordWhereInput, true) }).then(value => ({ kind, label, value, href })))),
    db.record.groupBy({ by: ["status"], where: filtered("schools", {}, true), _count: true }),
    db.stage.findMany({ where: { organisationId: actor.orgId, kind: "schools" }, orderBy: { position: "asc" }, select: { key: true, label: true } }),
    db.record.findMany({ where: { OR: [
      filtered("events", { startAt: { gte: now }, status: activeEvents }),
      filtered("meetings", { startAt: { gte: now }, status: "scheduled" }),
    ] }, select: { id: true, kind: true, title: true, city: true, status: true, startAt: true }, orderBy: { startAt: "asc" }, take: 5 }),
    db.activity.findMany({ where: { organisationId: actor.orgId, security: false, record: { OR: allViewScopes(actor) }, ...(from ? { occurredAt: { gte: from } } : {}) },
      include: { record: { select: { id: true, title: true, kind: true } } }, orderBy: { occurredAt: "desc" }, take: 6 }),
    can(actor, "finance", "view") ? db.financeEntry.groupBy({ by: ["account", "direction", "currency"], where: {
      organisationId: actor.orgId, record: recordScope(actor, "finance"), ...(from ? { postedAt: { gte: from } } : {}),
    }, _sum: { minor: true } }) : [],
    can(actor, "sponsors", "view") ? db.record.aggregate({ where: filtered("sponsors", { status: { notIn: ["lost", "closed"] } }, true), _sum: { amountMinor: true } }) : null,
    db.eventData.aggregate({ where: { organisationId: actor.orgId, record: filtered("events", {}, true) }, _sum: { actualStudents: true } }),
    can(actor, "approvals", "view") ? accessibleApprovals(actor) : null,
    db.record.groupBy({ by: ["city"], where: filtered("schools", { city: { not: null } }, true), _count: { city: true }, orderBy: { _count: { city: "desc" } }, take: 8 }),
  ]);
  const schoolCounts = new Map(schoolGroups.map(group => [group.status, group._count]));
  return {
    counts, schedule, activity, cities,
    pipeline: configuredStages.flatMap(stage => {
      const count = schoolCounts.get(stage.key) ?? 0;
      return count ? [{ ...stage, count }] : [];
    }),
    finance: financeGroups.map(group => ({ direction: group.direction, account: group.account, currency: group.currency, amount: decimalAmount(group._sum.minor ?? 0n) })),
    sponsorValue: sponsorValue ? decimalAmount(sponsorValue._sum.amountMinor ?? 0n) : null,
    students: students._sum.actualStudents ?? 0, pending,
  };
}

export function dateLabel(value: Date | string | null, timezone: string, dateOnly = false) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-IN", { timeZone: timezone, month: "short", day: "numeric", year: "numeric",
    ...(dateOnly ? {} : { hour: "numeric", minute: "2-digit" }) }).format(new Date(value));
}

export function statusLabel(kind: string, status: string) {
  const definition = moduleFor(kind);
  return definition ? activeStageLabel(definition, status) : status;
}

export async function calendar(actor: Actor, month: string) {
  const start = new Date(month + "-01T00:00:00Z");
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  const kinds = ["events", "meetings", "leave", "marketing", "holidays", "partnerships", "schools", "finance", "tasks", "deliverables"];
  return db.record.findMany({ where: { AND: [{ OR: kinds.filter(kind => can(actor, kind, "view")).map(kind => recordScope(actor, kind)) },
    { OR: [{ startAt: { gte: start, lt: end } }, { dueAt: { gte: start, lt: end } }] },
    { status: { notIn: ["cancelled", "rejected"] } }],
  }, select: { id: true, kind: true, title: true, status: true, startAt: true, dueAt: true }, orderBy: [{ startAt: "asc" }, { dueAt: "asc" }], take: 400 });
}

export async function calendarFile(actor: Actor, month: string) {
  const rows = await calendar(actor, month);
  const escape = (value: string) => value.replace(/\\/g, "\\\\").replace(/[\r\n]/g, "\\n").replace(/[,;]/g, "\\$&");
  const utc = (value: Date) => value.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const entries = rows.flatMap(row => {
    const start = row.startAt ?? row.dueAt;
    if (!start) return [];
    return ["BEGIN:VEVENT", "UID:" + row.id + "@schoolbridge", "DTSTAMP:" + utc(new Date()), "DTSTART:" + utc(start),
      ...(row.startAt && row.dueAt && row.dueAt > row.startAt ? ["DTEND:" + utc(row.dueAt)] : []),
      "SUMMARY:" + escape(row.title), "END:VEVENT"];
  });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SchoolBridge//Calendar//EN", ...entries, "END:VCALENDAR", ""].join("\r\n");
}
