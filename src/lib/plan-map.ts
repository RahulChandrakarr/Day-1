// The year plan map (Plan → Map): a mind map of every area of life for a year.
// Shape comes from a template; the user's typed values live in plan_maps.data.
// Safe for server and client.

export type Tone = "career" | "finance" | "college" | "life" | "pink" | "teal" | "purple" | "clay";

export type Widget =
  // A few named blanks, e.g. books per month, trips, phone model
  | { kind: "slots"; slots: { key: string; label?: string; placeholder: string }[] }
  // A list the user grows and shrinks, e.g. their web products
  | { kind: "list"; key: string; placeholder: string; start: number }
  // A day's routine: time + activity rows
  | { kind: "routine"; key: RoutineKey }
  // The month-by-month money plan
  | { kind: "budget" };

export type MapNode = {
  id: string;
  title: string;
  // Card lines; a line starting with ** is bold
  lines?: string[];
  // Longer explanation shown when the branch is opened
  note?: string;
  tone?: Tone;
  side?: "left" | "right";
  // Still open / only if it works out: drawn dashed
  tentative?: boolean;
  // Folded on first view
  closed?: boolean;
  widget?: Widget;
  // The Plan goal this branch tracks (Plan → Year): its id once linked,
  // its title before the goals exist
  goalId?: string;
  goal?: string;
  // Live numbers from elsewhere in the app
  live?: LiveKey;
  children?: MapNode[];
};

export type LiveKey = "debts" | "bank" | "budget";
export const LIVE_KEYS: LiveKey[] = ["debts", "bank", "budget"];

export type RoutineKey = "weekday" | "saturday" | "sunday";
export type RoutineRow = [time: string, activity: string];

export type BudgetRow = {
  inc: number;
  needs: number;
  wants: number;
  emi: number;
  debt: number;
  one: number; // fee or one-off, paid from savings
  save: number;
  focus: string;
};
export type Budget = { startDebt: number; startSave: number; rows: BudgetRow[] };

export type GoalSeed = {
  title: string;
  emoji: string;
  start: number; // month 1-12
  end: number;
  notes: string;
  target?: number;
  unit?: string;
  // Month milestones: month number → titles (or [title, target])
  months: Record<number, (string | [string, number])[]>;
};

export type PlanTemplate = {
  id: string;
  year: number;
  root: MapNode;
  goals: GoalSeed[];
  routines: Record<RoutineKey, RoutineRow[]>;
  activities: string[];
  budget: Budget;
};

export type MapData = Record<string, unknown>;

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// ---------------------------------------------------------------------------
// Tree helpers
// ---------------------------------------------------------------------------
export function walk(node: MapNode, visit: (n: MapNode, depth: number, parent: MapNode | null) => void, depth = 0, parent: MapNode | null = null) {
  visit(node, depth, parent);
  for (const child of node.children ?? []) walk(child, visit, depth + 1, node);
}

export function findNode(root: MapNode, id: string): MapNode | null {
  let found: MapNode | null = null;
  walk(root, (n) => {
    if (!found && n.id === id) found = n;
  });
  return found;
}

// Finds a branch by id or by (part of) its title
export function findBranch(root: MapNode, query: string): MapNode | null {
  const q = query.toLowerCase().trim();
  let exact: MapNode | null = null;
  let partial: MapNode | null = null;
  walk(root, (n) => {
    const t = n.title.toLowerCase();
    if (!exact && (n.id === query || t === q)) exact = n;
    if (!partial && t.includes(q)) partial = n;
  });
  return exact ?? partial;
}

export const countDescendants = (node: MapNode): number =>
  (node.children ?? []).reduce((sum, c) => sum + 1 + countDescendants(c), 0);

// Tone inherited from the nearest branch that sets one
export function toneMap(root: MapNode) {
  const tones = new Map<string, Tone>();
  const visit = (n: MapNode, inherited: Tone) => {
    const tone = n.tone ?? inherited;
    tones.set(n.id, tone);
    for (const c of n.children ?? []) visit(c, tone);
  };
  visit(root, "career");
  return tones;
}

export const cleanLine = (line: string) => line.replace(/^\*\*/, "");

// ---------------------------------------------------------------------------
// The editable tree. Saved under data.tree; the template until first edit.
// Every change goes through these, on the page and from the assistant.
// ---------------------------------------------------------------------------
export const TREE_KEY = "tree";
export const MAX_NODES = 1500;

