import Link from "next/link";
import { notFound } from "next/navigation";
import { DraftAssistant } from "@/components/operations";
import { integrations } from "@/server/delivery";
import { can, pageActor } from "@/server/auth";
import { overview, rangeValues, type Range } from "@/server/overview";
export default async function Page({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const actor = await pageActor();
  if (!can(actor, "reports", "view")) notFound();
  const raw = (await searchParams).range as Range;
  const range = rangeValues.includes(raw) ? raw : "all";
  const data = await overview(actor, range);
  return <><div className="page-heading"><h1>Reports & Analytics</h1><div className="button-row">{rangeValues.map(value =>
    <Link className={range === value ? "button primary" : "button"} key={value} href={"/reports?range=" + value}>{value === "all" ? "All time" : value + " days"}</Link>)}</div></div>
    <div className="stack"><div className="section-columns">
      <section className="panel section-panel"><h2>Operational totals</h2><div className="table-scroll"><table><tbody>{data.counts.map(metric =>
        <tr key={metric.label}><th scope="row"><Link href={metric.href}>{metric.label}</Link></th><td>{metric.value}</td></tr>)}
        {can(actor, "events", "view") && <tr><th scope="row"><Link href="/records/events">Students reached</Link></th><td>{data.students}</td></tr>}
        {data.pending !== null && <tr><th scope="row"><Link href="/approvals">Pending approvals</Link></th><td>{data.pending}</td></tr>}</tbody></table></div></section>
      {can(actor, "schools", "view") && <section className="panel section-panel"><h2>City-wise school coverage</h2>
        {data.cities.length ? <div className="table-scroll"><table><tbody>{data.cities.map(group =>
          <tr key={group.city}><th scope="row"><Link href={"/records/schools?city=" + encodeURIComponent(group.city ?? "")}>{group.city}</Link></th><td>{group._count.city}</td></tr>)}</tbody></table></div>
          : <p className="muted">No city data in this date range.</p>}</section>}
      {can(actor, "finance", "view") && <section className="panel section-panel"><h2>Posted financial totals</h2><div className="table-scroll"><table>
        <thead><tr><th>Fund</th><th>Classification</th><th>Amount</th></tr></thead><tbody>{data.finance.map(row => <tr key={row.account + row.direction + row.currency}>
          <td>{row.account}</td><td>{row.direction.replaceAll("_", " ")}</td><td>{row.currency} {row.amount}</td></tr>)}</tbody></table></div>
          {!data.finance.length && <p className="muted">No posted entries in this date range.</p>}</section>}
      {data.sponsorValue !== null && <section className="panel section-panel"><h2>Sponsorship pipeline</h2>
        <p><Link href="/records/sponsors">{actor.currency} {data.sponsorValue}</Link></p></section>}
    </div><DraftAssistant configured={integrations().ai}/></div></>;
}
