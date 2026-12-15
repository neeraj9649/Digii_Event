import { GraduationCap } from "lucide-react";
import { redirect } from "next/navigation";
import { currentActor } from "@/server/auth";
import { LoginForm } from "./form";

export const metadata = { title: "Sign in" };

export default async function Login() {
  const actor = await currentActor();
  if (actor) redirect(actor.portalKind ? "/portal" : "/");
  return <main className="public-page"><section className="panel login-panel"><div className="login-brand"><GraduationCap size={30}/> SchoolBridge</div>
    <h1>Sign in</h1><p>Access your organisation workspace.</p><LoginForm/></section></main>;
}
