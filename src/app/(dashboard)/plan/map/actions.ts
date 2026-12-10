"use server";

import { revalidatePath } from "next/cache";
import type { MapNode, TreeEdit } from "@/lib/plan-map";
import { editTree, resetPart, saveValue, setupGoals } from "@/lib/plan-map-store";
import { createClient } from "@/lib/supabase/server";

async function authedClient() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) throw new Error("Not signed in.");
  return supabase;
}

function refresh() {
  revalidatePath("/plan", "layout");
  revalidatePath("/");
}

export async function saveMapValue(year: number, key: string, value: unknown) {
  const result = await saveValue(await authedClient(), Number(year), String(key), value);
  if (result.ok) refresh();
  return result;
}

export async function editMap(
  year: number,
  edits: TreeEdit[],
): Promise<{ ok: true; tree: MapNode } | { ok: false; error: string }> {
  if (!Array.isArray(edits) || edits.length === 0 || edits.length > 50)
    return { ok: false, error: "Nothing to change." };
  const result = await editTree(await authedClient(), Number(year), edits);
  if (result.ok) refresh();
  return result;
}

export async function resetMapPart(year: number, part: "tree" | "budget" | "routines") {
  if (!["tree", "budget", "routines"].includes(part)) return { ok: false as const, error: "Unknown part." };
  const result = await resetPart(await authedClient(), Number(year), part);
  if (result.ok) refresh();
  return result;
}

export async function setupYearPlan(year: number) {
  const result = await setupGoals(await authedClient(), Number(year));
  if (result.ok) {
    refresh();
    revalidatePath("/daily");
  }
  return result;
}
