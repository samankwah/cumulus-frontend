import Link from "next/link";
import { redirect } from "next/navigation";

import { AccountCard } from "@/components/account/account-card";
import { AccountSettings } from "@/components/account/account-forms";
import { accountsReady } from "@/lib/member/api";
import { currentMember } from "@/lib/member/members";

export const metadata = { title: "Account settings · Cumulus" };

export default async function AccountSettingsPage() {
  const member = accountsReady() ? await currentMember() : null;
  if (accountsReady() && !member) {
    redirect("/account/login?next=/account/settings");
  }
  return (
    <AccountCard title="Account settings" foot={<Link href="/?ask=1">Back to the Weather Skill</Link>}>
      {member ? <AccountSettings name={member.name} email={member.email} /> : null}
    </AccountCard>
  );
}
