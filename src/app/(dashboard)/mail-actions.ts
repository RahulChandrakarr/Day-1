"use server";

import { revalidatePath } from "next/cache";
import { requireProfile } from "@/lib/auth";
import { syncEmailInbox } from "@/lib/email-inbox";

// Checks the linked mailbox for new bank alerts and job replies when the home
// page or Money opens (MailCheck), at most every couple of minutes. It used to
// run only after the page had been sent, so a payment that had just been made
// appeared one visit late; now the page refreshes itself once something new
// has been recorded. Says whether anything was.
export async function checkMailOnOpen(): Promise<{ changed: boolean }> {
  const { profile } = await requireProfile();
  const result = await syncEmailInbox(profile.id, { onlyIfStale: true }).catch(() => null);
  const changed = Boolean(result?.ok && result.added + result.replies > 0);
  if (changed) {
    revalidatePath("/");
    revalidatePath("/financial/daily");
    revalidatePath("/notifications");
  }
  return { changed };
}
