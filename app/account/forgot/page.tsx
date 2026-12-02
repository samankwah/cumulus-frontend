import Link from "next/link";

import { AccountCard, emailReady } from "@/components/account/account-card";
import { ForgotForm } from "@/components/account/account-forms";

export const metadata = { title: "Reset your password · Cumulus" };

export default function ForgotPage() {
  return (
    <AccountCard
      title="Reset your password"
      intro="We will email you a link to choose a new one."
      foot={<Link href="/account/login">Back to sign in</Link>}
    >
      {emailReady() ? <ForgotForm /> : <p className="adm-muted">Password reset is not available yet.</p>}
    </AccountCard>
  );
}
