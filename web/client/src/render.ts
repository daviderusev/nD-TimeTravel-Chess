/** Pure SVG render helpers for the 2D client (no DOM access). */
import { pieceColor, pieceType } from "../../engine/src/index";

export const FILES = "abcdefgh";

export function sqName(x: number, y: number): string {
  return FILES[x] + (y + 1);
}

/** Camera sizing model (pure, golden-tested). Fit: one cell is capped at
 *  340px and floored at 64px on BOTH axes, so the whole grid — 44px axis
 *  column, axis header (~28px) and per-cell tag overhead (~34px) included —
 *  fits the pane whenever that is geometrically possible. */
export function fitCellPx(paneW: number, paneH: number, cols: number, rows: number, gap: number): number {
  let cell = Math.min(340, Math.floor((paneW - 16 - 44 - (cols - 1) * gap) / cols));
  cell = Math.max(64, cell);
  const totalH = 28 + rows * (cell + 34) + (rows - 1) * gap;
  if (totalH > paneH - 8) cell = Math.max(64, Math.floor((paneH - 8 - 28 - (rows - 1) * gap) / rows) - 34);
  return cell;
}

/** Zoom-to-board: the board fits the pane on BOTH axes, never above 640px. */
export function zoomCellPx(paneW: number, paneH: number): number {
  return Math.max(120, Math.min(paneW - 24, paneH - 120, 640));
}

/** Carousel cell (narrow default): 1.5 board widths fit the pane — the
 *  focused board centred with a quarter-board peek of each neighbour.
 *  Board width = cell + 8px of cell padding; neighbours sit one 12px gap
 *  away, and the 44px axis column is hidden at this zoom level. */
export function carouselCellPx(paneW: number): number {
  return Math.min(420, Math.max(120, Math.floor((paneW - 16) / 1.5) - 20));
}

const GLYPH: Record<number, string> = {
  1: "\u265A", // king
  2: "\u265B", // queen
  3: "\u265D", // bishop
  4: "\u265E", // knight
  5: "\u265C", // rook
  6: "\u265F", // pawn
  7: "\u265E",
  8: "\u265B",
  9: "\u265D",
  10: "\u265B",
  11: "\u265E",
  13: "\u265F",
  14: "\u265E",
  15: "\u265F",
  16: "\u265B", // royal queen: queen shape — royalty is a rule, not a glyph
  17: "\u265A", // common king: king shape, explicitly not royal
  26: "\u265F",
  27: "\u265F",
  28: "\u265F",
  29: "\u265F",
};

/** Both colours use the solid glyph; CSS (.pc.w / .pc.b) paints fill + outline. */
export function glyph(piece: number): string {
  const t = pieceType(piece);
  if (t === 0 || t === 30) return ""; // empty / ghost pawn: never a real piece glyph
  return GLYPH[pieceType(piece)] ?? ""; // unknown types draw nothing, never a pawn
}

export interface BoardArrow { from: number; to: number; kind: "spatial" | "jump" | "check"; /** selection preview: same language, reduced opacity */ preview?: boolean; }


export interface BoardOpts {
  pieces: ArrayLike<number>;
  /** board width in files (default 8); index = x + dx*y */
  dx?: number;
  /** board height in ranks (default 8) */
  dy?: number;
  selected?: number | null;
  last?: Set<number> | null;
  targets?: Set<number> | null;
  captures?: Set<number> | null;
  check?: number | null;
  /** small badge text on one square (e.g. "⟲2" on a selected piece that can time-travel) */
  badge?: { idx: number; text: string } | null;
  arrows?: BoardArrow[];
  /** piece slide-in: the piece on square `to` slides from square `from` (same board) */
  anim?: { from: number; to: number } | null;
  /** rendered board width in px; coordinate labels are noise at <=120 and are hidden */
  cellPx?: number;
  /** squares highlighted periwinkle (time-travel departure/arrival) instead of yellow */
  jumpSq?: Set<number> | null;
  labels?: boolean;
  /** Black at the bottom: rank 1 on top, file h on the left (focus board only). */
  flip?: boolean;
  sqAttr?: boolean;
  cls?: string;
  /** "m,t" suffix: squares also carry data-bsq="x,y,m,t" for cross-board clicks. */
  bsq?: string;
}

