import type { Metadata } from "next";

// Same look as the admin sign-in page, but these pages are for public members.
import "../admin/admin.css";

export const metadata: Metadata = {
  title: "Your Cumulus account",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return <div className="adm">{children}</div>;
}
