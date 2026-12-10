import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { templateFor } from "@/lib/plan-map-2027";
import {
  applyEdit,
  BUDGET_KEY,
  findNode,
  MONTHS,
  resolveGoal,
  TREE_KEY,
  treeValue,
  walk,
  type Budget,
  type MapData,
  type MapNode,
  type TreeEdit,
} from "@/lib/plan-map";

// Reads and writes the year map. Shared by the Plan → Map page and the assistant.

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export const NOT_READY =
  "Saving the plan map needs the new plan_maps table. Apply migration 0044 (npm run db:migrate, or paste supabase/migrations/0044_plan_maps.sql into the Supabase SQL editor), then try again.";

const validYear = (year: number) => Number.isInteger(year) && year >= 2000 && year <= 2200;

async function load(supabase: SupabaseClient, year: number) {
  const { data, error } = await supabase.from("plan_maps").select("data").eq("year", year).maybeSingle();
  if (error) return { error: /plan_maps|schema cache|does not exist/i.test(error.message) ? NOT_READY : error.message };
  return { data: ((data?.data ?? {}) as MapData) };
}

async function store(supabase: SupabaseClient, year: number, data: MapData): Promise<Result> {
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) return { ok: false, error: "Not signed in." };
  const { error } = await supabase.from("plan_maps").upsert(
    {
      user_id: userId,
      year,
      template: templateFor(year).id,
      data,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,year" },
  );
  if (error) return { ok: false, error: /plan_maps|schema cache|does not exist/i.test(error.message) ? NOT_READY : error.message };
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Typed values (slots, lists, routines, the money plan)
// ---------------------------------------------------------------------------
const str = (v: unknown, max: number) => String(v ?? "").slice(0, max);
const money = (v: unknown) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(-1e9, Math.min(1e9, n)) : 0;
};

export function cleanValue(key: string, value: unknown): { value: unknown } | { error: string } {
  if (/^slot:[\w.-]{1,60}$/.test(key)) return { value: str(value, 200) };
  if (/^list:[\w.-]{1,60}$/.test(key)) {
    if (!Array.isArray(value)) return { error: "A list must be a list of names." };
    return { value: value.slice(0, 60).map((x) => str(x, 120)) };
  }
  if (/^routine:(weekday|saturday|sunday)$/.test(key)) {
    if (!Array.isArray(value)) return { error: "A routine must be a list of [time, activity] rows." };
    return {
      value: value.slice(0, 40).map((r) => {
        const row = Array.isArray(r) ? r : [];
        const time = /^\d{2}:\d{2}$/.test(String(row[0] ?? "")) ? String(row[0]) : "";
        return [time, str(row[1], 120)];
      }),
    };
  }
  if (key === BUDGET_KEY) {
    const b = value as Partial<Budget> | null;
    if (!b || !Array.isArray(b.rows) || b.rows.length !== 12) return { error: "The money plan needs 12 months." };
    return {
      value: {
        startDebt: money(b.startDebt),
        startSave: money(b.startSave),
        rows: b.rows.map((r) => ({
          inc: money(r?.inc),
          needs: money(r?.needs),
          wants: money(r?.wants),
          emi: money(r?.emi),
          debt: money(r?.debt),
          one: money(r?.one),
          save: money(r?.save),
          focus: str(r?.focus, 160),
        })),
      } satisfies Budget,
    };
  }
  return { error: "Unknown map field." };
}

export async function saveValue(supabase: SupabaseClient, year: number, key: string, value: unknown): Promise<Result> {
  if (!validYear(year)) return { ok: false, error: "Invalid year." };
  const cleaned = cleanValue(key, value);
  if ("error" in cleaned) return { ok: false, error: cleaned.error };
  const current = await load(supabase, year);
  if ("error" in current) return { ok: false, error: current.error! };
  return store(supabase, year, { ...current.data, [key]: cleaned.value });
}

// ---------------------------------------------------------------------------
// The tree itself
// ---------------------------------------------------------------------------
export async function editTree(
  supabase: SupabaseClient,
  year: number,
  edits: TreeEdit[],
): Promise<Result<{ tree: MapNode }>> {
  if (!validYear(year)) return { ok: false, error: "Invalid year." };
  const current = await load(supabase, year);
  if ("error" in current) return { ok: false, error: current.error! };
  let tree = treeValue(current.data, templateFor(year));
  try {
    for (const edit of edits) tree = applyEdit(tree, edit);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't change the map." };
  }
  const saved = await store(supabase, year, { ...current.data, [TREE_KEY]: tree });
  return saved.ok ? { ok: true, tree } : saved;
}

