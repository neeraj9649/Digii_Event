export const actions = ["view", "create", "edit", "delete", "assign", "approve", "reject", "export", "import", "manage"] as const;
export type Action = typeof actions[number];
export const scopes = ["ORGANISATION", "ASSIGNED", "DEPARTMENT", "CITY", "PROGRAMME"] as const;
export type AccessScope = typeof scopes[number];
export type Grant = { module: string; action: string; scope: AccessScope };

export const administrativeModules = ["administration", "audit", "automation", "approvals", "reports", "settings"] as const;

const grant = (modules: string[], permissions: readonly Action[] = actions, scope: AccessScope = "ORGANISATION"): Grant[] =>
  modules.flatMap(module => permissions.map(action => ({ module, action, scope })));
const operationActions = ["view", "create", "edit", "assign", "export", "import"] as const;
const assignedActions = ["view", "create", "edit"] as const;
const basic = [...grant(["tasks", "attendance", "leave", "daily-reports", "meetings"], assignedActions, "ASSIGNED"), ...grant(["leave-types", "holidays"], ["view"])];
const crm = ["schools", "contacts", "schools", "meetings", "communications", "support", "partnerships", "documents"];
const event = ["events", "event-templates", "agenda", "event-checklists", "event-feedback", "event-issues", "event-reports", "speakers", "availability", "invitations", "tasks", "teams", "marketing", "documents"];
const hr = ["employees", "teams", "departments", "attendance", "leave", "leave-types", "holidays", "daily-reports", "performance", "kpis"];
const growth = ["sponsors", "packages", "deliverables", "government", "government-letters", "ecosystem", "partnerships", "membership-plans", "services", "opportunities", "proposals", "contacts"];

export const roleDefaults: { key: string; name: string; mfa?: boolean; grants: Grant[] }[] = [
  { key: "super-admin", name: "Super Admin", mfa: true, grants: grant(["*"]) },
  { key: "org-admin", name: "Organisation Admin", mfa: true, grants: grant(["*"]) },
  { key: "director", name: "Programme Director", mfa: true, grants: grant([...new Set([...crm, ...event, ...growth, ...hr, "approvals", "reports", "programmes", "finance", "projects", "campaigns"])], [...operationActions, "approve", "reject"]) },
  { key: "programme-manager", name: "Programme Manager", grants: grant([...new Set([...crm, ...event, "programmes", "projects", "reports", "approvals"])], operationActions) },
  { key: "school-manager", name: "School Relationship Manager", grants: grant([...new Set(crm)], operationActions) },
  { key: "business-manager", name: "Business Development Manager", grants: grant(growth, operationActions) },
  { key: "event-manager", name: "Event Manager", grants: grant(event, operationActions) },
  { key: "operations", name: "Operations Executive", grants: [...basic, ...grant(event, assignedActions, "ASSIGNED")] },
  { key: "hr", name: "HR Manager", mfa: true, grants: [...grant(hr, [...operationActions, "approve", "reject"]), ...grant(["approvals"], ["view"])] },
  { key: "finance-manager", name: "Finance Manager", mfa: true, grants: [...grant(["finance", "vendors"], [...operationActions, "approve", "reject"]), ...grant(["approvals", "events", "sponsors", "reports"], ["view"])] },
  { key: "marketing-manager", name: "Marketing Manager", grants: grant(["marketing", "campaigns", "documents"], operationActions) },
  { key: "employee", name: "Employee", grants: basic },
  { key: "intern", name: "Intern", grants: grant(["tasks", "attendance", "daily-reports"], assignedActions, "ASSIGNED") },
  { key: "volunteer", name: "Volunteer", grants: grant(["events", "tasks", "agenda", "event-checklists"], ["view"], "ASSIGNED") },
  { key: "school-representative", name: "School Representative", grants: [] },
  { key: "speaker", name: "Speaker", grants: [] },
  { key: "sponsor", name: "Sponsor", grants: [] },
  { key: "auditor", name: "Auditor", grants: grant(["*"], ["view"]) },
];
