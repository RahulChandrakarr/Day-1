"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { checkMailOnOpen } from "@/app/(dashboard)/mail-actions";

// Shows nothing. Once the page is on screen it asks for a mailbox check, and
// when a new payment or job reply was recorded the page refreshes itself, so
// it shows up on this visit rather than the next one.
export default function MailCheck() {
  const router = useRouter();
  useEffect(() => {
    let live = true;
    checkMailOnOpen()
      .then(({ changed }) => {
        if (live && changed) router.refresh();
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [router]);
  return null;
}
