import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Church Connect — HKM Ministries",
  description:
    "Church Connect — multi-tenant church management platform. Public site, admin, pastor and platform portals for HKM Ministries, Nairobi.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body className="bg-slate-50 text-slate-900">{children}</body>
    </html>
  );
}
