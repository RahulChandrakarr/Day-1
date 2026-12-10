import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { DebtEntry, Person } from "@/lib/debts";
import type { Emi, EmiPayment } from "@/lib/emis";
import type { Account, InvestmentEntry } from "@/lib/investments";
import type { Holding, Lot, PortfolioSync } from "@/lib/portfolio";
import type { Trade } from "@/lib/trades";
import type {
  BankAccount,
  BankTransfer,
  Budget,
  BudgetLine,
  BudgetScope,
  Category,
  Transaction,
  TxPeriod,
} from "@/lib/finance";

const TX_COLUMNS =
  "id, type, amount, description, period, occurred_on, created_at, category:finance_categories(id, name, color), bank_account:bank_accounts(id, name, color)";

type TxRow = Omit<Transaction, "amount" | "category" | "bank_account"> & {
  amount: number | string;
  category: Transaction["category"] | Transaction["category"][];
  bank_account: Transaction["bank_account"] | NonNullable<Transaction["bank_account"]>[];
};

function normalize(rows: TxRow[] | null): Transaction[] {
  return (rows ?? []).map((row) => ({
    ...row,
    amount: Number(row.amount),
    category: one(row.category),
    bank_account: one(row.bank_account),
  }));
}

// Every bank account with its balance at the end of asOf (YYYY-MM-DD)
export async function getBankAccounts(asOf: string): Promise<BankAccount[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("bank_balances", { p_as_of: asOf });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as (Omit<BankAccount, "balance" | "opening_balance"> & {
    balance: number | string;
    opening_balance: number | string;
  })[];
  return rows.map((a) => ({
    ...a,
    balance: Number(a.balance),
    opening_balance: Number(a.opening_balance),
  }));
}

export async function getTransfers(options: { from?: string; to?: string }) {
  const supabase = await createClient();
  let query = supabase
    .from("bank_transfers")
    .select(
      "id, amount, note, occurred_on, created_at, from:bank_accounts!bank_transfers_from_account_id_fkey(id, name, color), to:bank_accounts!bank_transfers_to_account_id_fkey(id, name, color)",
    )
    .order("occurred_on", { ascending: false })
    .order("created_at", { ascending: false });
  if (options.from) query = query.gte("occurred_on", options.from);
  if (options.to) query = query.lte("occurred_on", options.to);
  const { data, error } = await query.returns<
    (Omit<BankTransfer, "amount" | "from" | "to"> & {
      amount: number | string;
      from: BankTransfer["from"] | BankTransfer["from"][];
      to: BankTransfer["to"] | BankTransfer["to"][];
    })[]
  >();
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap((t) => {
    const from = one(t.from);
    const to = one(t.to);
    return from && to ? [{ ...t, amount: Number(t.amount), from, to }] : [];
  });
}

export async function getTransactions(options: {
  from?: string;
  to?: string;
  period?: TxPeriod;
}) {
  const supabase = await createClient();
  let query = supabase
    .from("finance_transactions")
    .select(TX_COLUMNS)
    .order("occurred_on", { ascending: false })
    .order("created_at", { ascending: false });

  if (options.from) query = query.gte("occurred_on", options.from);
  if (options.to) query = query.lte("occurred_on", options.to);
  if (options.period) query = query.eq("period", options.period);

  const { data, error } = await query.returns<TxRow[]>();
  if (error) throw new Error(error.message);
  return normalize(data);
}

// The latest entries up to today, newest first
export async function getRecentTransactions(today: string, limit: number) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("finance_transactions")
    .select(TX_COLUMNS)
    .lte("occurred_on", today)
    .order("occurred_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit)
    .returns<TxRow[]>();
  if (error) throw new Error(error.message);
  return normalize(data);
}

export async function getCategories() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("finance_categories")
    .select("id, name, type, color")
    .order("created_at", { ascending: true })
    .returns<Category[]>();
  if (error) throw new Error(error.message);
  return data ?? [];
}

// How often each category was used in recent entries, for "most used first".
export async function getCategoryUsage() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("finance_transactions")
    .select("category_id")
    .not("category_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  const usage: Record<string, number> = {};
  for (const row of data ?? [])
    usage[row.category_id] = (usage[row.category_id] ?? 0) + 1;
  return usage;
}