const validNode = (v: unknown): v is MapNode =>
  !!v && typeof v === "object" && typeof (v as MapNode).id === "string" && typeof (v as MapNode).title === "string";

export function treeValue(data: MapData, template: PlanTemplate): MapNode {
  const v = data[TREE_KEY];
  return validNode(v) ? (v as MapNode) : template.root;
}

export type NodePatch = Partial<
  Pick<MapNode, "title" | "lines" | "note" | "tentative" | "closed" | "goalId" | "goal" | "live" | "widget" | "side" | "tone">
>;

export const newNodeId = () => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function parentOf(root: MapNode, id: string): MapNode | null {
  let parent: MapNode | null = null;
  walk(root, (n, _d, p) => {
    if (n.id === id) parent = p;
  });
  return parent;
}

export type TreeEdit =
  | { op: "update"; id: string; patch: NodePatch }
  | { op: "add"; parentId: string; title: string; lines?: string[]; index?: number; id?: string }
  | { op: "remove"; id: string }
  | { op: "move"; id: string; dir: "up" | "down" }
  | { op: "reparent"; id: string; parentId: string };

// Applies one edit to a copy of the tree. Throws with a readable message.
export function applyEdit(tree: MapNode, edit: TreeEdit): MapNode {
  const root = structuredClone(tree);
  const target = (id: string) => {
    const n = findNode(root, id);
    if (!n) throw new Error("That branch is not on the map.");
    return n;
  };
  switch (edit.op) {
    case "update": {
      const n = target(edit.id);
      const p = edit.patch;
      if (p.title !== undefined) {
        const t = p.title.trim().slice(0, 120);
        if (!t) throw new Error("A branch needs a name.");
        n.title = t;
      }
      if (p.lines !== undefined) {
        const lines = p.lines.map((l) => l.slice(0, 200)).filter((l) => l.trim()).slice(0, 40);
        if (lines.length) n.lines = lines;
        else delete n.lines;
      }
      if (p.note !== undefined) {
        if (p.note.trim()) n.note = p.note.slice(0, 4000);
        else delete n.note;
      }
      for (const k of ["tentative", "closed"] as const)
        if (p[k] !== undefined) {
          if (p[k]) n[k] = true;
          else delete n[k];
        }
      for (const k of ["goalId", "goal", "live", "side", "tone"] as const)
        if (k in p) {
          const v = p[k];
          if (v) (n as Record<string, unknown>)[k] = v;
          else delete n[k];
        }
      if ("widget" in p) {
        if (p.widget) n.widget = p.widget;
        else delete n.widget;
      }
      if (n.id === root.id) delete n.side;
      break;
    }
    case "add": {
      const parent = target(edit.parentId);
      const title = edit.title.trim().slice(0, 120);
      if (!title) throw new Error("A branch needs a name.");
      let count = 0;
      walk(root, () => count++);
      if (count >= MAX_NODES) throw new Error("The map is full. Remove some branches first.");
      const node: MapNode = { id: edit.id && !findNode(root, edit.id) ? edit.id : newNodeId(), title };
      const lines = (edit.lines ?? []).map((l) => l.slice(0, 200)).filter((l) => l.trim());
      if (lines.length) node.lines = lines;
      // A new area off the centre goes on the lighter side
      if (parent.id === root.id) {
        const kids = parent.children ?? [];
        const left = kids.filter((k) => k.side === "left").length;
        const right = kids.filter((k) => k.side === "right").length;
        node.side = left <= right ? "left" : "right";
      }
      parent.children = parent.children ?? [];
      const at = edit.index === undefined ? parent.children.length : Math.max(0, Math.min(edit.index, parent.children.length));
      parent.children.splice(at, 0, node);
      delete parent.closed;
      break;
    }
    case "remove": {
      if (edit.id === root.id) throw new Error("The centre of the map can't be removed.");
      const parent = parentOf(root, edit.id);
      if (!parent?.children) throw new Error("That branch is not on the map.");
      parent.children = parent.children.filter((c) => c.id !== edit.id);
      if (!parent.children.length) delete parent.children;
      break;
    }
    case "move": {
      const parent = parentOf(root, edit.id);
      if (!parent?.children) throw new Error("That branch is not on the map.");
      const i = parent.children.findIndex((c) => c.id === edit.id);
      const j = edit.dir === "up" ? i - 1 : i + 1;
      if (j < 0 || j >= parent.children.length) break;
      [parent.children[i], parent.children[j]] = [parent.children[j], parent.children[i]];
      break;
    }
    case "reparent": {
      if (edit.id === root.id) throw new Error("The centre of the map can't move.");
      const node = target(edit.id);
      if (findNode(node, edit.parentId)) throw new Error("A branch can't go inside itself.");
      const newParent = target(edit.parentId);
      const old = parentOf(root, edit.id)!;
      old.children = old.children!.filter((c) => c.id !== edit.id);
      if (!old.children.length) delete old.children;
      if (newParent.id === root.id) node.side = node.side ?? "right";
      else delete node.side;
      newParent.children = [...(newParent.children ?? []), node];
      delete newParent.closed;
      break;
    }
  }
  return root;
}

