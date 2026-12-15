import {
  Bell, BriefcaseBusiness, CalendarDays, Clock3, ContactRound, FileText, GraduationCap, Handshake,
  House, Landmark, Layers3, Megaphone, Mic, Network, ScrollText, Send, Settings, ShieldCheck,
  School, SquareCheckBig, Users, Wallet, Workflow, ChartNoAxesColumnIncreasing, CircleUserRound,
  type LucideIcon,
} from "lucide-react";

const icons: Record<string, LucideIcon> = {
  bell: Bell, briefcase: BriefcaseBusiness, calendar: CalendarDays, clock: Clock3, contact: ContactRound,
  file: FileText, graduate: GraduationCap, handshake: Handshake, home: House, landmark: Landmark,
  layers: Layers3, marketing: Megaphone, mic: Mic, network: Network, report: ChartNoAxesColumnIncreasing,
  school: School, send: Send, settings: Settings, shield: ShieldCheck, task: SquareCheckBig, users: Users,
  wallet: Wallet, workflow: Workflow, audit: ScrollText, user: CircleUserRound,
};
export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const Symbol = icons[name] ?? FileText;
  return <Symbol size={size} strokeWidth={1.75} aria-hidden="true" />;
}
