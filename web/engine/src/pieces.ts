/** Piece definitions and move-offset generation, ported from nChessPiece.cs and PieceDefiner.cs. */
import { COND, type Coord } from "./types";
import type { Dims } from "./types";

export const RANGE_UNLIMITED = -1;

export interface PieceDef {
  id: number;
  name: string;
  dimensions: number;
  /** k-agonals the piece may slide along (k = number of nonzero components). */
  nagonals: number[] | null;
  /** Max steps along a line; -1 = unlimited (bounded by the largest dim). */
  range: number;
  /** Permutable seeds, e.g. [1, 2] for a knight (all permutations across axes). */
  permutables: number[][] | null;
  /** Move excluded when it changes more than one of the marked axes. */
  mutualExclusions: number[][] | null;
  /** Move excluded when it touches any marked axis. */
  directExclusions: number[][] | null;
  colorModifiers: number[][] | null;
  colorExclusions: number[][] | null;
  promotionPiece: number[] | null;
  promotionDistance: number[][] | null;
  conditions: number[] | null;
  subpieces: PieceDef[] | null;
  /** Generated move offsets (filled by generatePieceMoves). */
  moves: Coord[];
}

export function newPiece(name: string, id: number, dimensions: number): PieceDef {
  return {
    id,
    name,
    dimensions,
    nagonals: null,
    range: RANGE_UNLIMITED,
    permutables: null,
    mutualExclusions: null,
    directExclusions: null,
    colorModifiers: null,
    colorExclusions: null,
    promotionPiece: null,
    promotionDistance: null,
    conditions: null,
    subpieces: null,
    moves: [],
  };
}

export function setAgonals(p: PieceDef, nagonals: number[]): void {
  p.nagonals = nagonals.slice();
}
export function setRange(p: PieceDef, range: number): void {
  p.range = range;
}
export function setConditions(p: PieceDef, conditions: number[]): void {
  p.conditions = conditions.slice();
}
export function addPermutable(p: PieceDef, permutable: number[]): void {
  p.permutables = [...(p.permutables ?? []), permutable.slice()];
}
export function setMutualExclusions(p: PieceDef, exclusions: number[][]): void {
  p.mutualExclusions = exclusions.map((e) => e.slice());
}
export function addDirectExclusion(p: PieceDef, exclusion: number[]): void {
  p.directExclusions = [...(p.directExclusions ?? []), exclusion.slice()];
}
export function addColorExclusion(p: PieceDef, exclusion: number[]): void {
  p.colorExclusions = [...(p.colorExclusions ?? []), exclusion.slice()];
}
export function addColorModifier(p: PieceDef, modifier: number[]): void {
  p.colorModifiers = [...(p.colorModifiers ?? []), modifier.slice()];
}
export function addPromotion(p: PieceDef, distance: number[], piece: number): void {
  p.promotionDistance = [...(p.promotionDistance ?? []), distance.slice()];
  p.promotionPiece = [...(p.promotionPiece ?? []), piece];
}

/** PieceDefiner.IsExcluded: mutual exclusions (>1 marked axis) and direct exclusions (any). */
export function isExcluded(move: Coord, piece: PieceDef): boolean {
  if (piece.mutualExclusions) {
    for (const ex of piece.mutualExclusions) {
      const n = Math.min(move.length, ex.length);
      let hits = 0;
      for (let i = 0; i < n; i++) if (move[i] * ex[i] !== 0) hits++;
      if (hits > 1) return true;
    }
  }
  if (piece.directExclusions) {
    for (const ex of piece.directExclusions) {
      const n = Math.min(move.length, ex.length);
      for (let i = 0; i < n; i++) if (move[i] * ex[i] !== 0) return true;
    }
  }
  return false;
}

/** All index combinations of k distinct axes out of n. */
export function* combinations(n: number, k: number): Generator<number[]> {
  if (k > n || k === 0) return;
  const idx = Array.from({ length: k }, (_, i) => i);
  for (;;) {
    yield idx.slice();
    let i = k - 1;
    while (i >= 0 && idx[i] === n - k + i) i--;
    if (i < 0) return;
    idx[i]++;
    for (let j = i + 1; j < k; j++) idx[j] = idx[j - 1] + 1;
  }
}

