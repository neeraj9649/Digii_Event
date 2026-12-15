import { Notifications } from "@/components/operations";
import { pageActor } from "@/server/auth";
import { notificationList } from "@/server/jobs";
export default async function Page() {
  const actor = await pageActor();
  const rows = await notificationList(actor);
  return <><div className="page-heading"><h1>Notifications</h1></div><Notifications initial={rows.map(row => ({
    ...row, createdAt: row.createdAt.toISOString(), readAt: row.readAt?.toISOString() ?? null,
  }))}/></>;
}
