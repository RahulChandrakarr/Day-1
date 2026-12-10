"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import Sheet from "@/components/ui/sheet";
import ProgressBar from "@/components/plan/progress-bar";
import { editMap, resetMapPart, saveMapValue, setupYearPlan } from "@/app/(dashboard)/plan/map/actions";
import {
  applyEdit,
  BUDGET_KEY,
  budgetSummary,
  budgetValue,
  cleanLine,
  findNode,
  formatTime,
  listKey,
  listValue,
  MONTHS,
  newNodeId,
  pathTo,
  resolveGoal,
  routineKey,
  routineValue,
  rupees,
  slotKey,
  slotValue,
  walk,
  type MapData,
  type MapNode,
  type PlanTemplate,
  type RoutineKey,
  type Tone,
  type TreeEdit,
} from "@/lib/plan-map";
import type { GoalBrief, MapLive } from "@/lib/plan-map-queries";
import { layoutMap, ROOT_SIZE, type Box } from "./layout";
import { BudgetEditor, ListEditor, RoutineEditor, SlotsEditor } from "./editors";

export const TONES: Record<Tone, string> = {
  career: "#5f8cc4",
  finance: "#c98d2a",
  college: "#8a72c0",
  life: "#c97a57",
  pink: "#c0709c",
  teal: "#4f9d9d",
  purple: "#8a72c0",
  clay: "#c97a57",
};

type Props = {
  year: number;
  initialTree: MapNode;
  initialData: MapData;
  template: Omit<PlanTemplate, "root">;
  goals: GoalBrief[];
  live: MapLive | null;
  available: boolean;
  currentMonth: number | null; // 1-12 when the map's year is this year
};

