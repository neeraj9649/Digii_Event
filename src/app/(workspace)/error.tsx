"use client";
import Link from "next/link";
export default function ErrorView({ reset }: { reset: () => void }) {
  return <section className="panel section-panel stack"><h1>Workspace unavailable</h1><p>Try loading this workspace again.</p>
    <div className="button-row"><button className="button primary" onClick={reset}>Try again</button><Link href="/" className="button">Overview</Link></div>
  </section>;
}
