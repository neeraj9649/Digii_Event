import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: { default: "SchoolBridge", template: "%s | SchoolBridge" }, description: "School engagement and programme operations" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" suppressHydrationWarning><body>{children}</body></html>;
}
