import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { modules } from "@/lib/modules";
import type { NavGroup, NavItem } from "@/lib/nav";
import { can, pageActor } from "@/server/auth";
import { db } from "@/server/db";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const actor = await pageActor();
  if (actor.portalKind) redirect("/portal");
  const records = (group: string): NavItem[] => modules.filter(module => module.group === group && can(actor, module.kind, "view"))
    .map(module => ({ label: module.label, href: "/records/" + module.kind, icon: module.icon }));
  const operationItems = records("Operations");
  if (can(actor, "events", "view")) operationItems.splice(1, 0, { label: "Event Execution", icon: "layers", href: "/execution" });
  const administration: (NavItem & { permission: string; action: "view" | "manage" })[] = [
    { label: "Reports & Analytics", href: "/reports", icon: "report", permission: "reports", action: "view" },
    { label: "Approvals", href: "/approvals", icon: "shield", permission: "approvals", action: "view" },
    { label: "Automation", href: "/automation", icon: "workflow", permission: "automation", action: "view" },
    { label: "Administration", href: "/administration", icon: "shield", permission: "administration", action: "manage" },
    { label: "Settings", href: "/settings", icon: "settings", permission: "settings", action: "manage" },
    { label: "Audit Logs", href: "/audit", icon: "audit", permission: "audit", action: "view" },
  ];
  const groups: NavGroup[] = [
    { title: "Workspace", items: [{ label: "Overview", href: "/", icon: "home" }, { label: "My Workspace", href: "/mine", icon: "user" }, { label: "Calendar", href: "/calendar", icon: "calendar" }] },
    { title: "Relationships", items: records("Relationships") },
    { title: "Operations", items: operationItems },
    { title: "Growth & Finance", items: records("Growth & Finance") },
    { title: "People", items: records("People") },
    { title: "More modules", items: [{ label: "Module directory", href: "/modules", icon: "layers" }, ...administration.filter(item => can(actor, item.permission, item.action)).map(({ label, href, icon }) => ({ label, href, icon }))] },
  ].filter(group => group.items.length);
  const unread = await db.notification.count({ where: { organisationId: actor.orgId, userId: actor.userId, readAt: null } });
  return <Shell groups={groups} org={actor.orgName} name={actor.name} demo={actor.demo} unread={unread}>{children}</Shell>;
}
