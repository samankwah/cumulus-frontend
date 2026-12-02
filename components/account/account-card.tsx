import Link from "next/link";
import type { ReactNode } from "react";

import { Icon } from "@/components/admin/icons";
import { hasSessionSecret } from "@/lib/auth/session";
import { hasDatabase } from "@/lib/db/client";
import { hasEmail } from "@/lib/member/email";

/** The centred card every account page sits in, with the Cumulus mark linking back to the map. */
export function AccountCard({ title, intro, foot, children }: { title: string; intro?: ReactNode; foot?: ReactNode; children: ReactNode }) {
  const ready = hasDatabase() && hasSessionSecret();
  return (
    <div className="adm-auth">
      <div className="adm-card adm-auth-card">
        <Link href="/" className="adm-logo">
          <span className="adm-logo-mark">
            <Icon name="cloud" size={18} />
          </span>
          <span className="adm-logo-text">
            <strong>Cumulus</strong>
            <span>Weather Skill account</span>
          </span>
        </Link>
        <h1>{title}</h1>
        {intro ? (
          <p className="adm-muted" style={{ margin: "6px 0 22px" }}>
            {intro}
          </p>
        ) : (
          <div style={{ height: 18 }} />
        )}
        {ready ? children : <p className="adm-muted">Accounts are not available right now. You can still use the Weather Skill without one.</p>}
        {foot ? <p className="adm-auth-foot">{foot}</p> : null}
      </div>
    </div>
  );
}

export function emailReady() {
  return hasEmail();
}

/** Only same-site paths, so the sign-in page cannot bounce people to another site. */
export function safeNext(next: string | undefined, fallback: string) {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : fallback;
}