/** Line offsets: every k-agonal direction, magnitude 1..maxDistance (PieceDefiner.GenerateLineAndStoreInBuffer). */
export function* lineOffsets(dimsCount: number, k: number, maxDistance: number): Generator<Coord> {
  if (k > dimsCount || k === 0 || maxDistance <= 0) return;
  for (const comb of combinations(dimsCount, k)) {
    for (let parity = 0; parity < 1 << k; parity++) {
      for (let mag = 1; mag <= maxDistance; mag++) {
        const vec: Coord = new Array(dimsCount).fill(0);
        for (let i = 0; i < k; i++) {
          vec[comb[i]] = mag * (1 - 2 * ((parity >> i) & 1));
        }
        yield vec;
      }
    }
  }
}

/** Distinct permutations of a multiset. */
export function distinctPermutations(sorted: number[]): number[][] {
  const out: number[][] = [];
  const used = new Array(sorted.length).fill(false);
  const cur: number[] = [];
  const rec = (): void => {
    if (cur.length === sorted.length) {
      out.push(cur.slice());
      return;
    }
    for (let i = 0; i < sorted.length; i++) {
      if (used[i]) continue;
      if (i > 0 && sorted[i] === sorted[i - 1] && !used[i - 1]) continue;
      used[i] = true;
      cur.push(sorted[i]);
      rec();
      cur.pop();
      used[i] = false;
    }
  };
  rec();
  return out;
}

/** Permutable offsets: permutations of the seed padded with zeros, all sign combos of nonzeros. */
export function permutableOffsets(seed: number[], dimsCount: number): Coord[] {
  if (seed.length > dimsCount) return [];
  const arr = [...seed, ...new Array(dimsCount - seed.length).fill(0)];
  const sorted = arr.slice().sort((a, b) => a - b);
  const out: Coord[] = [];
  for (const perm of distinctPermutations(sorted)) {
    const nz: number[] = [];
    perm.forEach((v, i) => {
      if (v !== 0) nz.push(i);
    });
    for (let mask = 0; mask < 1 << nz.length; mask++) {
      const vec = perm.slice();
      for (let i = 0; i < nz.length; i++) {
        vec[nz[i]] = perm[nz[i]] * (1 - 2 * ((mask >> i) & 1));
      }
      out.push(vec);
    }
  }
  return out;
}

/** Generate the move offset list for one piece (recurses into subpieces), mirroring PieceDefiner.GeneratePieceMoves. */
export function generatePieceMoves(piece: PieceDef, dims: Dims): void {
  const D = dims.length;
  let maxDistance = Math.max(...dims) - 1;
  if (piece.range !== RANGE_UNLIMITED) maxDistance = piece.range;
  const offsets: Coord[] = [];
  if (maxDistance > 0) {
    if (piece.nagonals) {
      for (const k of piece.nagonals) {
        for (const vec of lineOffsets(D, k, maxDistance)) {
          if (!isExcluded(vec, piece)) offsets.push(vec);
        }
      }
    }
    if (piece.permutables) {
      for (const seed of piece.permutables) {
        for (const vec of permutableOffsets(seed, D)) {
          if (!isExcluded(vec, piece)) offsets.push(vec);
        }
      }
    }
  }
  piece.moves = offsets;
  if (piece.subpieces) {
    for (const sp of piece.subpieces) generatePieceMoves(sp, dims);
  }
}

/** nChessPiece.EnumerateSubPieces: the piece itself plus every nested subpiece. */
export function enumerateSubPieces(piece: PieceDef): PieceDef[] {
  const out: PieceDef[] = [piece];
  if (piece.subpieces) {
    for (const sp of piece.subpieces) out.push(...enumerateSubPieces(sp));
  }
  return out;
}

/** True when the piece (or a subpiece) carries the given condition. */
export function hasCondition(piece: PieceDef, condition: number): boolean {
  return !!piece.conditions && piece.conditions.includes(condition);
}

export { COND };
