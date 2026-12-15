#!/usr/bin/env bun
// Layout picker: lists tmux's even and tiled presets plus a computed two-row grid,
// with an ASCII preview of the current window's panes arranged in each one.
// Enter applies the highlighted layout; --apply <name> [window] applies one directly.

import { run } from "./shared/proc.ts";
import { DIM, RESET, dim } from "./shared/ansi.ts";
import { displayMessage } from "./shared/fzf.ts";
import { twoRows } from "./layouts/custom.ts";
import { equalize, parseLayout, raise, type Tree } from "./layouts/tree.ts";

type Rect = { x0: number; y0: number; x1: number; y1: number };
type Ctx = { panes: number; width: number; height: number; paneIds: number[]; tree: Tree };
type Layout = { name: string; key: string; about: string; rects: (n: number, box: Rect, tree: Tree) => Rect[]; spec: (ctx: Ctx) => string };

const DEMO_PANES = 4;
const HEADER_LINES = 3;

const cuts = (a: number, b: number, k: number) => Array.from({ length: k + 1 }, (_, i) => a + Math.round((i * (b - a)) / k));

const columns = (box: Rect, k: number): Rect[] =>
  cuts(box.x0, box.x1, k).slice(0, -1).map((x0, i, xs) => ({ ...box, x0, x1: xs[i + 1] ?? box.x1 }));

const rows = (box: Rect, k: number): Rect[] =>
  cuts(box.y0, box.y1, k).slice(0, -1).map((y0, i, ys) => ({ ...box, y0, y1: ys[i + 1] ?? box.y1 }));

// Matches tmux: rows grow before columns, and a short last row keeps the grid's
// column widths with its final pane stretched to the right edge.
const tiled = (n: number, box: Rect): Rect[] => {
  const rowCount = Math.ceil(Math.sqrt(n));
  const cols = Math.ceil(n / rowCount);
  const grid = columns(box, cols);
  return rows(box, rowCount).flatMap((band, r) => {
    const count = Math.min(cols, n - r * cols);
    return grid.slice(0, count).map((cell, i) => ({ ...band, x0: cell.x0, x1: i === count - 1 ? box.x1 : cell.x1 }));
  });
};

const twoRowRects = (n: number, box: Rect): Rect[] => {
  if (n === 1) {
    return [box];
  }
  const [top, bottom] = rows(box, 2);
  return [...columns(top, Math.ceil(n / 2)), ...columns(bottom, Math.floor(n / 2))];
};

const treeRects = (tree: Tree, box: Rect): Rect[] => {
  if (tree.kind === "pane") {
    return [box];
  }
  const boxes = tree.kind === "leftright" ? columns(box, tree.children.length) : rows(box, tree.children.length);
  return tree.children.flatMap((child, i) => treeRects(child, boxes[i]));
};

const preset = (name: string) => () => name;

const LAYOUTS: Layout[] = [
  {
    name: "equalize",
    key: "M-4",
    about: "Keeps the current splits, every row and column at an equal share.",
    rects: (_, box, tree) => treeRects(tree, box),
    spec: (ctx) => equalize(ctx.width, ctx.height, ctx.tree),
  },
  { name: "even-horizontal", key: "M-1", about: "All panes side by side, equal width.", rects: (n, box) => columns(box, n), spec: preset("even-horizontal") },
  { name: "even-vertical", key: "M-2", about: "All panes stacked, equal height.", rects: (n, box) => rows(box, n), spec: preset("even-vertical") },
  {
    name: "two-rows",
    key: "M-3",
    about: "Two rows of side-by-side panes, the extra pane on top.",
    rects: twoRowRects,
    spec: (ctx) => twoRows(ctx.width, ctx.height, ctx.paneIds),
  },
  { name: "tiled", key: "M-5", about: "A grid, as square as the pane count allows.", rects: tiled, spec: preset("tiled") },
];

const UP = 1;
const DOWN = 2;
const LEFT = 4;
const RIGHT = 8;

const GLYPHS: Record<number, string> = {
  [LEFT]: "─", [RIGHT]: "─", [LEFT | RIGHT]: "─",
  [UP]: "│", [DOWN]: "│", [UP | DOWN]: "│",
  [RIGHT | DOWN]: "┌", [LEFT | DOWN]: "┐", [RIGHT | UP]: "└", [LEFT | UP]: "┘",
  [UP | DOWN | RIGHT]: "├", [UP | DOWN | LEFT]: "┤", [LEFT | RIGHT | DOWN]: "┬", [LEFT | RIGHT | UP]: "┴",
  [UP | DOWN | LEFT | RIGHT]: "┼",
};

const span = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