// The Plan goal a branch tracks: by id once linked, else by its title
export function resolveGoal<G extends { id: string; title: string }>(node: MapNode, goals: G[]): G | null {
  if (node.goalId) {
    const byId = goals.find((g) => g.id === node.goalId);
    if (byId) return byId;
  }
  if (node.goal) {
    const t = node.goal.toLowerCase();
    return goals.find((g) => g.title.toLowerCase() === t) ?? null;
  }
  return null;
}

// Path of titles from the centre down to a branch
export function pathTo(root: MapNode, id: string): MapNode[] {
  const path: MapNode[] = [];
  const visit = (n: MapNode): boolean => {
    path.push(n);
    if (n.id === id) return true;
    for (const c of n.children ?? []) if (visit(c)) return true;
    path.pop();
    return false;
  };
  return visit(root) ? path : [];
}

// ---------------------------------------------------------------------------
// Values typed into the map
// ---------------------------------------------------------------------------
export const slotKey = (key: string) => `slot:${key}`;
export const listKey = (key: string) => `list:${key}`;
export const routineKey = (key: RoutineKey) => `routine:${key}`;
export const BUDGET_KEY = "budget";

export const ROUTINE_KEYS: RoutineKey[] = ["weekday", "saturday", "sunday"];
export const ROUTINE_NAMES: Record<RoutineKey, string> = {
  weekday: "Monday – Friday",
  saturday: "Saturday",
  sunday: "Sunday",
};

export function slotValue(data: MapData, key: string) {
  const v = data[slotKey(key)];
  return typeof v === "string" ? v : "";
}

export function listValue(data: MapData, key: string, start: number) {
  const v = data[listKey(key)];
  if (Array.isArray(v)) return v.map((x) => String(x ?? ""));
  return Array.from({ length: start }, () => "");
}

export function routineValue(data: MapData, template: PlanTemplate, key: RoutineKey): RoutineRow[] {
  const v = data[routineKey(key)];
  if (Array.isArray(v))
    return v
      .filter((r) => Array.isArray(r))
      .map((r) => [String(r[0] ?? ""), String(r[1] ?? "")] as RoutineRow);
  return template.routines[key].map((r) => [...r] as RoutineRow);
}

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

export function budgetValue(data: MapData, template: PlanTemplate): Budget {
  const v = data[BUDGET_KEY] as Partial<Budget> | undefined;
  if (!v || !Array.isArray(v.rows) || v.rows.length !== 12) return structuredClone(template.budget);
  return {
    startDebt: n(v.startDebt),
    startSave: n(v.startSave),
    rows: v.rows.map((r, i) => ({
      inc: n(r?.inc),
      needs: n(r?.needs),
      wants: n(r?.wants),
      emi: n(r?.emi),
      debt: n(r?.debt),
      one: n(r?.one),
      save: n(r?.save),
      focus: typeof r?.focus === "string" ? r.focus : template.budget.rows[i].focus,
    })),
  };
}

// Sorts times with anything after midnight (before 5 am) at the end of the day
export const routineMinutes = (time: string) => {
  if (!/^\d{1,2}:\d{2}$/.test(time)) return 9999;
  const [hour, m] = time.split(":").map(Number);
  const h = hour < 5 ? hour + 24 : hour;
  return h * 60 + m;
};

