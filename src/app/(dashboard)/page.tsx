import type { Metadata } from "next";
import { after } from "next/server";
import type { ReactNode } from "react";
import PageShell from "@/components/dashboard/page-shell";
import GymChecklist from "@/components/health/gym-checklist";
import HabitRow from "@/components/health/habit-row";
import {
  addDays,
  categoryBreakdown,
  formatMoney,
  formatMonthShort,
  todayISO,
  totalsOf,
} from "@/lib/finance";
import { blockWeek } from "@/lib/fitness";
import { streak } from "@/lib/health";
import { getOverview } from "@/lib/overview-query";
import TransactionList from "@/components/finance/transaction-list";
import {
  getBankAccounts,
  getCategories,
  getPaymentAsks,
  getRecentTransactions,
} from "@/lib/finance-queries";
import PaymentNotes from "@/components/finance/payment-notes";
import JobReplies from "@/components/jobs/job-replies";
import { getJobReplies } from "@/lib/jobs-queries";
import { syncEmailInbox } from "@/lib/email-inbox";
import { getPlanCoverage, getPlanDay, getPlanReflection, getPlanStreak } from "@/lib/plan-queries";
import { planGaps, planNoteLines, planQuestions } from "@/lib/plans";
import TodayTasks from "@/components/plan/today-tasks";
import Link from "next/link";
import {
  CardGrid,
  CardList,
  DarkCard,
  ReminderChip,
  Section,
  Stack,
} from "@/components/ui/kit";
import TodoList from "@/components/dashboard/todo-list";
import BriefingToggle from "@/components/assistant/briefing-toggle";
import { getJournalEntry } from "@/lib/journal-queries";
import { requireProfile } from "@/lib/auth";
import YearPlanCard from "@/components/plan/map/year-plan-card";
import { getPlanMap } from "@/lib/plan-map-queries";

export const metadata: Metadata = {
  title: "Overview · Day One",
};