// Years that have any entries, always including the current one.
export async function getYearsWithData(currentYear: number) {
  const supabase = await createClient();
  const [{ data: first }, { data: last }] = await Promise.all([
    supabase
      .from("finance_transactions")
      .select("occurred_on")
      .order("occurred_on", { ascending: true })
      .limit(1),
    supabase
      .from("finance_transactions")
      .select("occurred_on")
      .order("occurred_on", { ascending: false })
      .limit(1),
  ]);
  const start = Math.min(
    currentYear,
    first?.[0] ? Number(first[0].occurred_on.slice(0, 4)) : currentYear,
  );
  const end = Math.max(
    currentYear,
    last?.[0] ? Number(last[0].occurred_on.slice(0, 4)) : currentYear,
  );
  const from = Math.max(start, end - 9); // at most 10 years on the chart
  return Array.from({ length: end - from + 1 }, (_, i) => from + i);
}

const BUDGET_COLUMNS =
  "id, scope, period_key, expected_income, savings_target, lines:finance_budget_lines(kind, category_id, person_id, emi_id, position, amount, note, created_at, category:finance_categories(name, color), person:finance_people(name), emi:finance_emis(name, color, monthly_amount))";

type Joined<T> = T | T[] | null;
const one = <T>(value: Joined<T>) =>
  Array.isArray(value) ? (value[0] ?? null) : value;

type BudgetRowData = Omit<Budget, "expected_income" | "savings_target" | "lines"> & {
  expected_income: number | string | null;
  savings_target: number | string | null;
  lines: {
    kind: BudgetLine["kind"];
    category_id: string | null;
    person_id: string | null;
    emi_id: string | null;
    position: number;
    amount: number | string;
    note: string | null;
    created_at: string;
    category: Joined<{ name: string; color: number }>;
    person: Joined<{ name: string }>;
    emi: Joined<{ name: string; color: number; monthly_amount: number | string }>;
  }[];
};

function toBudget(row: BudgetRowData): Budget {
  const money = (v: number | string | null) => (v === null ? null : Number(v));
  return {
    ...row,
    expected_income: money(row.expected_income),
    savings_target: money(row.savings_target),
    lines: [...row.lines]
      .sort(
        (a, b) =>
          a.position - b.position || a.created_at.localeCompare(b.created_at),
      )
      .map((line) => {
        const category = one(line.category);
        const person = one(line.person);
        const emi = one(line.emi);
        return {
          kind: line.kind,
          category_id: line.category_id,
          person_id: line.person_id,
          emi_id: line.emi_id,
          name:
            line.kind === "spend"
              ? (category?.name ?? "Deleted category")
              : line.kind === "emi"
                ? (emi?.name ?? "Deleted EMI")
                : (person?.name ?? "Deleted person"),
          color:
            line.kind === "spend"
              ? (category?.color ?? 8)
              : line.kind === "emi"
                ? (emi?.color ?? 8)
                : 8,
          // An EMI line follows the EMI's installment
          amount: line.kind === "emi" && emi ? Number(emi.monthly_amount) : Number(line.amount),
          note: line.note,
        };
      }),
  };
}

export async function getBudget(scope: BudgetScope, key: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("finance_budgets")
    .select(BUDGET_COLUMNS)
    .eq("scope", scope)
    .eq("period_key", key)
    .returns<BudgetRowData[]>()
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toBudget(data) : null;
}

// Most recent plan before this period, used to start a new plan from it.
export async function getPreviousBudget(scope: BudgetScope, key: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("finance_budgets")
    .select(BUDGET_COLUMNS)
    .eq("scope", scope)
    .lt("period_key", key)
    .order("period_key", { ascending: false })
    .limit(1)
    .returns<BudgetRowData[]>();
  if (error) throw new Error(error.message);
  return data?.[0] ? toBudget(data[0]) : null;
}

export async function getMonthBudgets(year: number) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("finance_budgets")
    .select(BUDGET_COLUMNS)
    .eq("scope", "month")
    .like("period_key", `${year}-%`)
    .returns<BudgetRowData[]>();
  if (error) throw new Error(error.message);
  return (data ?? []).map(toBudget);
}

// ---------------------------------------------------------------------------
// Borrow / lend
// ---------------------------------------------------------------------------
export async function getPeople() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("finance_people")
    .select("id, name")
    .order("name")
    .returns<Person[]>();
  if (error) throw new Error(error.message);
  return data ?? [];
}

