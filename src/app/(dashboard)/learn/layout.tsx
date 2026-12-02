import type { Metadata } from "next";
import PageShell from "@/components/dashboard/page-shell";
import { Arrive } from "@/components/ui/kit";

export const metadata: Metadata = {
  title: "Learn · Day One",
};

export default function LearnLayout({ children }: LayoutProps<"/learn">) {
  return (
    <PageShell title="Learn" description="Upload a book or notes. Your tutor teaches it a little every day." frame>
      <Arrive>{children}</Arrive>
    </PageShell>
  );
}