export default async function OverviewPage() {
  const today = todayISO();
  // Everything the page needs is asked for at once, so the wait is the slowest
  // single lookup rather than one after another. The profile was already
  // looked up by the layout (cached), so that one costs nothing.
  const [
    overview,
    { profile },
    plan,
    journal,
    banks,
    recent,
    categories,
    planStreak,
    coverage,
    reflection,
    yearMap,
    paymentAsks,
    jobReplies,
    jobLeads,
  ] = await Promise.all([
    getOverview(),
    requireProfile(),
    getPlanDay(today),
    getJournalEntry(today),
    getBankAccounts(today),
    getRecentTransactions(today, 5),
    getCategories(),
    getPlanStreak(today),
    getPlanCoverage(today),
    getPlanReflection(today),
    getPlanMap(Math.max(Number(today.slice(0, 4)), 2027)).catch(() => null),
    getPaymentAsks(),
    getJobReplies(),
    getJobReplies("lead"),
  ]);
  const {
    transactions,
    journalToday,
    block,
    planDay,
    gymCheckins,
    habits,
    habitCheckins,
    moods,
    bodyLogs,
  } = overview;
  const name = profile.full_name || profile.email.split("@")[0];

  // Look in the linked mailbox for new payments and job replies once the page
  // has been sent, at most every few minutes. What it finds shows next visit,
  // and is pushed as a notification.
  after(() => syncEmailInbox(profile.id, { onlyIfStale: true }).catch(() => undefined));

  // To-dos are the journal's priorities for today
  const todos = journal.entry.priorities
    .filter((p) => p.text.trim())
    .map((p, index) => ({ ...p, index }));
  const pendingTodos = todos.filter((t) => !t.done);
  const pendingPlan = plan.items.filter((i) => !i.done);

  // Money, kept short
  const todayTx = transactions.filter((t) => t.occurred_on === today);
  const spentToday = totalsOf(todayTx).expense;
  const topToday = categoryBreakdown(todayTx, "expense").slice(0, 3);
  const todayFlow = totalsOf(todayTx);
  const monthFlow = totalsOf(transactions);
  const bankTotal = banks.reduce((sum, a) => sum + a.balance, 0);

  // Gym: only what's still to tick off today
  const gymDay = planDay ?? { weekday: 0, title: "", rest: false, exercises: [] };
  const hasPlan = planDay !== null;
  const doneIds = gymCheckins[today] ?? [];
  const pendingExercises = gymDay.rest
    ? []
    : gymDay.exercises.filter((e) => !doneIds.includes(e.id));
  const workoutDone =
    !gymDay.rest && gymDay.exercises.length > 0 && pendingExercises.length === 0;

  // Habits still to check in
  const pendingHabits = habits.filter(
    (h) => !habitCheckins.some((c) => c.habit_id === h.id && c.check_date === today),
  );
  const journalWritten = journalToday;
  const moneyLogged = todayTx.length > 0;

  // Small reminders for the things without their own card here
  const reminders: ReactNode[] = [];
  if (!journalWritten)
    reminders.push(
      <ReminderChip key="journal" href="/daily" emoji="📝" title="Journal" />,
    );

  // Finished things collapse into one quiet line
  const finished: string[] = [];
  if (workoutDone)
    finished.push(`Workout done (${gymDay.exercises.length} exercises)`);
  else if (gymDay.rest && hasPlan) finished.push("Rest day");
  if (habits.length > 0 && pendingHabits.length === 0)
    finished.push(
      `All ${habits.length} habit${habits.length === 1 ? "" : "s"} checked in`,
    );
  if (journalWritten) finished.push("Journal written");
  if (moneyLogged) finished.push("Money logged");

  // Something worth knowing, picked from the data
  const insights: string[] = [];

  let gymStreak = 0;
  for (let i = 0; i < 30; i++) {
    const date = addDays(today, -i);
    const did = (gymCheckins[date] ?? []).length > 0;
    if (did) gymStreak++;
    else if (date === today && gymDay.rest) continue; // rest days don't break the run
    else if (i === 0) continue; // today may still be ahead of you
    else break;
  }
  const sessionsIn = (offset: number) =>
    Array.from({ length: 7 }, (_, i) => addDays(today, -offset - i)).filter(
      (date) => (gymCheckins[date] ?? []).length > 0,
    ).length;
  const weekSessions = sessionsIn(0);
  const previousWeekSessions = sessionsIn(7);

  if (gymStreak >= 2)
    insights.push(`🔥 ${gymStreak} days in a row with a workout done.`);
  else if (weekSessions > 0)
    insights.push(
      `🏋️ ${weekSessions} workout${weekSessions === 1 ? "" : "s"} in the last 7 days${
        previousWeekSessions
          ? `, ${weekSessions > previousWeekSessions ? "up from" : weekSessions < previousWeekSessions ? "down from" : "same as"} ${previousWeekSessions} the week before`
          : ""
      }.`,
    );

  for (const habit of habits) {
    const own = habitCheckins.filter((c) => c.habit_id === habit.id);
    const run = streak(own, today);
    const lastWeek = own.filter(
      (c) => c.check_date >= addDays(today, -6) && c.done,
    ).length;
    if (run >= 3) {
      insights.push(`✅ ${habit.name}: ${run} days running.`);
    } else if (habit.count_label) {
      const counts = own
        .filter((c) => c.check_date >= addDays(today, -6) && c.count !== null)
        .map((c) => c.count as number);
      const before = own
        .filter(
          (c) =>
            c.check_date >= addDays(today, -13) &&
            c.check_date <= addDays(today, -7) &&
            c.count !== null,
        )
        .map((c) => c.count as number);
      const avg = (list: number[]) =>
        list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;
      const now = avg(counts);
      const then = avg(before);
      if (now !== null && then !== null && Math.abs(now - then) >= 0.5)
        insights.push(
          `${now < then ? "📉" : "📈"} ${habit.name}: ${now.toFixed(1)} ${habit.count_label} a day this week, was ${then.toFixed(1)}.`,
        );
      else if (now !== null)
        insights.push(
          `${habit.name}: ${now.toFixed(1)} ${habit.count_label} a day this week.`,
        );
    } else if (lastWeek > 0) {
      insights.push(`${habit.name}: kept ${lastWeek} of the last 7 days.`);
    }
  }

  const daysSoFar = Number(today.slice(8));
  const spentThisMonth = totalsOf(transactions).expense;
  if (spentThisMonth > 0)
    insights.push(
      `💸 ${formatMoney(Math.round(spentThisMonth / daysSoFar))} a day on average in ${formatMonthShort(today.slice(0, 7))}${
        spentToday > 0
          ? `, ${formatMoney(spentToday)} today`
          : ", nothing logged today"
      }.`,
    );

  const weights = bodyLogs.filter((l) => l.weight_kg);
  if (weights.length > 1) {
    const change = weights[weights.length - 1].weight_kg - weights[0].weight_kg;
    if (Math.abs(change) >= 0.2)
      insights.push(
        `⚖️ Weight ${change < 0 ? "down" : "up"} ${Math.abs(change).toFixed(1)} kg this month.`,
      );
  }

  const moodValues = moods
    .map((m) => m.mood)
    .filter((m): m is number => m !== null);
  if (moodValues.length >= 3) {
    const avgMood =
      moodValues.reduce((a, b) => a + b, 0) / moodValues.length;
    insights.push(
      `🙂 Mood averaged ${avgMood.toFixed(1)} of 5 over the last ${moodValues.length} journalled days.`,
    );
  }

  if (todos.length > 0 && pendingTodos.length === 0)
    finished.push(`All ${todos.length} to-do${todos.length === 1 ? "" : "s"} done`);
  if (plan.items.length > 0 && pendingPlan.length === 0)
    finished.push(`All ${plan.items.length} plan tasks done`);

  const allClear =
    reminders.length === 0 &&
    pendingExercises.length === 0 &&
    pendingHabits.length === 0 &&
    pendingPlan.length === 0 &&
    pendingTodos.length === 0;

  const dayTotal =
    (gymDay.rest ? 0 : gymDay.exercises.length) +
    habits.length +
    plan.items.length +
    todos.length;
  const dayDone =
    (gymDay.rest ? 0 : doneIds.length) +
    (habits.length - pendingHabits.length) +
    (plan.items.length - pendingPlan.length) +
    (todos.length - pendingTodos.length);
  const dayPercent = dayTotal ? Math.round((dayDone / dayTotal) * 100) : 100;

  const GYM_LIMIT = 4;
  const gymShown = pendingExercises.slice(0, GYM_LIMIT);

  return (
    <PageShell title="Overview">
      {/* The day's summary spans the page; everything else sits in columns
          that fill a wide screen instead of one tall stack */}
      <Stack>
        {/* Phones have no top bar. Profile and Settings sit behind Me, the
            photo at the end of the tab bar */}
        <p className="truncate text-[26px] font-bold tracking-tight md:hidden">
          Hi {name.split(" ")[0]}
        </p>

        {/* Today so far: ring, one insight, what's done; reminders get their
            own row so they don't squeeze the text */}
        <DarkCard>
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
              style={{
                background: `conic-gradient(var(--ember) ${Math.max(dayPercent, 1) * 3.6}deg, color-mix(in srgb, var(--ink) 18%, transparent) 0)`,
              }}
            >
              <span className="flex h-[30px] w-[30px] items-center justify-center rounded-full bg-paper text-[10px] font-bold">
                {dayPercent}%
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-ember">
                {allClear ? "All done today 🎉" : "Today so far"}
              </p>
              <p className="line-clamp-2 text-[13px]">
                {insights[0] ?? "Log something and your day starts filling in."}
              </p>
              {finished.length > 0 && (
                <p className="truncate text-xs text-ink/80 lg:whitespace-normal">
                  ✓ {finished.join(" · ")}
                </p>
              )}
            </div>
          </div>
          {reminders.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{reminders}</div>}
        </DarkCard>

        <BriefingToggle />

        {/* News from the linked mailbox: companies that wrote back, and
            payments the bank reported that still need a word about them */}
        <JobReplies replies={jobReplies} />
        <JobReplies replies={jobLeads.slice(0, 6)} title="Worth applying" countLabel="openings" />
        <PaymentNotes items={paymentAsks} categories={categories} limit={4} />

        <TodayTasks
          date={today}
          goals={plan.goals}
          items={plan.items}
          goalCount={plan.goalCount}
          streak={planStreak}
          noteLines={planNoteLines(plan.goals, plan.items)}
          gaps={planGaps({
            goals: plan.goals,
            todayCount: plan.items.length,
            hasWeekItem: coverage.hasWeekItem,
            hasTomorrow: coverage.hasTomorrow,
          })}
          questions={
            plan.goals.length > 0 ? planQuestions({ goals: plan.goals, items: plan.items }) : []
          }
          answers={reflection}
          limit={5}
        />

        {yearMap && (() => {
          const thisYear = Number(today.slice(0, 4));
          const started = yearMap.template.year <= thisYear;
          return (
            <YearPlanCard
              map={yearMap}
              year={yearMap.template.year}
              month={started ? Number(today.slice(5, 7)) : 1}
              spent={started ? monthFlow.expense : null}
              earned={started ? monthFlow.income : null}
              daysToStart={
                started
                  ? 0
                  : Math.round(
                      (Date.UTC(yearMap.template.year, 0, 1) - Date.parse(`${today}T00:00:00Z`)) / 86400000,
                    )
              }
            />
          );
        })()}

        <CardGrid layout="triple">
          {pendingTodos.length > 0 && (
            <Section
              title="To do"
              href="/daily"
              link={`${todos.length - pendingTodos.length}/${todos.length}`}
            >
              <TodoList date={today} todos={pendingTodos} />
            </Section>
          )}

          {!hasPlan ? (
            <Link
              href="/health/body"
              className="card flex min-h-11 items-center gap-3 rounded-inset border-dashed border-paper/25 px-4 py-2.5 text-sm text-paper/80"
            >
              <span>🏋️</span>
              <span className="flex-1">No gym plan yet. Build your 4-week plan</span>
              <span className="text-ember">→</span>
            </Link>
          ) : (
            pendingExercises.length > 0 && (
              <Section
                title={gymDay.title || "Workout"}
                href="/health/gym"
                link={`${doneIds.length}/${gymDay.exercises.length}`}
              >
                <GymChecklist
                  exercises={gymShown}
                  date={today}
                  doneBefore={doneIds.length}
                  week={
                    block ? blockWeek(block.start_date, today, block.weeks) : null
                  }
                />
                {pendingExercises.length > GYM_LIMIT && (
                  <Link href="/health/gym" className="text-xs font-semibold text-ember">
                    +{pendingExercises.length - GYM_LIMIT} more exercises →
                  </Link>
                )}
              </Section>
            )
          )}

          {habits.length === 0 ? (
            <Link
              href="/health/habits"
              className="card flex min-h-11 items-center gap-3 rounded-inset border-dashed border-paper/25 px-4 py-2.5 text-sm text-paper/80"
            >
              <span>✅</span>
              <span className="flex-1">No habits yet. Add one to track</span>
              <span className="text-ember">→</span>
            </Link>
          ) : (
            pendingHabits.length > 0 && (
              <Section
                title="Habits"
                href="/health/habits"
                link={`${habits.length - pendingHabits.length}/${habits.length}`}
              >
                <CardList>
                  {pendingHabits.map((habit, i) => (
                    <HabitRow
                      key={habit.id}
                      habit={habit}
                      date={today}
                      checkin={null}
                      streak={streak(
                        habitCheckins.filter((c) => c.habit_id === habit.id),
                        today,
                      )}
                      first={i === 0}
                    />
                  ))}
                </CardList>
              </Section>
            )
          )}

          {/* Money: what's in the bank, then today / month */}
          <Section title="Money" href="/financial/daily" link="Open">
            <Link
              href="/financial/daily"
              className="flex flex-col card"
            >
              {banks.length > 0 && (
                <div className="flex items-center gap-3 border-b border-paper/[0.06] px-4 py-3">
                  <p className="min-w-0 flex-1 text-sm text-paper/70">
                    In {banks.length === 1 ? banks[0].name : `${banks.length} accounts`}
                  </p>
                  <p
                    className={`shrink-0 text-xl font-bold tabular-nums ${
                      bankTotal < 0 ? "text-[#b3372e] dark:text-red-300" : "text-moss"
                    }`}
                  >
                    {bankTotal < 0 ? "−" : ""}
                    {formatMoney(Math.abs(bankTotal))}
                  </p>
                </div>
              )}
              {/* Money in (up) and out (down), for today and this month */}
              <div className="grid grid-cols-2 divide-x divide-paper/[0.06] py-2.5">
                {[
                  { label: "Today", flow: todayFlow },
                  { label: "Month", flow: monthFlow },
                ].map(({ label, flow }) => (
                  <div key={label} className="min-w-0 px-2 text-center">
                    <p className="truncate text-[11px] text-paper/65">{label}</p>
                    <p className="flex flex-wrap items-center justify-center gap-x-3 text-sm font-bold tabular-nums">
                      <span className="text-moss" title={`${formatMoney(flow.income)} came in`}>
                        <span aria-hidden>↑ </span>
                        <span className="sr-only">In: </span>
                        {formatMoney(flow.income)}
                      </span>
                      <span
                        className="text-[#b3372e] dark:text-red-300"
                        title={`${formatMoney(flow.expense)} went out`}
                      >
                        <span aria-hidden>↓ </span>
                        <span className="sr-only">Out: </span>
                        {formatMoney(flow.expense)}
                      </span>
                    </p>
                  </div>
                ))}
              </div>
            </Link>
            {topToday.length > 0 && (
              <p className="truncate px-1 text-xs text-paper/60">
                Top today: {topToday.map((c) => `${c.name} ${formatMoney(c.amount)}`).join(" · ")}
              </p>
            )}
          </Section>

          {recent.length > 0 && (
            <TransactionList
              title="Recent entries"
              transactions={recent}
              showDate
              categories={categories}
              bankAccounts={banks}
              aside={
                <Link href="/financial/daily" className="text-sm font-medium text-ember">
                  See all →
                </Link>
              }
            />
          )}

          {/* The rest of what the numbers say, which only the strip above showed */}
          {insights.length > 1 && (
            <Section title="Worth knowing">
              <CardList className="flex h-full flex-col divide-y divide-paper/[0.06] px-4">
                {insights.slice(1, 6).map((line) => (
                  <li key={line} className="py-2.5 text-[13px] text-paper/80">
                    {line}
                  </li>
                ))}
              </CardList>
            </Section>
          )}
        </CardGrid>
      </Stack>
    </PageShell>
  );
}
