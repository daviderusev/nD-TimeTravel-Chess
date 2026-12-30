/** Variant presets (Tier 1: setup / geometry data, no code per variant). */
import type { Dims } from "./types";
import { PIECE_COUNT } from "./types";

export interface VariantDef {
  id: string;
  name: string;
  dims: Dims;
  timeIndex: number;
  isTimeTravel: boolean;
  /** spatial initial position, length = prod(spatial dims) */
  setup: number[];
  useForwardLateral: boolean;
  allowPromotion: boolean;
}

const CHAR_TO_TYPE: Record<string, number> = {
  k: 1,
  q: 2,
  b: 3,
  n: 4,
  r: 5,
  p: 6,
  y: 16,
  c: 17,
};

/**
 * Parse a FEN-like setup (rows top to bottom, first row = last rank) into a
 * board array indexed x + dx * y with y = 0 the white back rank.
 */
export function parseSetup(rows: string, dx: number, dy: number): number[] {
  const out = new Array(dx * dy).fill(0);
  const lines = rows.split("/");
  if (lines.length !== dy) throw new Error(`setup has ${lines.length} rows, expected ${dy}`);
  for (let r = 0; r < dy; r++) {
    const y = dy - 1 - r;
    let x = 0;
    for (const ch of lines[r]) {
      if (ch >= "1" && ch <= "9") {
        x += Number(ch);
        continue;
      }
      const type = CHAR_TO_TYPE[ch.toLowerCase()];
      if (!type) throw new Error(`unknown setup piece '${ch}'`);
      const color = ch === ch.toLowerCase() ? 1 : 0;
      if (x >= dx) throw new Error("setup row too long");
      out[x + dx * y] = color * PIECE_COUNT + type;
      x++;
    }
    if (x !== dx) throw new Error(`setup row ${r} has width ${x}, expected ${dx}`);
  }
  return out;
}

const STANDARD_ROWS = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
const MINI_ROWS = "rnbqk/ppppp/5/PPPPP/RNBQK";

function withoutKnights(setup: number[]): number[] {
  return setup.map((p) => ((p % PIECE_COUNT) === 4 ? 0 : p));
}

function variant(
  id: string,
  name: string,
  dx: number,
  dy: number,
  rows: string,
  opts: Partial<Pick<VariantDef, "isTimeTravel" | "useForwardLateral" | "allowPromotion" | "timeIndex">> = {},
  transform: (s: number[]) => number[] = (s) => s,
): VariantDef {
  const isTimeTravel = opts.isTimeTravel ?? true;
  const dims = isTimeTravel ? [dx, dy, 32, 32] : [dx, dy];
  return {
    id,
    name,
    dims,
    timeIndex: opts.timeIndex ?? (isTimeTravel ? 3 : 2),
    isTimeTravel,
    setup: transform(parseSetup(rows, dx, dy)),
    useForwardLateral: opts.useForwardLateral ?? false,
    allowPromotion: opts.allowPromotion ?? true,
  };
}

export const VARIANTS: Record<string, VariantDef> = {
  "tt-standard": variant("tt-standard", "Standard Time Travel (8×8)", 8, 8, STANDARD_ROWS),
  "tt-5x5": variant("tt-5x5", "5×5 Time Travel", 5, 5, MINI_ROWS),
  "tt-8x8-no-knights": variant("tt-8x8-no-knights", "8×8 Time Travel — No Knights", 8, 8, STANDARD_ROWS, {}, withoutKnights),
  "tt-5x5-no-knights": variant("tt-5x5-no-knights", "5×5 Time Travel — No Knights", 5, 5, MINI_ROWS, {}, withoutKnights),
  "flat-8x8": variant("flat-8x8", "8×8 Flat (no time travel)", 8, 8, STANDARD_ROWS, { isTimeTravel: false, timeIndex: 2 }),
};

export const VARIANT_IDS = Object.keys(VARIANTS);
