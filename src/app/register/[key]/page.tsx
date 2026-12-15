import { notFound } from "next/navigation";
import { uuid } from "@/lib/validation";
import { registrationEvent } from "@/server/events";
import { HttpError } from "@/server/errors";
import { RegisterForm } from "./form";
export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!uuid.safeParse(key).success) notFound();
  const data = await registrationEvent(key).catch(error => { if (error instanceof HttpError) notFound(); throw error; });
  return <main className="public-page"><section className="panel login-panel stack"><h1>{data.title}</h1>
    {data.accepting ? <RegisterForm eventKey={key}/> : <p className="notice">Registration is closed.</p>}</section></main>;
}
