"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { dismissJobReplies, dismissJobReply } from "@/app/(dashboard)/jobs/actions";
import { APP_TIMEZONE, LOCALE } from "@/lib/finance";
import { STAGE_LABEL, type JobStage } from "@/lib/job-mail";
import type { JobReply } from "@/lib/jobs-queries";

const dateFormat = new Intl.DateTimeFormat(LOCALE, {
  timeZone: APP_TIMEZONE,
  day: "numeric",
  month: "short",
});

const stageTone: Record<JobStage, string> = {
  applied: "bg-paper/[0.06] text-paper/70",
  reply: "bg-ember/15 text-ember",
  task: "bg-ember/15 text-ember",
  interview: "bg-moss/15 text-moss",
  offer: "bg-moss/15 text-moss",
  rejected: "bg-paper/[0.06] text-paper/70",
  lead: "bg-ember/15 text-ember",
};

// Companies that wrote back about a job application, found in the linked
// mailbox, on the home page. Each stays until it is read (Done), and the
// whole card can be closed: that marks every reply in it read, so it stays
// closed until a new reply arrives. Everything is still on Notifications.
export default function JobReplies({ replies }: { replies: JobReply[] }) {
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (replies.length === 0 || closed) return null;

  const close = () => {
    setError(null);
    setClosed(true);
    startTransition(async () => {
      const result = await dismissJobReplies(replies.map((r) => r.id));
      if (!result.ok) {
        setClosed(false);
        setError(result.error);
      }
    });
  };

  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-2xl font-bold tracking-tight">
          Job replies
          <span className="ml-2 text-sm font-normal text-paper/60">{replies.length} to read</span>
        </h2>
        <div className="flex shrink-0 items-center gap-4">
          <Link href="/notifications" className="text-sm font-medium text-ember">
            All notifications →
          </Link>
          <button
            type="button"
            onClick={close}
            disabled={pending}
            aria-label="Close job replies"
            title="Close. They stay on Notifications."
            className="flex h-8 w-8 items-center justify-center rounded-full text-lg leading-none text-paper/65 hover:bg-paper/[0.06] hover:text-paper"
          >
            ×
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-xs text-[#b3372e] dark:text-red-300">
          {error}
        </p>
      )}
      <ul className="card flex flex-col divide-y divide-paper/[0.06] px-4">
        {replies.map((reply) => (
          <ReplyRow key={reply.id} reply={reply} />
        ))}
      </ul>
    </section>
  );
}

// One reply. A read one is quieter and has no Done button.
export function ReplyRow({ reply }: { reply: JobReply }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const who = reply.company ?? reply.from_name ?? "A company";
  const unread = reply.status === "new";

  return (
    <li className={`flex flex-col gap-1.5 py-3 ${pending ? "opacity-50" : unread ? "" : "opacity-70"}`}>
      <div className="flex flex-wrap items-center gap-2">
        {unread && <span aria-label="Unread" className="h-2 w-2 shrink-0 rounded-full bg-ember" />}
        <p className="min-w-0 truncate font-semibold">{who}</p>
        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${stageTone[reply.stage]}`}
        >
          {STAGE_LABEL[reply.stage]}
        </span>
        <span className="ml-auto shrink-0 text-xs text-paper/60">
          {dateFormat.format(new Date(reply.received_at))}
        </span>
      </div>
      <p className="truncate text-sm text-paper/80">
        {reply.role ? `${reply.role} · ` : ""}
        {reply.subject}
      </p>
      {reply.snippet && <p className="line-clamp-2 text-xs text-paper/65">{reply.snippet}</p>}
      <div className="flex items-center gap-4 text-sm font-semibold">
        {reply.link && (
          <a href={reply.link} target="_blank" rel="noreferrer" className="text-ember hover:underline">
            Open email →
          </a>
        )}
        {unread && (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await dismissJobReply(reply.id);
                if (!result.ok) setError(result.error);
              })
            }
            className="text-paper/65 hover:text-paper"
          >
            Done
          </button>
        )}
        {error && (
          <span role="alert" className="text-xs font-normal text-[#b3372e] dark:text-red-300">
            {error}
          </span>
        )}
      </div>
    </li>
  );
}
