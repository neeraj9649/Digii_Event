import { uuid } from "@/lib/validation";
import { verifyCertificate } from "@/server/events";
import { HttpError } from "@/server/errors";
export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const result = uuid.safeParse(key).success ? await verifyCertificate(key).catch(error => {
    if (error instanceof HttpError && error.status === 404) return null;
    throw error;
  }) : null;
  return <main className="public-page"><section className="panel login-panel stack"><h1>Certificate verification</h1>
    {result ? <><p className="form-success">Valid certificate</p><p>Issued {result.issuedDate}</p></> : <p className="form-error">Certificate is invalid or has been revoked.</p>}
  </section></main>;
}
