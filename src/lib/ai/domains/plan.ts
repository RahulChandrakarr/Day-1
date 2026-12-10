import "server-only";
import { tool } from "ai";
import { z } from "zod";
import {
  addItem,
  deleteGoal,
  deleteItem,
  deleteNote,
  logProgress,
  saveGoal,
  saveNote,
  splitGoalByMonth,
  splitMonthByWeek,
  updateItem,
} from "@/app/(dashboard)/plan/actions";
import { getNotes, getPlanDay, getPlanYear } from "@/lib/plan-queries";
import {
  BUDGET_KEY,
  budgetMonths,
  budgetSummary,
  budgetValue,
  findBranch,
  listKey,
  outline,
  routineKey,
  slotKey,
  type TreeEdit,
} from "@/lib/plan-map";
import { getMapGoals, getMapLiveSafe, getPlanMap } from "@/lib/plan-map-queries";
import { editTree, monthFocus, saveValue, setupGoals } from "@/lib/plan-map-store";
import {
  goalActiveIn,
  goalElapsed,
  goalProgress,
  itemsIn,
  MONTH_NAMES,
  periodTarget,
  weekOfMonth,
  weekRange,
  type PlanGoal,
} from "@/lib/plans";
import {
  changed,
  confirmedInput,
  dateInput,
  failed,
  idInput,
  monthInput,
  NEEDS_CONFIRMATION,
  pick,
  type Domain,
} from "./common";

const pct = (ratio: number | null) => (ratio === null ? null : Math.round(ratio * 100));

async function findGoal(query: string, year: number) {
  const { goals } = await getPlanYear(year);
  return pick(goals, query, (g) => g.title);
}

// Periods: month YYYY-MM, week YYYY-MM-wN, day YYYY-MM-DD
const periodInput = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])(-w[1-4]|-\d{2})?$/)
  .describe("YYYY-MM for a month task, YYYY-MM-wN (N=1..4) for a week task, YYYY-MM-DD for a day task");

const levelOf = (period: string) =>
  /-w[1-4]$/.test(period) ? "week" : period.length === 10 ? "day" : "month";

function goalShape(goal: PlanGoal) {
  return {
    id: goal.id,
    title: goal.title,
    emoji: goal.emoji,
    months: `${MONTH_NAMES[goal.start_month - 1]}–${MONTH_NAMES[goal.end_month - 1]} ${goal.year}`,
    target: goal.target_value,
    unit: goal.unit,
    notes: goal.notes || null,
  };
}