const FOLDS_EVENT = "planmap-folds";
function subscribeFolds(onChange: () => void) {
  window.addEventListener(FOLDS_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(FOLDS_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
function readFolds(key: string) {
  try {
    return localStorage.getItem(key) || "{}";
  } catch {
    return "{}";
  }
}

type PreviewLine = { text: string; bold?: boolean; muted?: boolean };

// ---------------------------------------------------------------------------
// What a card shows. The same lines decide its height.
// ---------------------------------------------------------------------------
function previewLines(
  node: MapNode,
  data: MapData,
  template: Omit<PlanTemplate, "root">,
  live: MapLive | null,
  currentMonth: number | null,
): PreviewLine[] {
  const out: PreviewLine[] = (node.lines ?? []).map((l) => ({ text: cleanLine(l), bold: l.startsWith("**") }));
  const w = node.widget;
  if (w?.kind === "slots")
    for (const s of w.slots) {
      const v = slotValue(data, s.key);
      out.push({ text: `${s.label ? `${s.label}: ` : ""}${v || s.placeholder}`, muted: !v });
    }
  if (w?.kind === "list") {
    const named = listValue(data, w.key, w.start).filter((x) => x.trim());
    if (!named.length) out.push({ text: "No names yet · tap to add", muted: true });
    named.slice(0, 8).forEach((x, i) => out.push({ text: `${i + 1}. ${x}` }));
    if (named.length > 8) out.push({ text: `+ ${named.length - 8} more`, muted: true });
  }
  if (w?.kind === "routine")
    for (const [t, a] of routineValue(data, template as PlanTemplate, w.key))
      out.push({ text: `${formatTime(t).padEnd(8)}  ${a}` });
  if (w?.kind === "budget") {
    const b = budgetValue(data, template as PlanTemplate);
    const s = budgetSummary(b);
    const m = currentMonth ?? 1;
    const r = b.rows[m - 1];
    out.push({ text: `${MONTHS[m - 1]}: income ${rupees(r.inc)}, save ${rupees(r.save)}`, bold: true });
    out.push({ text: `Needs ${rupees(r.needs + r.emi)} · wants ${rupees(r.wants)}${r.debt ? ` · debt ${rupees(r.debt)}` : ""}` });
    if (r.focus) out.push({ text: r.focus });
    if (live && currentMonth) {
      const a = live.actual[currentMonth - 1];
      out.push({ text: `So far: in ${rupees(a.income)} · out ${rupees(a.expense)}`, muted: !a.income && !a.expense });
    }
    out.push({ text: `Savings by Dec ${rupees(s.endSavings)}${s.debtFree ? ` · debt-free ${s.debtFree}` : ""}` });
    if (s.redMonths.length) out.push({ text: `Over budget: ${s.redMonths.join(", ")}`, bold: true });
    out.push({ text: "Tap to open all 12 months", muted: true });
  }
  if (node.live === "debts" && live) {
    out.push({ text: `Now: you owe ${rupees(live.owe)}${live.oweTo.length ? ` (${live.oweTo.length} people)` : ""}`, bold: true });
    if (live.emiMonthly) out.push({ text: `EMIs: ${rupees(live.emiMonthly)}/month, ${rupees(live.emiLeft)} left`, bold: true });
  }
  if (node.live === "bank" && live) out.push({ text: `Now in the bank: ${rupees(live.bank)}`, bold: true });
  return out;
}

const cardHeight = (lines: number, hasGoal: boolean) => 14 + 22 + (lines ? 6 + lines * 19 : 0) + (hasGoal ? 22 : 0) + 12;

// ---------------------------------------------------------------------------
export default function LifeMap(props: Props) {
  const { year, template, goals, live, available, currentMonth } = props;
  const router = useRouter();
  const [tree, setTree] = useState(props.initialTree);
  const [data, setData] = useState(props.initialData);
  const [selected, setSelected] = useState<string | null>(null);
  const [status, setStatus] = useState<{ kind: "saving" | "saved" | "error"; text: string } | null>(null);
  const [pendingSetup, startSetup] = useTransition();

  // Fresh data from the server (after a refresh) replaces the local copy
  const [seen, setSeen] = useState({ tree: props.initialTree, data: props.initialData });
  if (seen.tree !== props.initialTree || seen.data !== props.initialData) {
    setSeen({ tree: props.initialTree, data: props.initialData });
    setTree(props.initialTree);
    setData(props.initialData);
  }

  // ---- Folding (remembered on this device) --------------------------------
  const foldKey = `planmap.${year}.folds`;
  const foldsRaw = useSyncExternalStore(
    subscribeFolds,
    () => readFolds(foldKey),
    () => "{}",
  );
  const folds = useMemo<Record<string, boolean>>(() => {
    try {
      return JSON.parse(foldsRaw);
    } catch {
      return {};
    }
  }, [foldsRaw]);
  const isFolded = useCallback((n: MapNode) => (n.id in folds ? folds[n.id] : !!n.closed), [folds]);
  const saveFolds = (next: Record<string, boolean>) => {
    try {
      localStorage.setItem(foldKey, JSON.stringify(next));
    } catch {}
    window.dispatchEvent(new Event(FOLDS_EVENT));
  };

  // ---- Layout -------------------------------------------------------------
  const heights = useMemo(() => {
    const map = new Map<string, number>();
    walk(tree, (n) => {
      if (n === tree) return;
      const lines = previewLines(n, data, template, live, currentMonth).length;
      map.set(n.id, cardHeight(lines, !!resolveGoal(n, goals)));
    });
    return map;
  }, [tree, data, template, live, currentMonth, goals]);
  const layout = useMemo(() => layoutMap(tree, isFolded, (n) => heights.get(n.id) ?? 60), [tree, isFolded, heights]);
  const { bounds } = layout;
  const width = bounds.maxX - bounds.minX;
  const height = bounds.maxY - bounds.minY;

  // ---- Pan & zoom ---------------------------------------------------------
  const viewport = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 0.5 });
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  });
  const fitted = useRef(false);

  const fit = useCallback(() => {
    const el = viewport.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const k = Math.max(0.12, Math.min(1, Math.min((r.width - 32) / width, (r.height - 32) / height)));
    setView({ k, x: (r.width - width * k) / 2, y: (r.height - height * k) / 2 });
  }, [width, height]);

  useLayoutEffect(() => {
    if (!fitted.current) {
      fitted.current = true;
      fit();
    }
  }, [fit]);

  const zoomAt = useCallback((k: number, cx?: number, cy?: number) => {
    const el = viewport.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = cx ?? r.width / 2;
    const py = cy ?? r.height / 2;
    setView((v) => {
      const nk = Math.max(0.12, Math.min(2.5, k));
      return { k: nk, x: px - ((px - v.x) / v.k) * nk, y: py - ((py - v.y) / v.k) * nk };
    });
  }, []);

  // Wheel: pinch / ctrl-wheel zooms, plain wheel pans
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomAt(viewRef.current.k * Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
      else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  // Drag with one pointer, pinch with two. A drag never counts as a tap.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: number; pinch?: { d: number; k: number } }>({ moved: 0 });
  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("input, textarea, select")) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) gesture.current = { moved: 0 };
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: viewRef.current.k };
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const now = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, now);
    const g = gesture.current;
    if (pointers.current.size >= 2 && g.pinch) {
      const [a, b] = [...pointers.current.values()];
      const r = viewport.current!.getBoundingClientRect();
      g.moved = 99;
      zoomAt((g.pinch.k * Math.hypot(a.x - b.x, a.y - b.y)) / g.pinch.d, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      return;
    }
    const dx = now.x - prev.x;
    const dy = now.y - prev.y;
    g.moved += Math.abs(dx) + Math.abs(dy);
    if (g.moved > 6) {
      if (!viewport.current!.hasPointerCapture(e.pointerId)) viewport.current!.setPointerCapture(e.pointerId);
      setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2 && gesture.current.pinch) gesture.current.pinch = undefined;
  };
  const onClickCapture = (e: React.MouseEvent) => {
    if (gesture.current.moved > 6) {
      e.stopPropagation();
      e.preventDefault();
      gesture.current.moved = 0;
    }
  };

  // Keep a folded/unfolded card still on screen
  const anchor = useRef<{ id: string; x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const a = anchor.current;
    if (!a) return;
    anchor.current = null;
    const box = layout.boxes.find((b) => b.node.id === a.id);
    if (!box) return;
    const nx = box.x - bounds.minX;
    const ny = box.y - bounds.minY;
    setView((v) => ({ ...v, x: v.x - (nx - a.x) * v.k, y: v.y - (ny - a.y) * v.k }));
  }, [layout, bounds]);

  const toggle = (box: Box) => {
    anchor.current = { id: box.node.id, x: box.x - bounds.minX, y: box.y - bounds.minY };
    saveFolds({ ...folds, [box.node.id]: !box.folded });
  };
  const setAllFolds = (open: boolean) => {
    const next: Record<string, boolean> = {};
    walk(tree, (n) => {
      if (n.children?.length) next[n.id] = !open;
    });
    saveFolds(open ? next : {});
    requestAnimationFrame(() => fit());
  };

  // ---- Saving -------------------------------------------------------------
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const setValue = (key: string, value: unknown) => {
    setData((d) => ({ ...d, [key]: value }));
    if (!available) return;
    clearTimeout(timers.current.get(key));
    setStatus({ kind: "saving", text: "Saving…" });
    timers.current.set(
      key,
      setTimeout(async () => {
        const r = await saveMapValue(year, key, value);
        setStatus(r.ok ? { kind: "saved", text: "Saved" } : { kind: "error", text: r.error });
      }, 700),
    );
  };

  const runEdits = async (edits: TreeEdit[]) => {
    if (!available) return false;
    const before = tree;
    let next = tree;
    try {
      for (const e of edits) next = applyEdit(next, e);
    } catch (err) {
      setStatus({ kind: "error", text: err instanceof Error ? err.message : "Couldn't change the map." });
      return false;
    }
    setTree(next);
    setStatus({ kind: "saving", text: "Saving…" });
    const r = await editMap(year, edits);
    if (!r.ok) {
      setTree(before);
      setStatus({ kind: "error", text: r.error });
      return false;
    }
    setTree(r.tree);
    setStatus({ kind: "saved", text: "Saved" });
    return true;
  };

  const missingGoals = template.goals.filter((g) => !goals.some((x) => x.title.toLowerCase() === g.title.toLowerCase()));
  const unlinked = useMemo(() => {
    let n = 0;
    walk(tree, (node) => {
      if (node.goal && !node.goalId && resolveGoal(node, goals)) n++;
    });
    return n;
  }, [tree, goals]);

  const setup = () =>
    startSetup(async () => {
      const r = await setupYearPlan(year);
      if (!r.ok) setStatus({ kind: "error", text: r.error });
      else {
        setStatus({
          kind: "saved",
          text: `${r.added} goal${r.added === 1 ? "" : "s"} added to Plan → Year${r.linked ? `, ${r.linked} branches linked` : ""}.`,
        });
        router.refresh();
      }
    });

  const selectedNode = selected ? findNode(tree, selected) : null;

  // ---- Render -------------------------------------------------------------
  return (
    <div className="flex flex-col gap-3">
      {!available && (
        <p role="status" className="card px-4 py-3 text-sm text-paper/80">
          The map is showing the starting plan. Saving changes needs one database update (migration 0044, the
          plan_maps table). Once it is applied, everything you type here is kept and shared with Home and the assistant.
        </p>
      )}
      {(missingGoals.length > 0 || (available && unlinked > 0)) && (
        <div className="card flex flex-wrap items-center gap-3 px-4 py-3">
          <p className="min-w-0 flex-1 text-sm text-paper/80">
            {missingGoals.length > 0
              ? `${missingGoals.length} of this map's ${template.goals.length} goals aren't in Plan yet. Add them, with a plan for every month, so Year, Month, Week and Today follow the map.`
              : `Link ${unlinked} branches to their goals, so renaming one keeps them together.`}
          </p>
          <button
            type="button"
            onClick={setup}
            disabled={pendingSetup}
            className="flex min-h-11 items-center rounded-full bg-ember px-5 text-sm font-semibold text-on-ember disabled:opacity-60"
          >
            {pendingSetup ? "Setting up…" : missingGoals.length > 0 ? "Set up my year plan" : "Link goals"}
          </button>
        </div>
      )}

      <div
        ref={viewport}
        className="card relative h-[72dvh] min-h-[460px] touch-none overflow-hidden select-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClickCapture={onClickCapture}
        style={{ cursor: "grab" }}
      >
        <div
          className="absolute top-0 left-0 origin-top-left"
          style={{ width, height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}
        >
          <svg width={width} height={height} className="absolute inset-0 overflow-visible" aria-hidden>
            <g transform={`translate(${-bounds.minX} ${-bounds.minY})`}>
              {layout.lines.map((l, i) => (
                <path
                  key={i}
                  d={l.d}
                  fill="none"
                  stroke={TONES[l.tone]}
                  strokeWidth={l.weight}
                  opacity={l.faint ? 0.7 : 1}
                />
              ))}
            </g>
          </svg>
          {layout.boxes.map((b) =>
            b.depth === 0 ? (
              <button
                key={b.node.id}
                type="button"
                onClick={() => setSelected(b.node.id)}
                className="absolute flex flex-col items-center justify-center rounded-full bg-paper text-ink shadow-lg"
                style={{ left: b.x - bounds.minX, top: b.y - bounds.minY, width: ROOT_SIZE, height: ROOT_SIZE }}
              >
                <span className="text-4xl font-bold tracking-tight">{b.node.title}</span>
                {b.node.lines?.[0] && <span className="text-sm opacity-75">{cleanLine(b.node.lines[0])}</span>}
              </button>
            ) : (
              <MapCard
                key={b.node.id}
                box={b}
                left={b.x - bounds.minX}
                top={b.y - bounds.minY}
                lines={previewLines(b.node, data, template, live, currentMonth)}
                goal={resolveGoal(b.node, goals)}
                onOpen={() => setSelected(b.node.id)}
                onToggle={() => toggle(b)}
              />
            ),
          )}
        </div>

        <div className="absolute top-3 left-3 flex gap-1.5">
          <button type="button" onClick={() => setAllFolds(true)} className="card glass-strong flex h-10 items-center px-3 text-sm font-semibold">
            Open all
          </button>
          <button type="button" onClick={() => setAllFolds(false)} className="card glass-strong flex h-10 items-center px-3 text-sm font-semibold">
            Fold deep topics
          </button>
        </div>
        <div className="card glass-strong absolute right-3 bottom-3 flex items-center gap-1 p-1.5">
          <button type="button" aria-label="Zoom out" onClick={() => zoomAt(view.k / 1.25)} className="flex h-10 w-10 items-center justify-center rounded-xl text-lg font-bold hover:bg-paper/10">
            −
          </button>
          <span className="w-12 text-center text-sm font-semibold tabular-nums">{Math.round(view.k * 100)}%</span>
          <button type="button" aria-label="Zoom in" onClick={() => zoomAt(view.k * 1.25)} className="flex h-10 w-10 items-center justify-center rounded-xl text-lg font-bold hover:bg-paper/10">
            +
          </button>
          <button type="button" onClick={fit} className="flex h-10 items-center rounded-xl px-3 text-sm font-semibold hover:bg-paper/10">
            Fit
          </button>
          <button type="button" onClick={() => zoomAt(1)} className="flex h-10 items-center rounded-xl px-3 text-sm font-semibold hover:bg-paper/10">
            100%
          </button>
        </div>
        {status && (
          <p
            role="status"
            className={`card glass-strong absolute bottom-3 left-3 max-w-[60%] px-3 py-2 text-sm ${status.kind === "error" ? "text-[#e0675c]" : "text-paper/80"}`}
          >
            {status.text}
          </p>
        )}
      </div>
      <p className="text-xs text-paper/60">
        Drag to move, pinch or Ctrl + scroll to zoom. Tap a branch to see it, edit it, add or remove sub-branches. Dashed = still open or tentative.
      </p>

      <NodeSheet
        node={selectedNode}
        tree={tree}
        data={data}
        template={template}
        goals={goals}
        live={live}
        year={year}
        available={available}
        currentMonth={currentMonth}
        onClose={() => setSelected(null)}
        onSelect={setSelected}
        onValue={setValue}
        onEdits={runEdits}
        onReset={async (part) => {
          const r = await resetMapPart(year, part);
          if (!r.ok) setStatus({ kind: "error", text: r.error });
          else router.refresh();
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
function MapCard({
  box,
  left,
  top,
  lines,
  goal,
  onOpen,
  onToggle,
}: {
  box: Box;
  left: number;
  top: number;
  lines: PreviewLine[];
  goal: GoalBrief | null;
  onOpen: () => void;
  onToggle: () => void;
}) {
  const color = TONES[box.tone];
  const strong = box.depth <= 2 && (box.hasKids || box.depth === 1);
  const n = box.node;
  return (
    <div
      className={`absolute rounded-2xl border-[1.5px] text-paper ${n.tentative ? "border-dashed" : ""}`}
      style={{
        left,
        top,
        width: box.w,
        height: box.h,
        borderColor: color,
        borderWidth: box.depth === 1 ? 2.5 : 1.5,
        background: strong
          ? `color-mix(in srgb, ${color} 20%, var(--surface))`
          : `color-mix(in srgb, ${color} 7%, var(--surface))`,
      }}
    >
      <button
        type="button"
        onClick={onOpen}
        className="flex h-full w-full flex-col items-stretch px-3.5 pt-3.5 pb-3 text-left"
        aria-label={`${n.title}: open`}
      >
        <span className={`truncate pr-10 font-bold ${box.depth === 1 ? "text-[17px]" : "text-[15px]"}`} title={n.title}>
          {n.title}
        </span>
        {lines.length > 0 && (
          <span className="mt-1.5 flex flex-col">
            {lines.map((l, i) => (
              <span
                key={i}
                title={l.text}
                className={`h-[19px] truncate text-[13px] leading-[19px] whitespace-pre ${l.bold ? "font-semibold" : ""} ${l.muted ? "text-paper/50" : "text-paper/85"}`}
              >
                {l.text}
              </span>
            ))}
          </span>
        )}
        {goal && (
          <span className="mt-auto flex items-center gap-2 pt-1.5 text-[12px] font-semibold text-paper/75">
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-paper/10">
              <span className="block h-full rounded-full" style={{ width: `${Math.round((goal.ratio ?? 0) * 100)}%`, background: color }} />
            </span>
            {goal.ratio === null ? "goal" : `${Math.round(goal.ratio * 100)}%`}
          </span>
        )}
      </button>
      {box.hasKids && (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!box.folded}
          aria-label={box.folded ? `Open ${n.title} (${box.hiddenCount} inside)` : `Fold ${n.title}`}
          className="absolute top-2 right-2 flex h-8 min-w-8 items-center justify-center rounded-lg px-1.5 text-[13px] font-bold hover:bg-paper/10"
          style={{ color }}
        >
          {box.folded ? `+${box.hiddenCount}` : "−"}
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The branch sheet: everything about one branch, and editing it
// ---------------------------------------------------------------------------
function NodeSheet({
  node,
  tree,
  data,
  template,
  goals,
  live,
  year,
  available,
  currentMonth,
  onClose,
  onSelect,
  onValue,
  onEdits,
  onReset,
}: {
  node: MapNode | null;
  tree: MapNode;
  data: MapData;
  template: Omit<PlanTemplate, "root">;
  goals: GoalBrief[];
  live: MapLive | null;
  year: number;
  available: boolean;
  currentMonth: number | null;
  onClose: () => void;
  onSelect: (id: string) => void;
  onValue: (key: string, value: unknown) => void;
  onEdits: (edits: TreeEdit[]) => Promise<boolean>;
  onReset: (part: "tree" | "budget" | "routines") => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = !!node && editingId === node.id;
  const setEditing = (on: boolean) => setEditingId(on && node ? node.id : null);
  const isBudget = node?.widget?.kind === "budget";
  const path = node ? pathTo(tree, node.id) : [];
  const goal = node ? resolveGoal(node, goals) : null;
  const t = template as PlanTemplate;

  return (
    <Sheet open={!!node} onClose={onClose} title={node?.title ?? ""} wide={isBudget || node?.widget?.kind === "routine"}>
      {node && (
        <div className="flex flex-col gap-5">
          {path.length > 1 && (
            <nav aria-label="Where this branch sits" className="flex flex-wrap items-center gap-1 text-sm text-paper/60">
              {path.slice(0, -1).map((p) => (
                <span key={p.id} className="flex items-center gap-1">
                  <button type="button" className="rounded-md px-1 underline-offset-2 hover:text-paper hover:underline" onClick={() => onSelect(p.id)}>
                    {p.title}
                  </button>
                  <span aria-hidden>›</span>
                </span>
              ))}
            </nav>
          )}

          {node.tentative && <p className="text-sm text-paper/60">Tentative: still open, decide later.</p>}

          {node.lines?.length ? (
            <ul className="flex flex-col gap-1.5">
              {node.lines.map((l, i) => (
                <li key={i} className={`text-[15px] ${l.startsWith("**") ? "font-semibold" : "text-paper/85"}`}>
                  {cleanLine(l)}
                </li>
              ))}
            </ul>
          ) : null}
          {node.note && <p className="text-sm leading-relaxed text-paper/75">{node.note}</p>}

          {goal && (
            <section className="flex flex-col gap-2 rounded-2xl bg-paper/[0.04] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">
                  {goal.emoji} {goal.title}
                </span>
                <Link href={`/plan/year?year=${year}`} className="text-sm font-semibold text-ember underline-offset-2 hover:underline">
                  Open in Plan
                </Link>
              </div>
              <ProgressBar
                progress={{ ratio: goal.ratio, done: goal.done, total: goal.total, amount: goal.amount, target: goal.target }}
                unit={goal.unit}
              />
              <p className="text-xs text-paper/60">
                {MONTHS[goal.start_month - 1]} – {MONTHS[goal.end_month - 1]} · month plans in Plan → Month, weekly steps in Plan → Week.
              </p>
            </section>
          )}

          {node.live === "debts" && live && (
            <section className="flex flex-col gap-1 rounded-2xl bg-paper/[0.04] p-3 text-sm">
              <p className="font-semibold">From Finance, now</p>
              <p>You owe {rupees(live.owe)}{live.oweTo.length ? `: ${live.oweTo.map((p) => `${p.name} ${rupees(p.owe)}`).join(", ")}` : ""}.</p>
              {live.emiMonthly > 0 && (
                <p>
                  EMIs ({live.emiNames.join(", ")}): {rupees(live.emiMonthly)} a month, {rupees(live.emiLeft)} left.
                </p>
              )}
              <Link href="/financial" className="font-semibold text-ember underline-offset-2 hover:underline">
                Open Finance
              </Link>
            </section>
          )}
          {node.live === "bank" && live && (
            <p className="rounded-2xl bg-paper/[0.04] p-3 text-sm">
              In your bank accounts now: <b>{rupees(live.bank)}</b>
            </p>
          )}

          {node.widget?.kind === "slots" && (
            <SlotsEditor
              slots={node.widget.slots}
              values={Object.fromEntries(node.widget.slots.map((s) => [s.key, slotValue(data, s.key)]))}
              onChange={(k, v) => onValue(slotKey(k), v)}
              disabled={!available}
            />
          )}
          {node.widget?.kind === "list" && (
            <ListEditor
              items={listValue(data, node.widget.key, node.widget.start)}
              placeholder={node.widget.placeholder}
              onChange={(items) => onValue(listKey((node.widget as { key: string }).key), items)}
              disabled={!available}
            />
          )}
          {node.widget?.kind === "routine" && (
            <RoutineEditor
              rows={routineValue(data, t, node.widget.key)}
              activities={template.activities}
              onChange={(rows) => onValue(routineKey((node.widget as { key: RoutineKey }).key), rows)}
              onReset={() => onValue(routineKey((node.widget as { key: RoutineKey }).key), t.routines[(node.widget as { key: RoutineKey }).key])}
              disabled={!available}
            />
          )}
          {isBudget && (
            <BudgetEditor
              budget={budgetValue(data, t)}
              onChange={(b) => onValue(BUDGET_KEY, b)}
              onReset={() => onValue(BUDGET_KEY, structuredClone(template.budget))}
              live={live}
              currentMonth={currentMonth}
              disabled={!available}
            />
          )}

          {node.children?.length ? (
            <section className="flex flex-col gap-1.5">
              <h3 className="text-sm font-semibold text-paper/70">Inside ({node.children.length})</h3>
              <ul className="flex flex-col gap-1">
                {node.children.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => onSelect(c.id)}
                      className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 text-left hover:bg-paper/[0.06]"
                    >
                      <span className={`truncate ${c.tentative ? "italic text-paper/70" : ""}`}>{c.title}</span>
                      <span aria-hidden className="text-paper/40">›</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {editing ? (
            <BranchEditor
              key={node.id}
              node={node}
              tree={tree}
              goals={goals}
              onEdits={onEdits}
              onDone={() => setEditing(false)}
              onRemoved={() => {
                const parent = path[path.length - 2];
                if (parent) onSelect(parent.id);
                else onClose();
              }}
              onReset={onReset}
            />
          ) : (
            <button
              type="button"
              disabled={!available}
              onClick={() => setEditing(true)}
              className="card flex min-h-11 items-center justify-center px-5 text-sm font-semibold transition hover:bg-paper/[0.03] disabled:opacity-50"
            >
              {available ? "Edit this branch" : "Editing needs the database update"}
            </button>
          )}
        </div>
      )}
    </Sheet>
  );
}

function BranchEditor({
  node,
  tree,
  goals,
  onEdits,
  onDone,
  onRemoved,
  onReset,
}: {
  node: MapNode;
  tree: MapNode;
  goals: GoalBrief[];
  onEdits: (edits: TreeEdit[]) => Promise<boolean>;
  onDone: () => void;
  onRemoved: () => void;
  onReset: (part: "tree" | "budget" | "routines") => void;
}) {
  const isRoot = node.id === tree.id;
  const [title, setTitle] = useState(node.title);
  const [lines, setLines] = useState((node.lines ?? []).join("\n"));
  const [note, setNote] = useState(node.note ?? "");
  const [tentative, setTentative] = useState(!!node.tentative);
  const current = resolveGoal(node, goals);
  const [goalId, setGoalId] = useState(current?.id ?? "");
  const [child, setChild] = useState("");
  const [moveTo, setMoveTo] = useState("");
  const [side, setSide] = useState(node.side ?? "");
  const [busy, setBusy] = useState(false);
  const run = async (edits: TreeEdit[]) => {
    setBusy(true);
    const ok = await onEdits(edits);
    setBusy(false);
    return ok;
  };

  const isArea = !isRoot && tree.children?.some((c) => c.id === node.id);
  const targets = useMemo(() => {
    const out: { id: string; label: string }[] = [];
    walk(tree, (n, depth) => {
      if (findNode(node, n.id)) return; // not inside itself
      if (depth > 3) return;
      out.push({ id: n.id, label: `${"— ".repeat(depth)}${n.title}` });
    });
    return out;
  }, [tree, node]);

  const input =
    "w-full min-w-0 rounded-xl border border-transparent bg-inset px-3 py-2.5 text-[15px] text-paper outline-none placeholder:text-paper/45 focus:border-ember/60 focus:ring-4 focus:ring-ember/10";
  const quiet =
    "flex min-h-11 items-center justify-center rounded-xl border border-paper/15 px-4 text-sm font-semibold transition hover:bg-paper/[0.06] disabled:opacity-50";

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-paper/15 p-4">
      <h3 className="font-semibold">Edit branch</h3>
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-paper/70">Name</span>
        <input className={input} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-paper/70">
          Lines on the card <span className="text-paper/50">(one per line; start with ** for bold)</span>
        </span>
        <textarea className={`${input} min-h-28`} value={lines} onChange={(e) => setLines(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-paper/70">Note</span>
        <textarea className={`${input} min-h-20`} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {!isRoot && (
        <label className="flex items-center gap-3 text-sm">
          <input type="checkbox" className="h-5 w-5 accent-[var(--ember)]" checked={tentative} onChange={(e) => setTentative(e.target.checked)} />
          Tentative (drawn dashed)
        </label>
      )}
      {!isRoot && (
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-paper/70">Tracks the Plan goal</span>
          <select className={input} value={goalId} onChange={(e) => setGoalId(e.target.value)}>
            <option value="">None</option>
            {goals.map((g) => (
              <option key={g.id} value={g.id}>
                {g.emoji} {g.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {isArea && (
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-paper/70">Where it grows</span>
          <select className={input} value={side} onChange={(e) => setSide(e.target.value as "left" | "right" | "")}>
            <option value="left">Left</option>
            <option value="right">Right</option>
            <option value="">Below the centre</option>
          </select>
        </label>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          className="flex min-h-11 flex-1 items-center justify-center rounded-full bg-ember px-5 text-sm font-semibold text-on-ember disabled:opacity-60"
          onClick={async () => {
            const goal = goals.find((g) => g.id === goalId);
            const ok = await run([
              {
                op: "update",
                id: node.id,
                patch: {
                  title,
                  lines: lines.split("\n"),
                  note,
                  ...(isRoot ? {} : { tentative, goalId: goal?.id ?? "", goal: goal?.title ?? "" }),
                  ...(isArea ? { side: (side || undefined) as "left" | "right" | undefined } : {}),
                },
              },
            ]);
            if (ok) onDone();
          }}
        >
          Save changes
        </button>
        <button type="button" className={quiet} onClick={onDone}>
          Cancel
        </button>
      </div>

      <hr className="border-paper/10" />
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!child.trim()) return;
          if (await run([{ op: "add", parentId: node.id, title: child, id: newNodeId() }])) setChild("");
        }}
      >
        <input className={input} value={child} onChange={(e) => setChild(e.target.value)} placeholder="New sub-branch name" aria-label="New sub-branch name" />
        <button type="submit" disabled={busy || !child.trim()} className={quiet}>
          Add
        </button>
      </form>

      {!isRoot && (
        <>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} className={quiet} onClick={() => run([{ op: "move", id: node.id, dir: "up" }])}>
              Move up
            </button>
            <button type="button" disabled={busy} className={quiet} onClick={() => run([{ op: "move", id: node.id, dir: "down" }])}>
              Move down
            </button>
          </div>
          <div className="flex gap-2">
            <select className={input} value={moveTo} onChange={(e) => setMoveTo(e.target.value)} aria-label="Move into another branch">
              <option value="">Move into another branch…</option>
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy || !moveTo}
              className={quiet}
              onClick={async () => {
                if (await run([{ op: "reparent", id: node.id, parentId: moveTo }])) setMoveTo("");
              }}
            >
              Move
            </button>
          </div>
          <button
            type="button"
            disabled={busy}
            className={`${quiet} text-[#e0675c]`}
            onClick={async () => {
              const inside = (node.children?.length ?? 0) > 0 ? " and everything inside it" : "";
              if (!confirm(`Remove "${node.title}"${inside} from the map?`)) return;
              if (await run([{ op: "remove", id: node.id }])) onRemoved();
            }}
          >
            Remove this branch
          </button>
        </>
      )}
      {isRoot && (
        <button
          type="button"
          className={`${quiet} text-[#e0675c]`}
          onClick={() => {
            if (confirm("Put the whole map back to the starting plan? Your typed names, routine and money plan stay.")) onReset("tree");
          }}
        >
          Reset the map&apos;s branches to the starting plan
        </button>
      )}
    </section>
  );
}
