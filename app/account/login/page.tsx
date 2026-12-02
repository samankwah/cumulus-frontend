import Link from "next/link";

import { AccountCard, safeNext } from "@/components/account/account-card";
import { AFTER_SIGN_IN, SignInForm } from "@/components/account/account-forms";

export const metadata = { title: "Sign in · Cumulus" };

export default function SignInPage({ searchParams }: { searchParams: { next?: string } }) {
  return (
    <AccountCard
      title="Sign in"
      intro="See your Weather Skill chats on any device."
      foot={
        <>
          New here? <Link href="/account/signup">Create an account</Link>
        </>
      }
    >
      <SignInForm next={safeNext(searchParams.next, AFTER_SIGN_IN)} />
    </AccountCard>
  );
}
