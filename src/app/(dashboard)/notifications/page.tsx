import type { Metadata } from "next";
import PageShell from "@/components/dashboard/page-shell";
import { ReplyRow } from "@/components/jobs/job-replies";
import { Empty, Section, Stack } from "@/components/ui/kit";
import { requireProfile } from "@/lib/auth";
import { getAllJobReplies } from "@/lib/jobs-queries";

export const metadata: Metadata = {
  title: "Notifications · Day One",
};

// Everything the linked mailbox brought in that is worth reading, in one list:
// replies from companies about job applications, read or not. The home page
// only shows the unread ones, and its card can be closed; nothing is lost
// from here. Openings people mail about ("Worth applying") are not kept.
export default async function NotificationsPage() {
  await requireProfile();
  const replies = await getAllJobReplies().catch(() => null);
  const unread = replies?.filter((r) => r.status === "new").length ?? 0;

  return (
    <PageShell title="Notifications" description="Replies from companies, found in your linked mailbox.">
      <Stack>
        {replies === null ? (
          <Empty>Couldn&apos;t load notifications just now. Try again in a moment.</Empty>
        ) : replies.length === 0 ? (
          <Empty href="/settings/integrations">No job replies yet. Link your mailbox in Settings to see them here.</Empty>
        ) : (
          <Section title="Job replies" aside={unread ? `${unread} unread` : "All read"}>
            <ul className="card flex flex-col divide-y divide-paper/[0.06] px-4">
              {replies.map((reply) => (
                <ReplyRow key={reply.id} reply={reply} />
              ))}
            </ul>
          </Section>
        )}
      </Stack>
    </PageShell>
  );
}
