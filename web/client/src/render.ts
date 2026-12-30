/** Pure SVG render helpers for the 2D client (no DOM access). */
import { pieceColor, pieceType } from "../../engine/src/index";

export const FILES = "abcdefgh";

export function sqName(x: number, y: number): string {
  return FILES[x] + (y + 1);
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
  26: "\u265F",
  27: "\u265F",
  28: "\u265F",
  29: "\u265F",
};

/** Both colours use the solid glyph; CSS (.pc.w / .pc.b) paints fill + outline. */
export function glyph(piece: number): string {
  const t = pieceType(piece);
  if (t === 0 || t === 30) return ""; // empty / ghost pawn: never a real piece glyph
  return GLYPH[pieceType(piece)] ?? "\u265F";
}

export interface BoardArrow { from: number; to: number; kind: "spatial" | "jump" | "check"; }

/** Off-board (time/timeline) target drawn on the focus board at its destination square. */
export interface BoardPhantom { idx: number; piece: number; tags: string[] }

export interface BoardOpts {
  pieces: ArrayLike<number>;
  /** square index x + 8y */
  selected?: number | null;
  last?: Set<number> | null;
  targets?: Set<number> | null;
  captures?: Set<number> | null;
  check?: number | null;
  arrows?: BoardArrow[];
  phantoms?: BoardPhantom[];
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

/** Render an 8x8 board as SVG. Squares carry data-sq="x,y" when sqAttr is set. */
export function boardSvg(o: BoardOpts): string {
  const parts: string[] = [];
  const phantoms = new Map((o.phantoms ?? []).map((ph) => [ph.idx, ph]));
  for (let y = 7; y >= 0; y--) {
    for (let x = 0; x < 8; x++) {
      const i = x + 8 * y;
      const p = (o.pieces[i] ?? 0) | 0;
      const vx = o.flip ? 7 - x : x;
      const vy = o.flip ? y : 7 - y;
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
            : `<circle class="tgt-dot" cx="${vx + 0.5}" cy="${vy + 0.5}" r="0.13"/>`,
        );
      }
      if (p && pieceType(p) !== 30) {
        // Ghost pawns (type 30) are engine bookkeeping for en passant, never a
        // visible piece: a pawn that can capture one gets a normal target dot there.
        parts.push(
          `<text class="pc ${pieceColor(p) === 0 ? "w" : "b"}" x="${vx + 0.5}" y="${vy + 0.8}" text-anchor="middle">${glyph(p)}</text>`,
        );
      }
      const ph = phantoms.get(i);
      if (ph && glyph(ph.piece)) {
        // Phantom: dashed ring + ghost glyph only (tags are HTML chips in main.ts,
        // so they stay clickable / keyboard-accessible and never cover the glyph).
        parts.push(
          `<circle class="phantom-ring" cx="${vx + 0.5}" cy="${vy + 0.5}" r="0.44" data-phantom-tags="${ph.tags.join(" ")}"/>` +
          `<text class="ghostpc ${pieceColor(ph.piece) === 0 ? "w" : "b"}" x="${vx + 0.5}" y="${vy + 0.8}" text-anchor="middle">${glyph(ph.piece)}</text>`,
        );
      }
      parts.push(`</g>`);
    }
  }
  if (o.arrows?.length) {
    const ctr = (idx: number) => { const x = idx % 8, y = Math.floor(idx / 8); const vx = o.flip ? 7 - x : x; const vy = o.flip ? y : 7 - y; return [vx + 0.5, vy + 0.5] as const; };
    parts.push(`<defs>${["spatial", "jump", "check"].map((k) => `<marker id="ah-${k}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="1.6" markerHeight="1.6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="ah-${k}"/></marker>`).join("")}</defs>`);
    for (const a of o.arrows) {
      const [x1, y1] = ctr(a.from); const [x2, y2] = ctr(a.to);
      if (a.kind === "jump") parts.push(`<path class="arr arr-jump" d="M${x1},${y1} Q${(x1 + x2) / 2},${(y1 + y2) / 2 - 0.9} ${x2},${y2}" marker-end="url(#ah-jump)"/>`);
      else parts.push(`<line class="arr arr-${a.kind}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" marker-end="url(#ah-${a.kind})"/>`);
    }
  }
  if (o.labels) {
    for (let vx = 0; vx < 8; vx++) {
      const x = o.flip ? 7 - vx : vx;
      parts.push(`<text class="lb" x="${vx + 0.93}" y="7.88" text-anchor="end">${FILES[x]}</text>`);
    }
    for (let y = 0; y < 8; y++) {
      const vy = o.flip ? y : 7 - y;
      parts.push(`<text class="lb" x="0.07" y="${vy + 0.24}">${y + 1}</text>`);
    }
  }
  return `<svg class="board ${o.cls ?? ""}" viewBox="-0.02 -0.02 8.04 8.04" role="img" aria-label="board">${parts.join("")}</svg>`;
}