function draw(rects: Rect[], width: number, height: number): string {
  const masks = Array.from({ length: height }, () => new Array<number>(width).fill(0));
  const hline = (y: number, x0: number, x1: number) =>
    span(x0, x1).forEach((x) => { masks[y][x] |= (x > x0 ? LEFT : 0) | (x < x1 ? RIGHT : 0); });
  const vline = (x: number, y0: number, y1: number) =>
    span(y0, y1).forEach((y) => { masks[y][x] |= (y > y0 ? UP : 0) | (y < y1 ? DOWN : 0); });

  rects.forEach(({ x0, y0, x1, y1 }) => {
    hline(y0, x0, x1);
    hline(y1, x0, x1);
    vline(x0, y0, y1);
    vline(x1, y0, y1);
  });

  const cells = masks.map((row) => row.map((mask) => (mask === 0 ? " " : GLYPHS[mask])));
  rects.forEach(({ x0, y0, x1, y1 }, i) => {
    const label = String(i + 1);
    const x = Math.floor((x0 + x1 - label.length + 1) / 2);
    const y = Math.floor((y0 + y1) / 2);
    if (x1 - x0 <= label.length || y1 - y0 < 2) {
      return;
    }
    const shown = `${RESET}${label}${RESET}${DIM}`;
    cells[y].splice(x, label.length, shown, ...new Array(label.length - 1).fill(""));
  });
  return cells.map((row) => dim(row.join(""))).join("\n");
}

// Scale the real window into the preview box so the drawing keeps its proportions.
function fit(ctx: Ctx, cols: number, lines: number): { width: number; height: number } {
  const scale = Math.min((cols - 1) / ctx.width, (lines - 1) / ctx.height);
  return { width: Math.max(8, Math.floor(ctx.width * scale)), height: Math.max(4, Math.floor(ctx.height * scale)) };
}

function preview(layout: Layout, ctx: Ctx): string {
  const cols = Number(process.env.FZF_PREVIEW_COLUMNS ?? 60);
  const lines = Number(process.env.FZF_PREVIEW_LINES ?? 20) - HEADER_LINES;
  const panes = ctx.panes > 1 ? ctx.panes : DEMO_PANES;
  const { width, height } = fit(ctx, cols, lines);
  const note = ctx.panes > 1 ? `${panes} panes` : `${panes} panes shown, this window has only 1`;
  const art = draw(layout.rects(panes, { x0: 0, y0: 0, x1: width - 1, y1: height - 1 }, ctx.tree), width, height);
  return [layout.about, dim(`${note}  prefix ${layout.key}`), "", art].join("\n");
}

async function context(target: string[]): Promise<Ctx> {
  const [info, panes] = await Promise.all([
    run(["tmux", "display-message", "-p", ...target, "#{window_width} #{window_height} #{window_layout}"]),
    run(["tmux", "list-panes", ...target, "-F", "#{pane_id}"]),
  ]);
  const [width, height, layout] = info.stdout.trim().split(" ");
  const paneIds = panes.stdout.split("\n").filter(Boolean).map((id) => Number(id.slice(1)));
  const parsed = parseLayout(layout ?? "");
  const tree = parsed.ok ? parsed.value : raise(`cannot parse window layout: ${parsed.error}`);
  return { panes: paneIds.length, width: Number(width), height: Number(height), paneIds, tree };
}

async function apply(layout: Layout, target: string[]) {
  const result = await run(["tmux", "select-layout", ...target, layout.spec(await context(target))]);
  await (result.ok ? Promise.resolve() : displayMessage(`select-layout ${layout.name} failed`));
}

const byName = (name: string) => LAYOUTS.find((l) => l.name === name);

if (process.argv[2] === "--preview") {
  const layout = byName(process.argv[3] ?? "");
  const ctx = JSON.parse(process.env.LAYOUT_CTX ?? "null") as Ctx | null;
  console.log(layout && ctx ? preview(layout, ctx) : "");
  process.exit(0);
}

if (process.argv[2] === "--apply") {
  const layout = byName(process.argv[3] ?? "");
  const window = process.argv[4];
  await (layout ? apply(layout, window ? ["-t", window] : []) : displayMessage(`unknown layout ${process.argv[3]}`));
  process.exit(0);
}

const ctx = await context([]);
const keyW = Math.max(...LAYOUTS.map((l) => l.name.length));
const list = LAYOUTS.map((l) => `${l.name}\t${l.name.padEnd(keyW)}  ${dim(l.key)}`).join("\n");
const self = `'${process.execPath}' '${import.meta.path}'`;

const fzf = Bun.spawn(
  [
    "fzf", "--ansi", "--delimiter=\t", "--with-nth=2",
    "--reverse", "--no-sort", "--no-input", "--prompt=layout> ",
    "--header=j/k move  enter apply  q quit",
    "--bind=j:down,k:up,g:first,G:last,q:abort,esc:abort",
    `--preview=${self} --preview {1}`,
    "--preview-window=right,65%,border-left",
  ],
  { stdin: "pipe", stdout: "pipe", stderr: "inherit", env: { ...process.env, LAYOUT_CTX: JSON.stringify(ctx) } },
);
fzf.stdin.write(list);
fzf.stdin.end();

const chosen = byName((await new Response(fzf.stdout).text()).split("\t")[0].trim());

if (chosen) {
  await apply(chosen, []);
}
