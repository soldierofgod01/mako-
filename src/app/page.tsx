import { auth, currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { InviteOnly } from "@/components/auth/invite-only";
import { hasAccess } from "@/lib/access";
import { isApproved } from "@/lib/approval";
import { queueHelloEmail } from "@/lib/billing/emails";

export default async function Home() {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");
  // Same short-lived answer the data routes use, so most visits skip the round trip to Clerk.
  if (!(await isApproved(userId))) {
    // Ask Clerk directly before turning anyone away: access may have been given a moment ago.
    const user = await currentUser();
    if (!user) redirect("/sign-in");
    if (!hasAccess(user)) return <InviteOnly email={user.primaryEmailAddress?.emailAddress} />;
  }
  queueHelloEmail(userId);
  return <AppShell signedInAs={userId} />;
}
