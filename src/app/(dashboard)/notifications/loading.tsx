import { PageSkeleton } from "@/components/ui/kit";
import PageShell from "@/components/dashboard/page-shell";

export default function Loading() {
  return (
    <PageShell title="Notifications" description="Replies from companies, found in your linked mailbox.">
      <PageSkeleton rows={4} />
    </PageShell>
  );
}
