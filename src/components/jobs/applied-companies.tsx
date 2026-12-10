import { APP_TIMEZONE, LOCALE } from "@/lib/finance";
import { STAGE_LABEL } from "@/lib/job-mail";
import type { AppliedCompany } from "@/lib/jobs-queries";

const dateFormat = new Intl.DateTimeFormat(LOCALE, {
  timeZone: APP_TIMEZONE,
  day: "numeric",
  month: "short",
});

// Where the person has applied, built from the application receipts in their
// linked mailbox. A company that wrote back is marked and listed first.
export default function AppliedCompanies({ companies }: { companies: AppliedCompany[] }) {
  if (companies.length === 0) return null;
  const replied = companies.filter((c) => c.reply);
  const ordered = [...replied, ...companies.filter((c) => !c.reply)];

  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-2xl font-bold tracking-tight">
          Where you applied
          <span className="ml-2 text-sm font-normal text-paper/60">
            {companies.length} {companies.length === 1 ? "company" : "companies"}
            {replied.length > 0 && ` · ${replied.length} replied`}
          </span>
        </h2>
        <p className="text-xs text-paper/60">From receipts in your mailbox, last two months on</p>
      </div>
      <ul className="card grid divide-y divide-paper/[0.06] px-4 sm:grid-cols-2 sm:gap-x-6 sm:divide-y-0">
        {ordered.map((c) => (
          <li
            key={c.company}
            className="flex min-w-0 items-center gap-3 py-2.5 sm:border-b sm:border-paper/[0.06]"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{c.company}</p>
              <p className="truncate text-xs text-paper/60">
                {c.roles.length > 0 ? c.roles.slice(0, 2).join(", ") : "Role not named"}
                {c.applications > 1 && ` · ${c.applications} applications`}
              </p>
            </div>
            {c.reply ? (
              c.reply.link ? (
                <a
                  href={c.reply.link}
                  target="_blank"
                  rel="noreferrer"
                  className="shrink-0 rounded-full bg-moss/15 px-2.5 py-0.5 text-xs font-semibold text-moss hover:underline"
                >
                  {STAGE_LABEL[c.reply.stage]} · {dateFormat.format(new Date(c.reply.at))}
                </a>
              ) : (
                <span className="shrink-0 rounded-full bg-moss/15 px-2.5 py-0.5 text-xs font-semibold text-moss">
                  {STAGE_LABEL[c.reply.stage]} · {dateFormat.format(new Date(c.reply.at))}
                </span>
              )
            ) : (
              <span className="shrink-0 text-xs text-paper/60">
                {dateFormat.format(new Date(c.lastApplied))}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
