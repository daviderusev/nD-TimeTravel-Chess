/** Coordinate math, ported from Board.cs / RuleSet.AddCoordinate. */
import type { Coord, Dims } from "./types";

/** index = sum(coord[i] * prod(dims[j] for j < i)) — x is the fastest axis. */
export function coordIndex(coord: Coord, dims: Dims): number {
  let scale = 1;
  let index = 0;
  const n = Math.min(coord.length, dims.length);
  for (let i = 0; i < n; i++) {
    index += scale * coord[i];
    scale *= dims[i];
  }
  return index;
}

export function indexCoord(index: number, dims: Dims): Coord {
  const out: Coord = new Array(dims.length).fill(0);
  let i = index;
  for (let j = 0; j < dims.length; j++) {
    out[j] = i % dims[j];
    i = Math.trunc(i / dims[j]);
  }
  return out;
}

/** Bounds check over min(coord.length, dims.length) axes (Board.IsInBounds). */
export function inBounds(coord: Coord | null | undefined, dims: Dims): boolean {
  if (!coord) return false;
  const n = Math.min(coord.length, dims.length);
  for (let i = 0; i < n; i++) {
    if (coord[i] < 0 || coord[i] >= dims[i]) return false;
  }
  return true;
}

/**
 * Add an offset to a coordinate. G3 (official rules): T is a normal axis —
 * an offset of 1 in time lands 1 ply away. The Unity reference applied the
 * time component twice ("time moves count 2 plies"); that quirk is NOT
 * kept — see docs/RULES-COMPLIANCE.md row G3.
 */
export function addCoord(from: Coord, offset: Coord, timeIndex: number): Coord {
  const len = Math.max(from.length, offset.length);
  const out: Coord = new Array(len).fill(0);
  for (let i = 0; i < len; i++) out[i] = (from[i] ?? 0) + (offset[i] ?? 0);
  return out;
}

export function coordEquals(a: Coord | null | undefined, b: Coord | null | undefined): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function coordKey(coord: Coord): string {
  return coord.join(",");
}

export function cloneCoord(coord: Coord): Coord {
  return coord.slice();
}
