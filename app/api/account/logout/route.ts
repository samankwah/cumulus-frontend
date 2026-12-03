import { signedOut } from "@/lib/member/routes";

export async function POST() {
  return signedOut();
}
