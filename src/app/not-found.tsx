import Link from "next/link";
export default function NotFound() {
  return <main className="public-page"><section className="panel login-panel stack">
    <h1>Page unavailable</h1><p>The record may have been moved or may be outside your workspace permissions.</p>
    <div><Link className="button primary" href="/">Back to workspace</Link></div>
  </section></main>;
}