/** Render a dx x dy board as SVG. Squares carry data-sq="x,y" when sqAttr is set. */
export function boardSvg(o: BoardOpts): string {
  const dx = o.dx ?? 8;
  const dy = o.dy ?? 8;
  const parts: string[] = [];
  for (let y = dy - 1; y >= 0; y--) {
    for (let x = 0; x < dx; x++) {
      const i = x + dx * y;
      const p = (o.pieces[i] ?? 0) | 0;
      const vx = o.flip ? dx - 1 - x : x;
      const vy = o.flip ? y : dy - 1 - y;
      let cls = "sq" + ((x + y) % 2 === 1 ? " d" : " l");
      if (o.selected === i) cls += " sel";
      if (o.last && o.last.has(i)) cls += " last";
      if (o.jumpSq && o.jumpSq.has(i)) cls += " jmp";
      if (o.targets && o.targets.has(i)) cls += " tgt";
      if (o.check === i) cls += " chk";
      const attr = `${o.sqAttr ? ` data-sq="${x},${y}"` : ""}${o.bsq ? ` data-bsq="${x},${y},${o.bsq}"` : ""}`;
      parts.push(`<g class="${cls}"${attr}><rect x="${vx}" y="${vy}" width="1" height="1"/>`);
      if (o.targets && o.targets.has(i)) {
        parts.push(
          o.captures && o.captures.has(i)
            ? `<circle class="capring" cx="${vx + 0.5}" cy="${vy + 0.5}" r="0.44"/>`
            : `<circle class="tgt-dot" cx="${vx + 0.5}" cy="${vy + 0.5}" r="0.19"/>`,
        );
      }
      if (p && pieceType(p) !== 30) {
        // Ghost pawns (type 30) are engine bookkeeping for en passant, never a
        // visible piece: a pawn that can capture one gets a normal target dot there.
        let slide = "";
        if (o.anim && o.anim.to === i) { const ax = o.anim.from % dx, ay = Math.floor(o.anim.from / dx); const avx = o.flip ? dx - 1 - ax : ax; const avy = o.flip ? ay : dy - 1 - ay; slide = `<animateTransform attributeName="transform" type="translate" from="${avx - vx} ${avy - vy}" to="0 0" dur="0.16s" fill="remove"/>`; }
        parts.push(
          `<text class="pc ${pieceColor(p) === 0 ? "w" : "b"}" x="${vx + 0.5}" y="${vy + 0.8}" text-anchor="middle">${glyph(p)}${slide}</text>`,
        );
      }
      parts.push(`</g>`);
    }
  }
  if (o.arrows?.length) {
    const ctr = (idx: number) => { const x = idx % dx, y = Math.floor(idx / dx); const vx = o.flip ? dx - 1 - x : x; const vy = o.flip ? y : dy - 1 - y; return [vx + 0.5, vy + 0.5] as const; };
    parts.push(`<defs>${["spatial", "jump", "check"].map((k) => `<marker id="ah-${k}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="1.6" markerHeight="1.6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="ah-${k}"/></marker>`).join("")}</defs>`);
    for (const a of o.arrows) {
      const [x1, y1] = ctr(a.from); const [x2, y2] = ctr(a.to);
      if (a.kind === "jump") parts.push(`<path class="arr arr-jump${a.preview ? " arr-preview" : ""}" pathLength="1" d="M${x1},${y1} Q${(x1 + x2) / 2},${(y1 + y2) / 2 - 0.9} ${x2},${y2}" marker-end="url(#ah-jump)"/>`);
      else parts.push(`<line class="arr arr-${a.kind}${a.preview ? " arr-preview" : ""}" pathLength="1" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" marker-end="url(#ah-${a.kind})"/>`);
    }
  }
  if (o.badge) {
    const bx = o.badge.idx % dx, by = Math.floor(o.badge.idx / dx);
    const vx = o.flip ? dx - 1 - bx : bx;
    const vy = o.flip ? by : dy - 1 - by;
    parts.push(`<text class="ttbadge" x="${vx + 0.96}" y="${vy + 0.3}" text-anchor="end">${o.badge.text}</text>`);
  }
  if (o.labels && (o.cellPx == null || o.cellPx > 120)) {
    for (let vx = 0; vx < dx; vx++) {
      const x = o.flip ? dx - 1 - vx : vx;
      parts.push(`<text class="lb" x="${vx + 0.93}" y="${dy - 0.12}" text-anchor="end">${FILES[x]}</text>`);
    }
    for (let y = 0; y < dy; y++) {
      const vy = o.flip ? y : dy - 1 - y;
      parts.push(`<text class="lb" x="0.07" y="${vy + 0.24}">${y + 1}</text>`);
    }
  }
  return `<svg class="board ${o.cls ?? ""}" viewBox="-0.02 -0.02 ${dx + 0.04} ${dy + 0.04}" role="img" aria-label="board">${parts.join("")}</svg>`;
}
