import Link from "next/link";

import { AccountCard, emailReady } from "@/components/account/account-card";
import { SignUpForm } from "@/components/account/account-forms";

export const metadata = { title: "Create an account · Cumulus" };

export default function SignUpPage() {
  return (
    <AccountCard
      title="Create an account"
      intro="Free. Your Weather Skill chats follow you on every device. You can still ask without an account."
      foot={
        <>
          Already have an account? <Link href="/account/login">Sign in</Link>
        </>
      }
    >
      {emailReady() ? <SignUpForm /> : <p className="adm-muted">Sign-up opens soon. You can still use the Weather Skill without an account.</p>}
    </AccountCard>
  );
}