type DebtRow = Omit<DebtEntry, "amount" | "person"> & {
  amount: number | string;
  person: Joined<Person>;
};

export async function getDebts(options: { from?: string; to?: string } = {}) {
  const supabase = await createClient();
  let query = supabase
    .from("finance_debts")
    .select(
      "id, kind, amount, note, occurred_on, created_at, in_balance, person:finance_people(id, name)",
    )
    .order("occurred_on", { ascending: false })
    .order("created_at", { ascending: false });
  if (options.from) query = query.gte("occurred_on", options.from);
  if (options.to) query = query.lte("occurred_on", options.to);
  const { data, error } = await query.returns<DebtRow[]>();
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap((row) => {
    const person = one(row.person);
    return person ? [{ ...row, amount: Number(row.amount), person }] : [];
  });
}

// ---------------------------------------------------------------------------
// Savings & investments
// ---------------------------------------------------------------------------
export async function getAccounts() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("finance_accounts")
    .select("id, name, kind, color, sip_day, sip_amount")
    .order("created_at", { ascending: true })
    .returns<(Omit<Account, "sip_amount"> & { sip_amount: number | string | null })[]>();
  if (error) throw new Error(error.message);
  return (data ?? []).map((a) => ({
    ...a,
    sip_amount: a.sip_amount === null ? null : Number(a.sip_amount),
  }));
}

export async function getInvestmentEntries(
  options: { from?: string; to?: string } = {},
) {
  const supabase = await createClient();
  let query = supabase
    .from("finance_investment_entries")
    .select("id, account_id, kind, amount, note, occurred_on, created_at")
    .order("occurred_on", { ascending: false })
    .order("created_at", { ascending: false });
  if (options.from) query = query.gte("occurred_on", options.from);
  if (options.to) query = query.lte("occurred_on", options.to);
  const { data, error } = await query.returns<
    (Omit<InvestmentEntry, "amount"> & { amount: number | string })[]
  >();
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({ ...row, amount: Number(row.amount) }));
}

// ---------------------------------------------------------------------------
// EMIs
// ---------------------------------------------------------------------------
export async function getEmis() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("finance_emis")
    .select(
      "id, name, lender, total_amount, monthly_amount, start_on, due_day, tenure_months, note, color",
    )
    .order("created_at", { ascending: true })
    .returns<
      (Omit<Emi, "total_amount" | "monthly_amount"> & {
        total_amount: number | string;
        monthly_amount: number | string;
      })[]
    >();
  if (error) throw new Error(error.message);
  return (data ?? []).map((e) => ({
    ...e,
    total_amount: Number(e.total_amount),
    monthly_amount: Number(e.monthly_amount),
  }));
}

export async function getEmiPayments(
  options: { from?: string; to?: string } = {},
) {
  const supabase = await createClient();
  let query = supabase
    .from("finance_emi_payments")
    .select("id, emi_id, amount, note, occurred_on, created_at")
    .order("occurred_on", { ascending: false })
    .order("created_at", { ascending: false });
  if (options.from) query = query.gte("occurred_on", options.from);
  if (options.to) query = query.lte("occurred_on", options.to);
  const { data, error } = await query.returns<
    (Omit<EmiPayment, "amount"> & { amount: number | string })[]
  >();
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({ ...row, amount: Number(row.amount) }));
}

// Stocks mirrored from Groww by syncPortfolio()
export async function getHoldings(): Promise<Holding[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("finance_holdings")
    .select(
      "id, isin, symbol, name, exchange, quantity, average_price, last_price, day_change_perc, priced_at, mode, bought_on, target_price, stop_price",
    )
    .order("symbol")
    .returns<
      (Omit<
        Holding,
        "quantity" | "average_price" | "last_price" | "day_change_perc" | "target_price" | "stop_price"
      > & {
        quantity: number | string;
        average_price: number | string;
        last_price: number | string | null;
        day_change_perc: number | string | null;
        target_price: number | string | null;
        stop_price: number | string | null;
      })[]
    >();
  if (error) throw new Error(error.message);
  return (data ?? []).map((h) => ({
    ...h,
    quantity: Number(h.quantity),
    average_price: Number(h.average_price),
    last_price: h.last_price === null ? null : Number(h.last_price),
    day_change_perc: h.day_change_perc === null ? null : Number(h.day_change_perc),
    target_price: h.target_price === null ? null : Number(h.target_price),
    stop_price: h.stop_price === null ? null : Number(h.stop_price),
  }));
}

