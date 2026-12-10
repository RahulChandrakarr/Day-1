// Positions for the year map. The centre sits at (0, 0); areas marked left or
// right grow sideways as tidy trees; areas without a side grow downward in
// columns under the centre (Health & lifestyle).
import { toneMap, type MapNode, type Tone } from "@/lib/plan-map";

export type Box = {
  node: MapNode;
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
  tone: Tone;
  hasKids: boolean;
  folded: boolean;
  hiddenCount: number;
};
export type Line = { d: string; tone: Tone; weight: number; faint?: boolean };
export type Layout = {
  boxes: Box[];
  lines: Line[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
};

export const ROOT_SIZE = 148;
const HGAP = 64;
const VGAP = 12;
const AREA_GAP = 44;
const COL_W = 284;
const COL_GAP = 30;
const INDENT = 22;
const COLS = 5;

export const widthAt = (depth: number) => (depth === 1 ? 210 : depth === 2 ? 252 : 244);

const count = (n: MapNode): number => (n.children ?? []).reduce((s, c) => s + 1 + count(c), 0);

const curve = (x1: number, y1: number, x2: number, y2: number) => {
  const m = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${m} ${y1}, ${m} ${y2}, ${x2} ${y2}`;
};

export function layoutMap(
  root: MapNode,
  isFolded: (n: MapNode) => boolean,
  heightOf: (n: MapNode, depth: number, width: number) => number,
): Layout {
  const tones = toneMap(root);
  const boxes: Box[] = [];
  const lines: Line[] = [];
  const kidsOf = (n: MapNode) => (n.children?.length && !isFolded(n) ? n.children : []);
  const push = (n: MapNode, x: number, y: number, w: number, h: number, depth: number) => {
    const box: Box = {
      node: n,
      x,
      y,
      w,
      h,
      depth,
      tone: tones.get(n.id) ?? "career",
      hasKids: !!n.children?.length,
      folded: !!n.children?.length && isFolded(n),
      hiddenCount: count(n),
    };
    boxes.push(box);
    return box;
  };

  // Root
  push(root, -ROOT_SIZE / 2, -ROOT_SIZE / 2, ROOT_SIZE, ROOT_SIZE, 0);
  const areas = isFolded(root) ? [] : (root.children ?? []);

  // ---- Sideways trees -----------------------------------------------------
  const spans = new Map<string, number>();
  const span = (n: MapNode, d: number): number => {
    const h = heightOf(n, d, widthAt(d));
    const kids = kidsOf(n);
    const gap = d === 1 ? 20 : VGAP;
    const sum = kids.reduce((s, k) => s + span(k, d + 1), 0) + gap * Math.max(0, kids.length - 1);
    const v = Math.max(h, sum);
    spans.set(n.id, v);
    return v;
  };
  const place = (n: MapNode, d: number, side: "left" | "right", edge: number, top: number) => {
    const w = widthAt(d);
    const h = heightOf(n, d, w);
    const s = spans.get(n.id)!;
    const cy = top + s / 2;
    const x = side === "right" ? edge : edge - w;
    push(n, x, cy - h / 2, w, h, d);
    const kids = kidsOf(n);
    const gap = d === 1 ? 20 : VGAP;
    const total = kids.reduce((sum, k) => sum + spans.get(k.id)!, 0) + gap * Math.max(0, kids.length - 1);
    let t = cy - total / 2;
    for (const k of kids) {
      const ks = spans.get(k.id)!;
      const kh = heightOf(k, d + 1, widthAt(d + 1));
      const kcy = t + ks / 2;
      const childEdge = side === "right" ? x + w + HGAP : x - HGAP;
      lines.push({
        d: curve(side === "right" ? x + w : x, cy, childEdge, kcy),
        tone: tones.get(k.id) ?? "career",
        weight: d <= 1 ? 2.2 : 1.4,
        faint: d >= 2,
      });
      place(k, d + 1, side, childEdge, t);
      t += ks + gap;
      void kh;
    }
  };

  for (const side of ["left", "right"] as const) {
    const list = areas.filter((a) => a.side === side);
    if (!list.length) continue;
    const total = list.reduce((s, a) => s + span(a, 1), 0) + AREA_GAP * (list.length - 1);
    let top = -total / 2;
    const edge = side === "right" ? ROOT_SIZE / 2 + 96 : -(ROOT_SIZE / 2 + 96);
    for (const a of list) {
      const s = spans.get(a.id)!;
      const cy = top + s / 2;
      lines.push({
        d: curve(side === "right" ? ROOT_SIZE / 2 : -ROOT_SIZE / 2, 0, edge, cy),
        tone: tones.get(a.id) ?? "career",
        weight: 3,
      });
      place(a, 1, side, edge, top);
      top += s + AREA_GAP;
    }
  }

  // ---- Downward areas -----------------------------------------------------
  const down = areas.filter((a) => a.side !== "left" && a.side !== "right");
  let y = Math.max(ROOT_SIZE / 2, ...boxes.slice(1).map((b) => b.y + b.h)) + 72;
  let prevBottom = ROOT_SIZE / 2;
  for (const area of down) {
    const tone = tones.get(area.id) ?? "life";
    const aw = 250;
    const ah = heightOf(area, 1, aw);
    lines.push({ d: `M 0 ${prevBottom} L 0 ${y}`, tone, weight: 3 });
    push(area, -aw / 2, y, aw, ah, 1);
    const groups = kidsOf(area);
    let bottom = y + ah;
    if (groups.length) {
      const cols = Math.min(COLS, groups.length);
      const gridW = cols * COL_W + (cols - 1) * COL_GAP;
      const startX = -gridW / 2;
      const trunkX = startX - 22;
      let busY = y + ah + 30;
      let prevBus: number | null = null;
      lines.push({ d: `M 0 ${y + ah} L 0 ${busY}`, tone, weight: 2.5 });
      for (let r = 0; r * cols < groups.length; r++) {
        const row = groups.slice(r * cols, r * cols + cols);
        const centers = row.map((_, i) => startX + i * (COL_W + COL_GAP) + COL_W / 2);
        const rowTop = busY + 26;
        if (prevBus === null) {
          const from = Math.ceil(groups.length / cols) > 1 ? trunkX : Math.min(centers[0], 0);
          lines.push({ d: `M ${from} ${busY} L ${Math.max(centers[centers.length - 1], 0)} ${busY}`, tone, weight: 2.5 });
        } else {
          lines.push({ d: `M ${trunkX} ${prevBus} L ${trunkX} ${busY} L ${centers[centers.length - 1]} ${busY}`, tone, weight: 2.5 });
        }
        let rowBottom = rowTop;
        row.forEach((g, i) => {
          const gx = startX + i * (COL_W + COL_GAP);
          lines.push({ d: `M ${centers[i]} ${busY} L ${centers[i]} ${rowTop}`, tone: tones.get(g.id) ?? tone, weight: 2.5 });
          const gh = heightOf(g, 2, COL_W);
          push(g, gx, rowTop, COL_W, gh, 2);
          let cur = rowTop + gh + 12;
          // Everything under a group: an indented list
          const list = (n: MapNode, level: number, parentX: number, parentBottom: number) => {
            const kids = kidsOf(n);
            if (!kids.length) return;
            const spineX = parentX + 12;
            let last = parentBottom;
            for (const k of kids) {
              const kx = gx + INDENT * level;
              const kw = COL_W - INDENT * level;
              const kh = heightOf(k, 2 + level, kw);
              const cy = cur + Math.min(kh / 2, 20);
              lines.push({ d: `M ${spineX} ${cy} L ${kx} ${cy}`, tone: tones.get(k.id) ?? tone, weight: 1.4, faint: true });
              last = cy;
              push(k, kx, cur, kw, kh, 2 + level);
              cur += kh + 10;
              list(k, level + 1, kx, cur - 10);
            }
            lines.push({ d: `M ${spineX} ${parentBottom} L ${spineX} ${last}`, tone: tones.get(n.id) ?? tone, weight: 1.4, faint: true });
          };
          list(g, 1, gx, rowTop + gh);
          rowBottom = Math.max(rowBottom, cur - 10);
        });
        prevBus = busY;
        busY = rowBottom + 44;
        bottom = rowBottom;
      }
    }
    prevBottom = bottom;
    y = bottom + 72;
  }

  const bounds = boxes.reduce(
    (b, x) => ({
      minX: Math.min(b.minX, x.x),
      minY: Math.min(b.minY, x.y),
      maxX: Math.max(b.maxX, x.x + x.w),
      maxY: Math.max(b.maxY, x.y + x.h),
    }),
    { minX: -ROOT_SIZE, minY: -ROOT_SIZE, maxX: ROOT_SIZE, maxY: ROOT_SIZE },
  );
  return { boxes, lines, bounds };
}
