import { notFound } from "next/navigation";
import { ActionForm } from "@/components/operations";
import { uuid } from "@/lib/validation";

export const metadata = { title: "Withdraw registration consent", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function Page({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!uuid.safeParse(key).success) notFound();
  return <main className="public-page"><section className="panel login-panel stack"><h1>Withdraw registration consent</h1>
    <p>This removes the group label from the registration and revokes any certificate issued for it.</p>
    <ActionForm endpoint={"/api/public/withdraw/" + key} submit="Withdraw registration" done="Registration withdrawn."/>
  </section></main>;
}