export const plan: Domain = {
  labels: {
    get_plan: "Opening your plan…",
    search_notes: "Searching your notes…",
    create_goal: "Adding the goal…",
    add_plan_task: "Adding to your plan…",
    update_plan_task: "Updating your plan…",
    log_goal_progress: "Logging your progress…",
    split_goal: "Splitting the goal…",
    save_note: "Saving the note…",
    delete_goal: "Removing the goal…",
    delete_plan_task: "Removing the task…",
    delete_note: "Removing the note…",
    get_life_map: "Reading your plan map…",
    update_life_map: "Updating your plan map…",
    setup_year_goals: "Setting up your year goals…",
  },
  prompt: `PLAN (goals → month → week → day tasks, and notes)
- Yearly goals run between a start and end month and may have a number target (e.g. ₹2,00,000 saved, 12 books). Progress follows logged amounts when there's a target, otherwise ticked tasks.
- Plan weeks are fixed chunks of the month: w1 = days 1–7, w2 = 8–14, w3 = 15–21, w4 = 22–end. Today's plan week is given in get_plan output.
- Task periods: YYYY-MM (month), YYYY-MM-wN (week), YYYY-MM-DD (day). "Today's plan" = day tasks for today.
- Goals can be named by title; task ids come from get_plan. Use split_goal to spread a target across months or a month across its 4 weeks.
- "behind" means progress is below the share of time elapsed.
- When they ask you to write notes, a study prompt, revision material, a syllabus, or a plan: search_notes and get_plan first. If it isn't there, generate the content (don't wait for them to dictate it) and save it with save_note and/or add_plan_task / create_goal. Confirm what you saved.
- PLAN MAP (Plan → Map, /plan/map): the year's mind map, the main source for their whole year plan (2027: Career roadmap → job switch Jan–Apr → MNC prep May–Oct → apply Nov; College; Finance = main focus, with the month-by-month money plan (50/30/20), side income, savings, debts & dues, emergency fund; Health & lifestyle with weekday/weekend routine, books, trips, gadgets, habits). Read it with get_life_map before answering about their year plan, roadmap, routine, money plan or what to focus on this month. Change it with update_life_map: rename/add/remove/move branches, edit card lines, fill names (books, trips, phone…), edit routine rows, change money-plan months. The map, Plan goals, Home and Finance share this data, so one change shows everywhere. Branches link to Plan goals; setup_year_goals adds the map's goals with month milestones.
- Exam dates they mention are lasting facts: remember_fact, then add a plan task or note for each exam. If they say they already told you, search_past_chats and search_notes before asking again.`,
  tools: (ctx) => ({
    get_plan: tool({
      description:
        "The plan for a year, month, week or day: goals with progress %, amount vs target for the period, and the tasks in that period (with ids).",
      inputSchema: z.object({
        scope: z.enum(["year", "month", "week", "day"]),
        year: z.number().int().min(2000).max(2200).optional(),
        month: monthInput.optional(),
        week: z.number().int().min(1).max(4).optional().describe("Plan week 1-4 of the month"),
        date: dateInput.optional(),
      }),
      execute: async ({ scope, year, month, week, date }) => {
        const day = date ?? ctx.today;
        const m = month ?? day.slice(0, 7);
        const y = year ?? Number(m.slice(0, 4));
        if (scope === "day") {
          const { items, goals } = await getPlanDay(day);
          const name = new Map(goals.map((g) => [g.id, `${g.emoji} ${g.title}`]));
          return {
            date: day,
            tasks: items.map((i) => ({
              id: i.id,
              title: i.title,
              goal: name.get(i.goal_id),
              done: i.done,
              target: i.target_value,
            })),
          };
        }
        const { goals: all, items, logs } = await getPlanYear(y);
        const w = scope === "week" ? (week ?? weekOfMonth(day)) : undefined;
        const periodScope =
          scope === "year" ? {} : scope === "month" ? { month: m } : { month: m, week: w };
        const goals = scope === "year" ? all : all.filter((g) => goalActiveIn(g, m));
        return {
          scope,
          period:
            scope === "year" ? String(y) : scope === "month" ? m : { month: m, week: w, ...weekRange(m, w!) },
          todayPlanWeek: { month: ctx.today.slice(0, 7), week: weekOfMonth(ctx.today) },
          goals: goals.map((goal) => {
            const progress = goalProgress(goal, items, logs, periodScope);
            const tasks = itemsIn(
              items.filter((i) => i.goal_id === goal.id),
              periodScope,
            );
            const elapsed = scope === "year" ? goalElapsed(goal, ctx.today) : null;
            return {
              ...goalShape(goal),
              progressPct: pct(progress.ratio),
              amountLogged: progress.amount,
              targetForPeriod: periodTarget(goal, items, periodScope),
              tasksDone: progress.done,
              tasksTotal: progress.total,
              timeElapsedPct: elapsed === null ? null : pct(elapsed),
              behind:
                elapsed !== null && progress.ratio !== null && progress.ratio + 0.05 < elapsed,
              tasks: tasks.slice(0, 40).map((i) => ({
                id: i.id,
                title: i.title,
                period: i.period,
                done: i.done,
                target: i.target_value,
              })),
            };
          }),
        };
      },
    }),

    search_notes: tool({
      description: "The user's notes (Plan → Notes), optionally filtered by words in the title or body.",
      inputSchema: z.object({ query: z.string().max(80).optional() }),
      execute: async ({ query }) => {
        const q = query?.toLowerCase();
        const notes = (await getNotes()).filter(
          (n) => !q || n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q),
        );
        return {
          count: notes.length,
          notes: notes.slice(0, 20).map((n) => ({
            id: n.id,
            title: n.title,
            body: n.body.slice(0, 1500),
            pinned: n.pinned,
            updated: n.updated_at.slice(0, 10),
          })),
        };
      },
    }),

    create_goal: tool({
      description: "Create a yearly goal (optionally with a number target and a month range).",
      inputSchema: z.object({
        title: z.string().min(1).max(80),
        year: z.number().int().min(2000).max(2200),
        emoji: z.string().max(8).optional(),
        target: z.number().positive().optional(),
        unit: z.string().max(20).optional().describe("e.g. ₹, books, km"),
        startMonth: z.number().int().min(1).max(12).default(1),
        endMonth: z.number().int().min(1).max(12).default(12),
        notes: z.string().max(2000).optional(),
      }),
      execute: async (input) => {
        const result = await saveGoal({
          year: input.year,
          title: input.title,
          emoji: input.emoji,
          notes: input.notes,
          target_value: input.target ?? null,
          unit: input.unit ?? null,
          start_month: input.startMonth,
          end_month: input.endMonth,
        });
        if (!result.ok) return failed(result.error);
        return changed(ctx, `Created goal "${input.title}" (${MONTH_NAMES[input.startMonth - 1]}–${MONTH_NAMES[input.endMonth - 1]} ${input.year}).`, {
          goalId: result.id,
        });
      },
    }),

    add_plan_task: tool({
      description: "Add tasks under a goal for a month, plan week or day.",
      inputSchema: z.object({
        goal: z.string().min(1).describe("Goal title or id"),
        period: periodInput,
        titles: z.array(z.string().min(1).max(200)).min(1).max(20),
        target: z.number().positive().optional().describe("Optional number for the task, in the goal's unit"),
      }),
      execute: async ({ goal, period, titles, target }) => {
        const found = await findGoal(goal, Number(period.slice(0, 4)));
        if ("error" in found) return failed(found.error);
        const level = levelOf(period);
        for (const title of titles) {
          const result = await addItem({
            goalId: found.item.id,
            level,
            period,
            title,
            target_value: target ?? null,
          });
          if (!result.ok) return failed(result.error);
        }
        return changed(ctx, `Added to "${found.item.title}" for ${period}: ${titles.join("; ")}`);
      },
    }),

    update_plan_task: tool({
      description: "Tick, untick, rename or change the target of a plan task (id from get_plan).",
      inputSchema: z.object({
        id: idInput,
        done: z.boolean().optional(),
        title: z.string().min(1).max(200).optional(),
        target: z.number().positive().nullable().optional(),
      }),
      execute: async ({ id, done, title, target }) => {
        const result = await updateItem(id, { done, title, target_value: target });
        if (!result.ok) return failed(result.error);
        return changed(ctx, `Task updated${done !== undefined ? (done ? " (done)" : " (not done)") : ""}.`);
      },
    }),

    log_goal_progress: tool({
      description: "Log an amount toward a goal's number target (e.g. saved ₹5,000, read 2 books).",
      inputSchema: z.object({
        goal: z.string().min(1),
        amount: z.number(),
        date: dateInput,
        note: z.string().max(200).optional(),
      }),
      execute: async ({ goal, amount, date, note }) => {
        const found = await findGoal(goal, Number(date.slice(0, 4)));
        if ("error" in found) return failed(found.error);
        if (!found.item.target_value) return failed(`"${found.item.title}" has no number target; tick its tasks instead.`);
        const result = await logProgress({ goalId: found.item.id, amount, date, note });
        if (!result.ok) return failed(result.error);
        return changed(ctx, `Logged ${amount} ${found.item.unit ?? ""} toward "${found.item.title}" on ${date}.`);
      },
    }),

    split_goal: tool({
      description:
        "Auto-split a goal: 'months' spreads the target (or creates monthly milestones) from a month onward; 'weeks' splits one month into its 4 plan weeks.",
      inputSchema: z.object({
        goal: z.string().min(1),
        mode: z.enum(["months", "weeks"]),
        month: monthInput.describe("For 'months': first month to split from. For 'weeks': the month to split."),
      }),
      execute: async ({ goal, mode, month }) => {
        const found = await findGoal(goal, Number(month.slice(0, 4)));
        if ("error" in found) return failed(found.error);
        const result =
          mode === "months"
            ? await splitGoalByMonth(found.item.id, month)
            : await splitMonthByWeek(found.item.id, month);
        if (!result.ok) return failed(result.error);
        return changed(ctx, `Split "${found.item.title}" into ${mode === "months" ? `months from ${month}` : `4 weeks of ${month}`}.`);
      },
    }),

    save_note: tool({
      description:
        "Create a note, or update one by id (from search_notes). Use this to write study notes, exam notes, a study prompt, a synopsis, or any note they asked you to generate — write the full body yourself, don't wait for them to dictate it.",
      inputSchema: z.object({
        id: idInput.optional(),
        title: z.string().max(120).default(""),
        body: z.string().max(50000).default(""),
        pinned: z.boolean().optional(),
      }),
      execute: async ({ id, title, body, pinned }) => {
        const result = await saveNote({ id, title, body, pinned });
        if (!result.ok) return failed(result.error);
        return changed(ctx, `${id ? "Updated" : "Saved"} note${title ? ` "${title}"` : ""}.`, { noteId: result.id });
      },
    }),

    delete_goal: tool({
      description: "Delete a goal with all its tasks and progress. Confirm with the user first.",
      inputSchema: z.object({
        goal: z.string().min(1),
        year: z.number().int().min(2000).max(2200),
        confirmed: confirmedInput,
      }),
      execute: async ({ goal, year, confirmed }) => {
        const found = await findGoal(goal, year);
        if ("error" in found) return failed(found.error);
        if (!confirmed) return { ...NEEDS_CONFIRMATION, wouldDelete: found.item.title };
        const result = await deleteGoal(found.item.id);
        if (!result.ok) return failed(result.error);
        return changed(ctx, `Deleted goal "${found.item.title}".`);
      },
    }),

    delete_plan_task: tool({
      description: "Delete a plan task by id. Confirm with the user first.",
      inputSchema: z.object({ id: idInput, title: z.string().optional(), confirmed: confirmedInput }),
      execute: async ({ id, title, confirmed }) => {
        if (!confirmed) return { ...NEEDS_CONFIRMATION, wouldDelete: title ?? id };
        const result = await deleteItem(id);
        if (!result.ok) return failed(result.error);
        return changed(ctx, `Deleted task${title ? ` "${title}"` : ""}.`);
      },
    }),

    delete_note: tool({
      description: "Delete a note by id. Confirm with the user first.",
      inputSchema: z.object({ id: idInput, title: z.string().optional(), confirmed: confirmedInput }),
      execute: async ({ id, title, confirmed }) => {
        if (!confirmed) return { ...NEEDS_CONFIRMATION, wouldDelete: title ?? id };
        const result = await deleteNote(id);
        if (!result.ok) return failed(result.error);
        return changed(ctx, `Deleted note${title ? ` "${title}"` : ""}.`);
      },
    }),
    get_life_map: tool({
      description:
        "Read the year plan map (Plan → Map): branches with ids, card lines, typed names, routine, the 12-month money plan with 50/30/20 shares, linked goals with progress, what this month's focus is, and live Finance numbers (debt owed, EMIs, bank, actual income/spend). Give a branch (id or title, e.g. 'MNC preparation', 'Finance', 'Weekday routine') to read deeper topics.",
      inputSchema: z.object({
        year: z.number().int().optional().describe("Defaults to the plan year (2027, or this year if later)"),
        branch: z.string().optional().describe("Branch id or title to read in full; omit for the overview"),
      }),
      execute: async ({ year, branch }) => {
        const y = year ?? Math.max(Number(ctx.today.slice(0, 4)), 2027);
        const [map, { goals }, live] = await Promise.all([getPlanMap(y), getMapGoals(y), getMapLiveSafe(y, ctx.today)]);
        const node = branch ? findBranch(map.tree, branch) : map.tree;
        if (!node) return failed(`No branch called "${branch}" on the ${y} map.`);
        const titles = new Map(goals.map((g) => [g.id, g.title]));
        const budget = budgetValue(map.data, map.template);
        const months = budgetMonths(budget);
        const month = y === Number(ctx.today.slice(0, 4)) ? Number(ctx.today.slice(5, 7)) : 1;
        const focus = monthFocus(map.tree, budget, month);
        return {
          year: y,
          saved: map.saved,
          canSave: map.available,
          ...(map.available ? {} : { note: "Edits can't be saved until migration 0044 (plan_maps) is applied." }),
          map: outline(node, map.template, map.data, branch ? 8 : 3, titles),
          ...(branch ? {} : { deeperTopics: "Branches marked with children were cut at depth 3; call again with branch for more." }),
          focusThisMonth: {
            month: focus.month,
            roadmapStep: focus.step ? { title: focus.step.title, lines: focus.step.lines } : null,
            moneyPlan: { ...focus.row, leftOver: months[month - 1].left, savingsTotal: months[month - 1].pot, debtLeft: months[month - 1].debt },
          },
          moneySummary: budgetSummary(budget),
          goals: goals.map((g) => ({ title: g.title, progress: pct(g.ratio), amount: g.amount, target: g.target, unit: g.unit })),
          liveFinance: live
            ? {
                oweNow: live.owe,
                oweTo: live.oweTo,
                emiPerMonth: live.emiMonthly,
                emiLeft: live.emiLeft,
                bankNow: live.bank,
                actualThisMonth: live.actual[month - 1],
              }
            : null,
        };
      },
    }),
    update_life_map: tool({
      description:
        "Change the year plan map. Branch edits: update (title, lines, note, tentative), add (a new sub-branch under parent), move (up/down), reparent (move into another branch), remove (needs confirmed). Values: slots (book/trip/phone… names, key from get_life_map like 'life.book3'), lists (e.g. 'products.web'), a routine day's rows, or money-plan months. Lines starting with ** are bold.",
      inputSchema: z.object({
        year: z.number().int().optional(),
        edits: z
          .array(
            z.object({
              op: z.enum(["update", "add", "remove", "move", "reparent"]),
              branch: z.string().optional().describe("Branch id or title to change (update/remove/move/reparent)"),
              parent: z.string().optional().describe("Parent branch id or title (add/reparent)"),
              title: z.string().optional(),
              lines: z.array(z.string()).optional().describe("Replaces the card's lines"),
              note: z.string().optional(),
              tentative: z.boolean().optional(),
              dir: z.enum(["up", "down"]).optional(),
            }),
          )
          .optional(),
        slots: z.array(z.object({ key: z.string(), value: z.string() })).optional(),
        lists: z.array(z.object({ key: z.string(), items: z.array(z.string()) })).optional(),
        routine: z
          .object({
            day: z.enum(["weekday", "saturday", "sunday"]),
            rows: z.array(z.tuple([z.string().describe("HH:MM, 24h"), z.string()])),
          })
          .optional()
          .describe("Replaces that day's whole routine"),
        budget_months: z
          .array(
            z.object({
              month: z.number().int().min(1).max(12),
              inc: z.number().optional(),
              needs: z.number().optional(),
              wants: z.number().optional(),
              emi: z.number().optional(),
              debt: z.number().optional().describe("Debt repayment that month"),
              one: z.number().optional().describe("Fee / one-off paid from savings"),
              save: z.number().optional(),
              focus: z.string().optional(),
            }),
          )
          .optional(),
        start_debt: z.number().optional(),
        start_savings: z.number().optional(),
        confirmed: confirmedInput,
      }),
      execute: async (input) => {
        const y = input.year ?? Math.max(Number(ctx.today.slice(0, 4)), 2027);
        const map = await getPlanMap(y);
        if (!map.available) return failed("The plan map can't save yet: migration 0044 (plan_maps) needs to be applied first.");
        const done: string[] = [];

        if (input.edits?.length) {
          const resolve = (q?: string) => (q ? findBranch(map.tree, q) : null);
          const edits: TreeEdit[] = [];
          for (const e of input.edits) {
            const node = resolve(e.branch);
            const parent = resolve(e.parent);
            if (e.op === "add") {
              if (!parent || !e.title) return failed(`To add, give parent (found: ${parent?.title ?? "none"}) and title.`);
              edits.push({ op: "add", parentId: parent.id, title: e.title, lines: e.lines });
              done.push(`added "${e.title}" under ${parent.title}`);
              continue;
            }
            if (!node) return failed(`No branch called "${e.branch}" on the map.`);
            if (e.op === "remove") {
              if (!input.confirmed) return { ...NEEDS_CONFIRMATION, wouldRemove: node.title };
              edits.push({ op: "remove", id: node.id });
              done.push(`removed "${node.title}"`);
            } else if (e.op === "move") {
              edits.push({ op: "move", id: node.id, dir: e.dir ?? "up" });
              done.push(`moved "${node.title}" ${e.dir ?? "up"}`);
            } else if (e.op === "reparent") {
              if (!parent) return failed(`No branch called "${e.parent}" to move into.`);
              edits.push({ op: "reparent", id: node.id, parentId: parent.id });
              done.push(`moved "${node.title}" into ${parent.title}`);
            } else {
              edits.push({
                op: "update",
                id: node.id,
                patch: { title: e.title, lines: e.lines, note: e.note, tentative: e.tentative },
              });
              done.push(`updated "${node.title}"`);
            }
          }
          const r = await editTree(ctx.supabase, y, edits);
          if (!r.ok) return failed(r.error);
        }

        for (const s of input.slots ?? []) {
          const r = await saveValue(ctx.supabase, y, slotKey(s.key.replace(/^slot:/, "")), s.value);
          if (!r.ok) return failed(r.error);
          done.push(`set ${s.key} to "${s.value}"`);
        }
        for (const l of input.lists ?? []) {
          const r = await saveValue(ctx.supabase, y, listKey(l.key.replace(/^list:/, "")), l.items);
          if (!r.ok) return failed(r.error);
          done.push(`set list ${l.key}`);
        }
        if (input.routine) {
          const r = await saveValue(ctx.supabase, y, routineKey(input.routine.day), input.routine.rows);
          if (!r.ok) return failed(r.error);
          done.push(`updated the ${input.routine.day} routine`);
        }
        if (input.budget_months?.length || input.start_debt !== undefined || input.start_savings !== undefined) {
          const fresh = await getPlanMap(y);
          const b = budgetValue(fresh.data, fresh.template);
          if (input.start_debt !== undefined) b.startDebt = input.start_debt;
          if (input.start_savings !== undefined) b.startSave = input.start_savings;
          for (const m of input.budget_months ?? []) {
            const { month, ...patch } = m;
            b.rows[month - 1] = { ...b.rows[month - 1], ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) };
          }
          const r = await saveValue(ctx.supabase, y, BUDGET_KEY, b);
          if (!r.ok) return failed(r.error);
          const s = budgetSummary(b);
          done.push(`updated the money plan (savings by Dec ${s.endSavings}${s.debtFree ? `, debt-free in ${s.debtFree}` : ""}${s.redMonths.length ? `, over budget in ${s.redMonths.join(", ")}` : ""})`);
        }
        if (!done.length) return failed("Nothing to change.");
        return changed(ctx, `Plan map ${y}: ${done.join("; ")}.`);
      },
    }),
    setup_year_goals: tool({
      description:
        "Add the plan map's year goals to Plan (each with month milestones, e.g. job switch Jan–Apr, MNC prep May–Oct 150 problems, clear ₹40k debt, emergency fund) and link map branches to them. Skips goals that already exist.",
      inputSchema: z.object({ year: z.number().int().optional() }),
      execute: async ({ year }) => {
        const y = year ?? Math.max(Number(ctx.today.slice(0, 4)), 2027);
        const r = await setupGoals(ctx.supabase, y);
        if (!r.ok) return failed(r.error);
        return changed(ctx, `Added ${r.added} goals for ${y}${r.linked ? ` and linked ${r.linked} map branches` : ""}.`);
      },
    }),
  }),
};
