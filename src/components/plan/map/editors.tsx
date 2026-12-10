"use client";

import { useId } from "react";
import {
  budgetMonths,
  budgetSummary,
  formatTime,
  MONTHS,
  routineMinutes,
  rupees,
  type Budget,
  type BudgetRow,
  type RoutineRow,
} from "@/lib/plan-map";
import type { MapLive } from "@/lib/plan-map-queries";

const field =
  "h-10 w-full min-w-0 rounded-xl border border-transparent bg-inset px-3 text-[15px] text-paper outline-none transition placeholder:text-paper/45 focus:border-ember/60 focus:ring-4 focus:ring-ember/10 disabled:opacity-60";
const smallButton =
  "flex h-10 items-center justify-center rounded-xl px-3 text-sm font-semibold text-paper/75 transition hover:bg-paper/10 hover:text-paper disabled:opacity-50";

// ---------------------------------------------------------------------------
// Named blanks: books, trips, phone, dues…
// ---------------------------------------------------------------------------
export function SlotsEditor({
  slots,
  values,
  onChange,
  disabled,
}: {
  slots: { key: string; label?: string; placeholder: string }[];
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      {slots.map((s) => (
        <label key={s.key} className="flex items-center gap-3">
          {s.label && <span className="w-24 shrink-0 text-sm font-semibold">{s.label}</span>}
          <input
            className={field}
            value={values[s.key] ?? ""}
            placeholder={s.placeholder}
            aria-label={s.label ?? s.placeholder}
            disabled={disabled}
            onChange={(e) => onChange(s.key, e.target.value)}
          />
        </label>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// A list that grows and shrinks: product names
// ---------------------------------------------------------------------------
export function ListEditor({
  items,
  placeholder,
  onChange,
  disabled,
}: {
  items: string[];
  placeholder: string;
  onChange: (items: string[]) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      {items.map((v, i) => (
        <div key={i} className="flex items-center gap-2">
          <span className="w-6 shrink-0 text-right text-sm text-paper/60">{i + 1}.</span>
          <input
            className={field}
            value={v}
            placeholder={placeholder}
            aria-label={`${placeholder} ${i + 1}`}
            disabled={disabled}
            onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              onChange([...items.slice(0, i + 1), "", ...items.slice(i + 1)]);
            }}
          />
          <button
            type="button"
            className={`${smallButton} w-10 px-0 text-lg`}
            aria-label={`Remove ${placeholder.toLowerCase()} ${i + 1}`}
            disabled={disabled}
            onClick={() => onChange(items.filter((_, j) => j !== i))}
          >
            ×
          </button>
        </div>
      ))}
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange([...items, ""])}
        className="flex h-11 items-center justify-center rounded-xl border-[1.5px] border-dashed border-paper/25 text-sm font-semibold transition hover:bg-paper/5"
      >
        + Add
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Routine: time + activity rows (pick from the list or type)
// ---------------------------------------------------------------------------
export function RoutineEditor({
  rows,
  activities,
  onChange,
  onReset,
  disabled,
}: {
  rows: RoutineRow[];
  activities: string[];
  onChange: (rows: RoutineRow[]) => void;
  onReset: () => void;
  disabled?: boolean;
}) {
  const listId = useId();
  const sorted = (r: RoutineRow[]) => [...r].sort((a, b) => routineMinutes(a[0]) - routineMinutes(b[0]));
  return (
    <div className="flex flex-col gap-2">
      <datalist id={listId}>
        {activities.map((a) => (
          <option key={a} value={a} />
        ))}
      </datalist>
      {rows.map(([time, activity], i) => (
        <div key={i} className="flex items-center gap-2">
          <input
            type="time"
            className={`${field} w-[7.5rem] shrink-0 px-2 font-semibold`}
            value={time}
            aria-label={`Time, row ${i + 1}`}
            title={formatTime(time)}
            disabled={disabled}
            onChange={(e) => onChange(rows.map((r, j) => (j === i ? [e.target.value, r[1]] : r)))}
            onBlur={() => onChange(sorted(rows))}
          />
          <input
            className={field}
            list={listId}
            value={activity}
            placeholder="Pick or type an activity"
            aria-label={`Activity, row ${i + 1}`}
            disabled={disabled}
            onChange={(e) => onChange(rows.map((r, j) => (j === i ? [r[0], e.target.value] : r)))}
          />
          <button
            type="button"
            className={`${smallButton} w-10 shrink-0 px-0 text-lg`}
            aria-label={`Remove row ${i + 1}`}
            disabled={disabled}
            onClick={() => onChange(rows.filter((_, j) => j !== i))}
          >
            ×
          </button>
        </div>
      ))}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange([...rows, ["", ""]])}
          className="flex h-11 flex-1 items-center justify-center rounded-xl border-[1.5px] border-dashed border-paper/25 text-sm font-semibold transition hover:bg-paper/5"
        >
          + Add a row
        </button>
        <button type="button" disabled={disabled} onClick={onReset} className={`${smallButton} h-11 border border-paper/15`}>
          Reset
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Money plan: 12 months with the 50/30/20 check and what really happened
// ---------------------------------------------------------------------------
const COLUMNS: { key: keyof Omit<BudgetRow, "focus">; label: string; hint?: string }[] = [
  { key: "inc", label: "Income" },
  { key: "needs", label: "Needs", hint: "rent, food, bills" },
  { key: "wants", label: "Wants", hint: "fun, eating out" },
  { key: "emi", label: "EMI", hint: "counts as need" },
  { key: "debt", label: "Debt repay" },
  { key: "one", label: "Fee / one-off", hint: "from savings" },
  { key: "save", label: "Save" },
];

export function BudgetEditor({
  budget,
  onChange,
  onReset,
  live,
  currentMonth,
  disabled,
}: {
  budget: Budget;
  onChange: (b: Budget) => void;
  onReset: () => void;
  live: MapLive | null;
  currentMonth: number | null;
  disabled?: boolean;
}) {
  const months = budgetMonths(budget);
  const summary = budgetSummary(budget);
  const setRow = (i: number, patch: Partial<BudgetRow>) =>
    onChange({ ...budget, rows: budget.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const num = (v: string) => (v === "" ? 0 : Math.round(Number(v)) || 0);
  const pct = (p: number, ok: boolean) => (
    <span className={ok ? "text-moss" : "text-[#d98e4a]"}>{p}%</span>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-paper/70">Debt at start</span>
          <input
            type="number"
            inputMode="numeric"
            className={field}
            value={budget.startDebt}
            disabled={disabled}
            onChange={(e) => onChange({ ...budget, startDebt: num(e.target.value) })}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-paper/70">Savings at start</span>
          <input
            type="number"
            inputMode="numeric"
            className={field}
            value={budget.startSave}
            disabled={disabled}
            onChange={(e) => onChange({ ...budget, startSave: num(e.target.value) })}
          />
        </label>
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-paper/70">Emergency fund (6 months)</span>
          <span className="flex h-10 items-center font-bold">{rupees(summary.emergencyTarget)}</span>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-paper/70">Savings by December</span>
          <span className="flex h-10 items-center font-bold">{rupees(summary.endSavings)}</span>
        </div>
      </div>
      <p className="text-sm text-paper/70">
        {summary.debtFree ? `Debt-free in ${summary.debtFree}. ` : budget.startDebt > 0 ? "Debt isn't cleared this year yet. " : ""}
        {summary.redMonths.length > 0 && (
          <span className="text-[#d98e4a]">Over budget in {summary.redMonths.join(", ")}. </span>
        )}
        50/30/20 shows needs · wants · save as a share of income: needs (with EMI) at most 50%, wants at most 30%, savings + debt repayment at least 20%.
      </p>

      <div className="-mx-4 overflow-x-auto px-4 sm:-mx-5 sm:px-5">
        <table className="w-max min-w-full border-collapse text-sm">
          <thead>
            <tr className="text-left align-bottom text-xs text-paper/70">
              <th className="sticky left-0 z-10 bg-[var(--glass-strong)] py-2 pr-2 font-semibold">Month</th>
              {COLUMNS.map((c) => (
                <th key={c.key} className="px-1 py-2 font-semibold">
                  {c.label}
                  {c.hint && <span className="block font-normal text-paper/50">{c.hint}</span>}
                </th>
              ))}
              <th className="px-2 py-2 font-semibold">Left over</th>
              <th className="px-2 py-2 font-semibold">50 / 30 / 20</th>
              <th className="px-2 py-2 font-semibold">Savings total</th>
              <th className="px-2 py-2 font-semibold">Debt left</th>
              {live && <th className="px-2 py-2 font-semibold">Actual<span className="block font-normal text-paper/50">in · out (Finance)</span></th>}
              <th className="px-1 py-2 font-semibold">Focus</th>
            </tr>
          </thead>
          <tbody>
            {budget.rows.map((r, i) => {
              const m = months[i];
              const now = currentMonth === i + 1;
              return (
                <tr key={i} className={`border-t border-paper/10 ${now ? "bg-ember/10" : ""}`}>
                  <td className="sticky left-0 z-10 bg-[var(--glass-strong)] py-1 pr-2 font-bold">
                    {MONTHS[i]}
                    {now && <span className="block text-[11px] font-semibold text-ember">now</span>}
                  </td>
                  {COLUMNS.map((c) => (
                    <td key={c.key} className="px-1 py-1">
                      <input
                        type="number"
                        inputMode="numeric"
                        step={500}
                        className={`${field} h-9 w-[5.5rem] px-2 text-sm`}
                        value={r[c.key]}
                        aria-label={`${MONTHS[i]} ${c.label}`}
                        disabled={disabled}
                        onChange={(e) => setRow(i, { [c.key]: num(e.target.value) })}
                      />
                    </td>
                  ))}
                  <td className={`px-2 py-1 font-bold whitespace-nowrap ${m.left < 0 ? "text-[#e0675c]" : m.left > 0 ? "text-moss" : ""}`}>
                    {rupees(m.left)}
                  </td>
                  <td className="px-2 py-1 font-bold whitespace-nowrap">
                    {pct(m.needsPct, m.needsPct <= 50)} · {pct(m.wantsPct, m.wantsPct <= 30)} · {pct(m.savePct, m.savePct >= 20)}
                  </td>
                  <td className="px-2 py-1 font-bold whitespace-nowrap">{rupees(m.pot)}</td>
                  <td className="px-2 py-1 font-bold whitespace-nowrap">{rupees(m.debt)}</td>
                  {live && (
                    <td className="px-2 py-1 whitespace-nowrap text-paper/80">
                      {live.actual[i].income || live.actual[i].expense
                        ? `${rupees(live.actual[i].income)} · ${rupees(live.actual[i].expense)}`
                        : "–"}
                    </td>
                  )}
                  <td className="px-1 py-1">
                    <input
                      className={`${field} h-9 w-56 text-sm`}
                      value={r.focus}
                      aria-label={`${MONTHS[i]} focus`}
                      disabled={disabled}
                      onChange={(e) => setRow(i, { focus: e.target.value })}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <button type="button" disabled={disabled} onClick={onReset} className={`${smallButton} self-start border border-paper/15`}>
        Reset to the suggested plan
      </button>
    </div>
  );
}
