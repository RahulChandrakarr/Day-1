"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { notePayment, removePayment } from "@/app/(dashboard)/financial/actions";
import { APP_TIMEZONE, LOCALE, formatMoney, type Category } from "@/lib/finance";
import type { PaymentAsk } from "@/lib/finance-queries";

const timeFormat = new Intl.DateTimeFormat(LOCALE, {
  timeZone: APP_TIMEZONE,
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

// Payments read from bank alert emails. Each is already an entry, described by
// who and when and filed under a guessed category; for a day this asks to
// approve or correct that. No answer, and the entry simply stays as it is.
export default function PaymentNotes({
  items,
  categories,
  limit,
}: {
  items: PaymentAsk[];
  categories: Category[];
  // The home page shows the newest few; the rest are on Financial → Daily
  limit?: number;
}) {
  if (items.length === 0) return null;
  const shown = limit ? items.slice(0, limit) : items;
  const out = items.filter((i) => i.direction === "debit").reduce((sum, i) => sum + i.amount, 0);
  const into = items.filter((i) => i.direction === "credit").reduce((sum, i) => sum + i.amount, 0);

  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-2xl font-bold tracking-tight">
          From your bank
          <span className="ml-2 text-sm font-normal text-paper/60">check and approve</span>
        </h2>
        <p className="flex gap-3 text-sm font-bold tabular-nums">
          <span className="text-[#b3372e] dark:text-red-300">
            <span aria-hidden>↓ </span>
            <span className="sr-only">Went out: </span>
            {formatMoney(out)}
            <span className="font-normal text-paper/60"> out</span>
          </span>
          <span className="text-moss">
            <span aria-hidden>↑ </span>
            <span className="sr-only">Came in: </span>
            {formatMoney(into)}
            <span className="font-normal text-paper/60"> in</span>
          </span>
        </p>
      </div>

      <ul className="card flex flex-col divide-y divide-paper/[0.06] px-4">
        {shown.map((item) => (
          <PaymentRow key={item.id} item={item} categories={categories} />
        ))}
      </ul>

      <p className="px-1 text-xs text-paper/60">
        Already saved with the category shown. Approve it, or change the note or category first;
        your choice is used the next time you pay them.
        {limit && items.length > limit && (
          <>
            {" "}
            <Link href="/financial/daily" className="font-semibold text-ember">
              {items.length - limit} more →
            </Link>
          </>
        )}
      </p>
    </section>
  );
}

function PaymentRow({ item, categories }: { item: PaymentAsk; categories: Category[] }) {
  const [note, setNote] = useState(item.transaction.description ?? "");
  const [categoryId, setCategoryId] = useState(item.transaction.category_id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const credit = item.direction === "credit";
  const forKind = categories.filter((c) => c.type === (credit ? "income" : "expense"));
  const changed =
    note.trim() !== (item.transaction.description ?? "") ||
    categoryId !== (item.transaction.category_id ?? "");

  const run = (action: () => Promise<{ ok: boolean; error?: string }>) =>
    startTransition(async () => {
      setError(null);
      const result = await action();
      if (!result.ok) setError(result.error ?? "Couldn't do that.");
    });

  return (
    <li className={`flex flex-col gap-2 py-3 ${pending ? "opacity-50" : ""}`}>
      <div className="flex items-baseline gap-3">
        <p className="min-w-0 flex-1 truncate font-medium">
          <span className={credit ? "text-moss" : ""}>
            {credit ? "+" : "−"}
            {formatMoney(item.amount)}
          </span>
          <span className="text-paper/78">
            {" "}
            {credit ? "from" : "to"} {item.merchant ?? "someone"}
          </span>
        </p>
        <p className="shrink-0 text-xs text-paper/60">
          {timeFormat.format(new Date(item.received_at))}
        </p>
      </div>

      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          run(() => notePayment(item.id, note, categoryId || null));
        }}
      >
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={200}
          aria-label={`What was the ${formatMoney(item.amount)} ${credit ? "from" : "to"} ${item.merchant ?? "someone"} for?`}
          placeholder={credit ? "What was it for? e.g. Salary" : "What was it for? e.g. Lunch"}
          className="h-10 min-w-0 flex-1 rounded-inset border border-transparent bg-inset px-3 text-sm text-paper outline-none transition placeholder:text-paper/50 focus:border-ember/60 focus:ring-4 focus:ring-ember/10"
        />
        <div className="flex gap-2">
          <select
            aria-label="Category"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="h-10 min-w-0 flex-1 rounded-inset border border-transparent bg-inset px-3 text-sm text-paper outline-none transition focus:border-ember/60 focus:ring-4 focus:ring-ember/10 sm:w-36 sm:flex-none"
          >
            <option value="">No category</option>
            {forKind.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={pending || (!note.trim() && !categoryId)}
            className="h-10 shrink-0 rounded-full bg-ember/15 px-4 text-sm font-semibold text-ember transition hover:bg-ember/25 disabled:opacity-50"
          >
            {changed ? "Save" : "Approve"}
          </button>
        </div>
      </form>

      <div className="flex justify-end">
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => removePayment(item.id))}
          className="shrink-0 text-xs font-medium text-paper/65 underline-offset-2 hover:text-paper hover:underline"
        >
          Not a payment
        </button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-[#b3372e] dark:text-red-300">
          {error}
        </p>
      )}
    </li>
  );
}
