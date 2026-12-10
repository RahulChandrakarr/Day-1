import Link from "next/link";
import { budgetMonths, budgetValue, cleanLine, MONTHS, rupees } from "@/lib/plan-map";
import type { PlanMapRecord } from "@/lib/plan-map-queries";
import { monthFocus } from "@/lib/plan-map-store";

// Home: what the year plan map says for this month, against what really happened
export default function YearPlanCard({
  map,
  year,
  month,
  spent,
  earned,
  daysToStart,
}: {
  map: PlanMapRecord;
  year: number;
  month: number; // 1-12
  spent: number | null; // this month so far, when the plan year has started
  earned: number | null;
  daysToStart: number; // 0 once the year has started
}) {
  const budget = budgetValue(map.data, map.template);
  const focus = monthFocus(map.tree, budget, month);
  const calc = budgetMonths(budget)[month - 1];
  const r = focus.row;
  const planned = r.needs + r.wants + r.emi;
  if (!map.tree.children?.length) return null;

  return (
    <Link href={`/plan/map?year=${year}`} className="card flex flex-col gap-3 px-4 py-4 transition hover:bg-paper/[0.03]">
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-bold tracking-tight">
          {year} plan · {MONTHS[month - 1]}
        </p>
        <span className="text-xs font-semibold text-ember">
          {daysToStart > 0 ? `Starts in ${daysToStart} day${daysToStart === 1 ? "" : "s"}` : "Open map →"}
        </span>
      </div>
      {focus.step && (
        <div>
          <p className="text-sm font-semibold">{focus.step.title}</p>
          {focus.step.lines?.slice(1).map((l, i) => (
            <p key={i} className="text-sm text-paper/70">
              {cleanLine(l)}
            </p>
          ))}
        </div>
      )}
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-paper/[0.05] px-2 py-2">
          <p className="text-[11px] text-paper/60">Income plan</p>
          <p className="text-sm font-bold tabular-nums">{rupees(r.inc)}</p>
          {earned !== null && <p className="text-[11px] text-paper/60">got {rupees(earned)}</p>}
        </div>
        <div className="rounded-xl bg-paper/[0.05] px-2 py-2">
          <p className="text-[11px] text-paper/60">Spend plan</p>
          <p className="text-sm font-bold tabular-nums">{rupees(planned)}</p>
          {spent !== null && (
            <p className={`text-[11px] ${spent > planned ? "text-[#e0675c]" : "text-paper/60"}`}>spent {rupees(spent)}</p>
          )}
        </div>
        <div className="rounded-xl bg-paper/[0.05] px-2 py-2">
          <p className="text-[11px] text-paper/60">Save{r.debt ? " + repay" : ""}</p>
          <p className="text-sm font-bold tabular-nums">{rupees(r.save + r.debt)}</p>
          <p className="text-[11px] text-paper/60">debt left {rupees(calc.debt)}</p>
        </div>
      </div>
      {r.focus && <p className="text-sm text-paper/80">Focus: {r.focus}</p>}
    </Link>
  );
}