export async function resetPart(
  supabase: SupabaseClient,
  year: number,
  part: "tree" | "budget" | "routines",
): Promise<Result> {
  const current = await load(supabase, year);
  if ("error" in current) return { ok: false, error: current.error! };
  const data = { ...current.data };
  if (part === "tree") delete data[TREE_KEY];
  if (part === "budget") delete data[BUDGET_KEY];
  if (part === "routines") for (const k of ["weekday", "saturday", "sunday"]) delete data[`routine:${k}`];
  return store(supabase, year, data);
}

// ---------------------------------------------------------------------------
// Year goals from the map: adds the goals that are missing (with month
// milestones) and links each branch to its goal by id, so renaming either
// keeps them together.
// ---------------------------------------------------------------------------
export async function setupGoals(
  supabase: SupabaseClient,
  year: number,
): Promise<Result<{ added: number; linked: number; mapSaved: boolean }>> {
  if (!validYear(year)) return { ok: false, error: "Invalid year." };
  const template = templateFor(year);
  const pad = (m: number) => String(m).padStart(2, "0");

  const { data: existing, error } = await supabase
    .from("plan_goals")
    .select("id, title")
    .eq("year", year)
    .eq("archived", false);
  if (error) return { ok: false, error: error.message };
  const goals = [...(existing ?? [])];
  const have = new Set(goals.map((g) => g.title.toLowerCase()));

  let added = 0;
  let position = goals.length;
  for (const seed of template.goals) {
    if (have.has(seed.title.toLowerCase())) continue;
    const { data: goal, error: goalError } = await supabase
      .from("plan_goals")
      .insert({
        year,
        title: seed.title,
        emoji: seed.emoji,
        notes: seed.notes,
        target_value: seed.target ?? null,
        unit: seed.target ? (seed.unit ?? null) : null,
        start_month: seed.start,
        end_month: seed.end,
        position: position++,
      })
      .select("id, title")
      .single();
    if (goalError) return { ok: false, error: goalError.message };
    goals.push(goal);
    added++;
    const items = Object.entries(seed.months).flatMap(([m, list]) =>
      list.map((entry, i) => {
        const [title, target] = typeof entry === "string" ? [entry, null] : entry;
        return {
          goal_id: goal.id,
          level: "month",
          period: `${year}-${pad(Number(m))}`,
          title,
          target_value: target,
          position: i,
        };
      }),
    );
    if (items.length) {
      const { error: itemError } = await supabase.from("plan_items").insert(items);
      if (itemError) return { ok: false, error: itemError.message };
    }
  }

  // Link branches to goal ids (only possible once plan_maps exists)
  const current = await load(supabase, year);
  if ("error" in current) return { ok: true, added, linked: 0, mapSaved: false };
  const tree = structuredClone(treeValue(current.data, template));
  let linked = 0;
  walk(tree, (n) => {
    if (n.goalId && goals.some((g) => g.id === n.goalId)) return;
    const g = resolveGoal({ ...n, goalId: undefined }, goals);
    if (g) {
      n.goalId = g.id;
      linked++;
    }
  });
  const saved = await store(supabase, year, { ...current.data, [TREE_KEY]: tree });
  return { ok: true, added, linked, mapSaved: saved.ok };
}

// What the map says for one month: used by Home and the assistant
export function monthFocus(tree: MapNode, budget: Budget, month: number) {
  const row = budget.rows[month - 1];
  const roadmap = findNode(tree, "career.roadmap");
  const step = roadmap?.children?.find((c) => {
    const when = (c.lines?.[0] ?? "").replace(/^\*\*/, "");
    return monthInRange(when, month);
  });
  return { month: MONTHS[month - 1], row, step: step ?? null };
}

// "Jan 10 – Feb (7 weeks)", "May – Oct", "Every day, from January" → is month inside?
function monthInRange(text: string, month: number) {
  const found = [...text.matchAll(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\b(?:\s+(\d{4}))?/g)];
  if (!found.length) return false;
  const idx = (m: string) => MONTHS.indexOf(m.slice(0, 3)) + 1;
  const first = idx(found[0][1]);
  const lastMatch = found[found.length - 1];
  // A range that runs into next year ends at December
  const last = lastMatch[2] && found[0][2] && lastMatch[2] !== found[0][2] ? 12 : idx(lastMatch[1]);
  if (/from/i.test(text)) return month >= first;
  return month >= first && month <= Math.max(first, last);
}
