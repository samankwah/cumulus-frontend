import { AccountCard } from "@/components/account/account-card";
import { ResetForm } from "@/components/account/account-forms";

export const metadata = { title: "Choose a new password · Cumulus" };

export default function ResetPage({ searchParams }: { searchParams: { token?: string } }) {
  return (
    <AccountCard title="Choose a new password">
      <ResetForm token={searchParams.token ?? ""} />
    </AccountCard>
  );
}