// When the portfolio was last fetched, so pages can show prices as of a time
export async function getPortfolioSync(): Promise<PortfolioSync | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("finance_portfolio_sync")
    .select("synced_at, status, message, holdings")
    .maybeSingle<PortfolioSync>();
  if (error) throw new Error(error.message);
  return data ?? null;
}

// Each purchase, for working out tax timing per lot
export async function getHoldingLots(): Promise<Lot[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("finance_holding_lots")
    .select("id, symbol, quantity, price, bought_on, estimated")
    .order("bought_on", { ascending: true })
    .returns<(Omit<Lot, "quantity" | "price"> & { quantity: number | string; price: number | string })[]>();
  if (error) throw new Error(error.message);
  return (data ?? []).map((l) => ({ ...l, quantity: Number(l.quantity), price: Number(l.price) }));
}

// The trading journal, newest entry first
export async function getTrades(): Promise<Trade[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("finance_trades")
    .select(
      "id, symbol, kind, side, quantity, entry_price, entry_on, stop_price, target_price, setup, thesis, exit_price, exit_on, exit_reason, review, costs, screenshot_path, stop_moves",
    )
    .order("entry_on", { ascending: false })
    .order("created_at", { ascending: false })
    .returns<
      (Omit<
        Trade,
        "quantity" | "entry_price" | "stop_price" | "target_price" | "exit_price" | "costs"
      > & {
        quantity: number | string;
        entry_price: number | string;
        stop_price: number | string | null;
        target_price: number | string | null;
        exit_price: number | string | null;
        costs: number | string | null;
      })[]
    >();
  if (error) throw new Error(error.message);
  const maybe = (v: number | string | null) => (v === null ? null : Number(v));
  return (data ?? []).map((t) => ({
    ...t,
    quantity: Number(t.quantity),
    entry_price: Number(t.entry_price),
    stop_price: maybe(t.stop_price),
    target_price: maybe(t.target_price),
    exit_price: maybe(t.exit_price),
    costs: maybe(t.costs),
  }));
}

export type InboxItem = {
  id: string;
  sender: string | null;
  body: string;
  received_at: string;
  direction: "debit" | "credit" | null;
  amount: number | null;
  merchant: string | null;
  occurred_on: string | null;
  bank_account_id: string | null;
};

// Bank messages forwarded from the phone that are still waiting
export async function getInbox(): Promise<InboxItem[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("finance_inbox")
    .select("id, sender, body, received_at, direction, amount, merchant, occurred_on, bank_account_id")
    .eq("status", "new")
    .order("received_at", { ascending: false })
    .limit(50)
    .returns<(Omit<InboxItem, "amount"> & { amount: number | string | null })[]>();
  if (error) throw new Error(error.message);
  return (data ?? []).map((i) => ({ ...i, amount: i.amount === null ? null : Number(i.amount) }));
}

// The token the phone puts in the forwarding URL
export async function getInboxToken(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("inbox_token")
    .maybeSingle<{ inbox_token: string }>();
  return data?.inbox_token ?? null;
}

// A payment read from a bank alert email and already recorded, which the home
// page is still asking about: what was it for?
export type PaymentAsk = {
  id: string;
  direction: "debit" | "credit";
  amount: number;
  merchant: string | null;
  received_at: string;
  transaction: { id: string; description: string | null; category_id: string | null };
};

export async function getPaymentAsks(): Promise<PaymentAsk[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("finance_inbox")
    .select(
      "id, direction, amount, merchant, received_at, transaction:finance_transactions(id, description, category_id)",
    )
    .gt("ask_until", new Date().toISOString())
    .eq("auto_entered", true)
    .not("transaction_id", "is", null)
    .order("received_at", { ascending: false })
    .limit(30)
    .returns<
      (Omit<PaymentAsk, "amount" | "transaction"> & {
        amount: number | string;
        transaction: PaymentAsk["transaction"] | PaymentAsk["transaction"][] | null;
      })[]
    >();
  // Older databases without the column simply have nothing to ask about
  if (error) return [];
  return (data ?? []).flatMap((row) => {
    const transaction = one(row.transaction);
    return transaction ? [{ ...row, amount: Number(row.amount), transaction }] : [];
  });
}