export function formatTime(time: string) {
  if (!/^\d{1,2}:\d{2}$/.test(time)) return time || "–";
  const [h, m] = time.split(":").map(Number);
  const suffix = h >= 12 && h < 24 ? "pm" : "am";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, "0")} ${suffix}`;
}

// ---------------------------------------------------------------------------
// Money plan maths
// ---------------------------------------------------------------------------
export type BudgetMonth = {
  left: number; // income minus everything planned; should be ≥ 0
  pot: number; // savings total after this month (fees come out of it)
  debt: number; // debt still owed after this month
  needsPct: number; // needs + EMI share of income
  wantsPct: number;
  savePct: number; // savings + debt repayment share
};

export function budgetMonths(budget: Budget): BudgetMonth[] {
  let pot = budget.startSave;
  let debt = budget.startDebt;
  return budget.rows.map((r) => {
    const left = r.inc - r.needs - r.wants - r.emi - r.debt - r.save;
    pot += r.save - r.one;
    debt = Math.max(0, debt - r.debt);
    const pct = (v: number) => (r.inc ? Math.round((v * 100) / r.inc) : 0);
    return {
      left,
      pot,
      debt,
      needsPct: pct(r.needs + r.emi),
      wantsPct: pct(r.wants),
      savePct: pct(r.save + r.debt),
    };
  });
}

// Six months of needs + wants
export const emergencyTarget = (budget: Budget) =>
  Math.round((budget.rows.reduce((s, r) => s + r.needs + r.wants, 0) / 12) * 6);

export function budgetSummary(budget: Budget) {
  const months = budgetMonths(budget);
  const debtFreeIndex = months.findIndex((m) => m.debt === 0);
  const redMonths = months.flatMap((m, i) => (m.left < 0 ? [MONTHS[i]] : []));
  return {
    endSavings: months[11].pot,
    debtFree: budget.startDebt > 0 && debtFreeIndex >= 0 ? MONTHS[debtFreeIndex] : null,
    redMonths,
    emergencyTarget: emergencyTarget(budget),
  };
}

export const rupees = (v: number) =>
  `${v < 0 ? "−" : ""}₹${Math.abs(Math.round(v)).toLocaleString("en-IN")}`;

// ---------------------------------------------------------------------------
// Plain-text outline (for the assistant and summaries)
// ---------------------------------------------------------------------------
export function outline(
  node: MapNode,
  template: PlanTemplate,
  data: MapData,
  maxDepth = 6,
  goalTitles: Map<string, string> = new Map(),
): string {
  const out: string[] = [];
  walk(node, (n, depth) => {
    if (depth > maxDepth) return;
    const pad = "  ".repeat(depth);
    const flags = [n.tentative ? "tentative" : "", n.goalId || n.goal ? `goal: ${(n.goalId && goalTitles.get(n.goalId)) || n.goal || "linked"}` : "",
      n.live ? `live: ${n.live}` : ""].filter(Boolean);
    out.push(`${pad}- ${n.title}${flags.length ? ` (${flags.join(", ")})` : ""} [id ${n.id}]`);
    for (const line of n.lines ?? []) out.push(`${pad}    · ${cleanLine(line)}`);
    const w = n.widget;
    if (w?.kind === "slots")
      for (const s of w.slots)
        out.push(`${pad}    · ${s.label ?? s.placeholder}: ${slotValue(data, s.key) || "(blank)"} [key slot:${s.key}]`);
    if (w?.kind === "list") {
      const items = listValue(data, w.key, w.start).filter((x) => x.trim());
      out.push(`${pad}    · items: ${items.length ? items.join(", ") : "(none named yet)"} [key list:${w.key}]`);
    }
    if (w?.kind === "routine")
      for (const [t, a] of routineValue(data, template, w.key))
        out.push(`${pad}    · ${formatTime(t)} ${a}`);
    if (w?.kind === "budget") {
      const b = budgetValue(data, template);
      const m = budgetMonths(b);
      b.rows.forEach((r, i) =>
        out.push(
          `${pad}    · ${MONTHS[i]}: income ${r.inc}, needs ${r.needs}, wants ${r.wants}, EMI ${r.emi}, debt repay ${r.debt}, fee ${r.one}, save ${r.save} → left ${m[i].left}, savings ${m[i].pot}, debt left ${m[i].debt}. Focus: ${r.focus}`,
        ),
      );
    }
  });
  return out.join("\n");
}
