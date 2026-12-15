import Link from "next/link";
import { ChevronLeft, ChevronRight, Download, Plus } from "lucide-react";
import { calendar, dateLabel } from "@/server/overview";
import { can, pageActor } from "@/server/auth";

export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const actor = await pageActor();
  const input = (await searchParams).month;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: actor.timezone, year: "numeric", month: "2-digit" }).format(new Date());
  const month = input && /^\d{4}-(0[1-9]|1[0-2])$/.test(input) ? input : today;
  const rows = await calendar(actor, month);
  const first = new Date(month + "-01T00:00:00Z");
  const offset = (first.getUTCDay() + 6) % 7;
  const step = (delta: number) => new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + delta, 1)).toISOString().slice(0, 7);
  const nDays = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const dateString = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: actor.timezone, dateStyle: "short" }).format(date);
  const inDay = (day: number) => month + "-" + String(day).padStart(2, "0");
  const total = Math.ceil((offset + nDays) / 7) * 7;
  return <><div className="page-heading"><div><h1>Calendar</h1><p>{new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(first)}</p></div>
    <div className="heading-actions">
      <Link className="button" aria-label="Previous month" href={"/calendar?month=" + step(-1)}><ChevronLeft size={17}/></Link>
      <Link className="button" href="/calendar">Today</Link>
      <Link className="button" aria-label="Next month" href={"/calendar?month=" + step(1)}><ChevronRight size={17}/></Link>
      <a className="button" href={"/api/calendar/ics?month=" + month}><Download size={16}/> ICS</a>
      {can(actor, "meetings", "create") && <Link className="button primary" href="/records/meetings/new"><Plus size={16}/> New meeting</Link>}
    </div></div>
    <section className="panel section-panel" aria-label="Monthly calendar"><div className="calendar-grid">
      {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(day => <strong key={day}>{day}</strong>)}
      {Array.from({ length: total }, (_, index) => {
        const day = index - offset + 1;
        const active = day > 0 && day <= nDays;
        return <div className="calendar-cell" key={index}>{active && <><strong>{day}</strong>
          {rows.filter(row => [row.startAt, row.dueAt].some(date => date && dateString(date) === inDay(day))).map(row =>
            <Link key={row.id} href={"/records/" + row.kind + "/" + row.id} title={row.title}>{row.title}</Link>)}</>}</div>;
      })}
    </div></section>
    <section className="panel section-panel activity-panel"><h2>Scheduled records</h2>{rows.length ? <ul className="timeline">{rows.map(row => <li key={row.id}>
      <Link href={"/records/" + row.kind + "/" + row.id}>{row.title}</Link> <small>{dateLabel(row.startAt ?? row.dueAt, actor.timezone)}</small>
    </li>)}</ul> : <p className="muted">No scheduled records this month.</p>}</section>
  </>;
}
