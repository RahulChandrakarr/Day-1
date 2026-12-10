import "server-only";
import { personBalances } from "@/lib/debts";
import { emiSummaries } from "@/lib/emis";
import { getBankAccounts, getDebts, getEmiPayments, getEmis, getPeople, getTransactions } from "@/lib/finance-queries";
import { templateFor } from "@/lib/plan-map-2027";
import { treeValue, type MapData, type MapNode, type PlanTemplate } from "@/lib/plan-map";
import { getPlanYear } from "@/lib/plan-queries";
import { goalProgress, type PlanGoal } from "@/lib/plans";
import { createClient } from "@/lib/supabase/server";

export type PlanMapRecord = {
  // False until migration 0044 (plan_maps) is applied: the map shows, edits can't save
  available: boolean;
  saved: boolean;
  data: MapData;
  template: PlanTemplate;
  tree: MapNode;
  updatedAt: string | null;
};

const missingTable = (message: string) => /plan_maps|schema cache|does not exist/i.test(message);

export async function getPlanMap(year: number): Promise<PlanMapRecord> {
  const template = templateFor(year);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("plan_maps")
    .select("data, updated_at")
    .eq("year", year)
    .maybeSingle();
  if (error && !missingTable(error.message)) throw new Error(error.message);
  const values = (data?.data ?? {}) as MapData;
  return {
    available: !error,
    saved: !!data,
    data: values,
    template,
    tree: treeValue(values, template),
    updatedAt: data?.updated_at ?? null,
  };
}

export type GoalBrief = {
  id: string;
  title: string;
  emoji: string;
  ratio: number | null;
  amount: number | null;
  target: number | null;
  unit: string | null;
  done: number;
  total: number;
  start_month: number;
  end_month: number;
};

export type MapLive = {
  owe: number; // still owed to people (Finance → Debts)
  oweTo: { name: string; owe: number }[];
  emiMonthly: number; // EMI per month for loans still running
  emiLeft: number;
  emiNames: string[];
  bank: number; // total in bank accounts today
  // Actual income and spending per month of the year (Finance)
  actual: { income: number; expense: number }[];
};

export async function getMapGoals(year: number): Promise<{ goals: GoalBrief[]; raw: PlanGoal[] }> {
  const { goals, items, logs } = await getPlanYear(year);
  return {
    raw: goals,
    goals: goals.map((g) => {
      const p = goalProgress(g, items, logs);
      return {
        id: g.id,
        title: g.title,
        emoji: g.emoji,
        ratio: p.ratio,
        amount: p.amount,
        target: p.target ?? g.target_value,
        unit: g.unit,
        done: p.done,
        total: p.total,
        start_month: g.start_month,
        end_month: g.end_month,
      };
    }),
  };
}

export async function getMapLive(year: number, today: string): Promise<MapLive> {
  const [people, debts, emis, payments, banks, txs] = await Promise.all([
    getPeople(),
    getDebts(),
    getEmis(),
    getEmiPayments(),
    getBankAccounts(today),
    getTransactions({ from: `${year}-01-01`, to: `${year}-12-31` }),
  ]);
  const balances = personBalances(people, debts).filter((p) => p.owe > 0);
  const running = emiSummaries(emis, payments, today).filter((e) => e.remaining > 0);
  const actual = Array.from({ length: 12 }, () => ({ income: 0, expense: 0 }));
  for (const t of txs) {
    const m = Number(t.occurred_on.slice(5, 7)) - 1;
    if (t.type === "income") actual[m].income += t.amount;
    else actual[m].expense += t.amount;
  }
  return {
    owe: balances.reduce((s, p) => s + p.owe, 0),
    oweTo: balances.slice(0, 5).map((p) => ({ name: p.name, owe: p.owe })),
    emiMonthly: running.reduce((s, e) => s + e.monthly_amount, 0),
    emiLeft: running.reduce((s, e) => s + e.remaining, 0),
    emiNames: running.map((e) => e.name),
    bank: banks.reduce((s, b) => s + b.balance, 0),
    actual,
  };
}

// Finance lookups are best-effort: the map still shows without them
export async function getMapLiveSafe(year: number, today: string): Promise<MapLive | null> {
  try {
    return await getMapLive(year, today);
  } catch {
    return null;
  }
}
