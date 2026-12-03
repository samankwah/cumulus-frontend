import { AccountCard } from "@/components/account/account-card";
import { VerifyEmail } from "@/components/account/account-forms";

export const metadata = { title: "Confirm your email · Cumulus" };

export default function VerifyPage({ searchParams }: { searchParams: { token?: string } }) {
  return (
    <AccountCard title="Confirm your email" intro="One click and your account is ready.">
      <VerifyEmail token={searchParams.token ?? ""} />
    </AccountCard>
  );
}
