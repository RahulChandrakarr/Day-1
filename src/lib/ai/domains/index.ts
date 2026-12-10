import "server-only";
import type { ToolSet } from "ai";
import { getChatSummaries } from "@/lib/ai/chat-memory";
import { getMemories } from "@/lib/assistant-memory";
import { addDays, todayISO } from "@/lib/finance";
import { MOODS } from "@/lib/journal";
import { getJournalEntry } from "@/lib/journal-queries";
import { todayCard } from "../snapshot";
import type { Supabase } from "../types";
import { safe, type Domain, type ToolContext } from "./common";
import { daily } from "./daily";
import { documents } from "./documents";
import { finance, financeBriefingContext, financeSnapshot } from "./finance";
import { health } from "./health";
import { learn, learnBriefingContext } from "./learn";
import { plan } from "./plan";
import { budgetValue } from "@/lib/plan-map";
import { getPlanMap } from "@/lib/plan-map-queries";
import { monthFocus } from "@/lib/plan-map-store";
import { reports } from "./reports";
import { settings } from "./settings";
import { sharedLabels, sharedTools } from "./shared";
import { jobs } from "./jobs";
import { watch } from "./watch";
import { world } from "./world";

export const SECTIONS = {
  daily,
  plan,
  health,
  finance,
  learn,
  documents,
  reports,
  settings,
  world,
  jobs,
  watch,
} satisfies Record<string, Domain>;

export type Section = keyof typeof SECTIONS;
export const SECTION_NAMES = Object.keys(SECTIONS) as [Section, ...Section[]];

// The section agent: tools and prompts of the chosen sections, plus shared ones.
export function buildAgent(ctx: ToolContext, sections: Section[], { sql }: { sql: boolean }) {
  const tools: ToolSet = { ...sharedTools(ctx, { sql }) };
  const labels: Record<string, string> = { ...sharedLabels };
  const prompts: string[] = [];
  for (const name of sections) {
    const domain = SECTIONS[name];
    Object.assign(tools, domain.tools(ctx));
    Object.assign(labels, domain.labels);
    prompts.push(domain.prompt);
  }
  return { tools: safe(tools), labels, prompts };
}

export { financeSnapshot };

// Everything the morning check-in talks about: today, how yesterday went, and money.
export async function buildBriefingContext(supabase: Supabase) {
  const today = todayISO();
  const [card, yesterday, finance, memories, chats, learning, yearMap] = await Promise.all([
    todayCard(today),
    getJournalEntry(addDays(today, -1)),
    financeBriefingContext(supabase),
    getMemories(supabase, 20).catch(() => []),
    getChatSummaries(supabase, 6).catch(() => []),
    learnBriefingContext(supabase, today).catch(() => null),
    getPlanMap(Math.max(Number(today.slice(0, 4)), 2027)).catch(() => null),
  ]);
  const { entry } = yesterday;
  let yearPlan = null;
  if (yearMap?.tree.children?.length) {
    const started = yearMap.template.year <= Number(today.slice(0, 4));
    const focus = monthFocus(yearMap.tree, budgetValue(yearMap.data, yearMap.template), started ? Number(today.slice(5, 7)) : 1);
    yearPlan = {
      year: yearMap.template.year,
      started,
      month: focus.month,
      roadmapStep: focus.step?.title ?? null,
      moneyPlan: { income: focus.row.inc, spend: focus.row.needs + focus.row.wants + focus.row.emi, save: focus.row.save, debtRepay: focus.row.debt, focus: focus.row.focus },
    };
  }
  return {
    today: card,
    yesterday: yesterday.exists
      ? {
          mood: MOODS.find((m) => m.value === entry.mood)?.label ?? null,
          notes: entry.notes.slice(0, 300),
          wins: entry.wins.slice(0, 200),
          plannedForToday: entry.tomorrow.slice(0, 300),
        }
      : { journalWritten: false },
    finance,
    yearPlan,
    known: memories.map(({ label, value }) => ({ label, value })),
    recentChats: chats.map(({ title, summary }) => ({
      title,
      summary: summary.slice(0, 400),
    })),
    ...(learning ? { learning } : {}),
  };
}
