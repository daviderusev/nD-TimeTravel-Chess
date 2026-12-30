import { test, expect } from "bun:test";
import { buildWesternPalette } from "../src/palette";
import { enumerateSubPieces, lineOffsets, permutableOffsets } from "../src/pieces";

const TT_DIMS = [8, 8, 32, 32];
const tt = buildWesternPalette(TT_DIMS, { isTimeTravel: true, useForwardLateral: false, allowPromotion: true });
const flat = buildWesternPalette([8, 8], { isTimeTravel: false, useForwardLateral: false, allowPromotion: true });

test("lineOffsets produce C(d,k) * 2^k * max distinct offsets", () => {
  const count = (D: number, k: number, max: number) => [...lineOffsets(D, k, max)].length;
  // PieceDefiner.CalculateLineNumber: C(D,k) * 2^k * max
  expect(count(4, 1, 31)).toBe(4 * 2 * 31);
  expect(count(4, 2, 31)).toBe(6 * 4 * 31);
  expect(count(4, 3, 31)).toBe(4 * 8 * 31);
  expect(count(4, 4, 31)).toBe(1 * 16 * 31);
  expect(count(2, 1, 7)).toBe(2 * 2 * 7);
  expect(count(2, 2, 7)).toBe(1 * 4 * 7);
});

test("permutableOffsets: knight = 12 permutations * 4 signs = 48 on 4D", () => {
  const offs = permutableOffsets([1, 2], 4);
  expect(offs.length).toBe(48);
  // (1,2,0,0) permutations, all sign combos
  const has = (v: number[]) => offs.some((o) => o.join(",") === v.join(","));
  expect(has([1, 2, 0, 0])).toBe(true);
  expect(has([-2, 0, 1, 0])).toBe(true);
  expect(has([0, 0, -2, 1])).toBe(true);
  // 2D knight: 2 permutations * 4 signs = 8
  expect(permutableOffsets([1, 2], 2).length).toBe(8);
});

test("TT standard palette move-offset counts match the Unity piece table", () => {
  expect(tt[1]!.moves.length).toBe(80); // King: 3^4 - 1
  expect(tt[2]!.moves.length).toBe(2480); // Queen: all agonals 1..4, 31 steps
  expect(tt[3]!.moves.length).toBe(744); // Bishop: 2-agonals
  expect(tt[4]!.moves.length).toBe(48); // Knight
  expect(tt[5]!.moves.length).toBe(248); // Rook: 4 axes * 2 * 31
  expect(tt[6]!.moves.length).toBe(4); // Pawn: ±y, ±m after directExclusion [1,0,0,1]
  expect(tt[26]!.moves.length).toBe(8); // PawnStarting: ±y1..2, ±m1..2
  expect(tt[27]!.moves.length).toBe(24); // PawnAttacking: 2-agonals
});

test("flat 8x8 palette move-offset counts are standard chess", () => {
  expect(flat[1]!.moves.length).toBe(8); // King
  expect(flat[2]!.moves.length).toBe(56); // Queen
  expect(flat[3]!.moves.length).toBe(28); // Bishop
  expect(flat[4]!.moves.length).toBe(8); // Knight
  expect(flat[5]!.moves.length).toBe(28); // Rook
  expect(flat[6]!.moves.length).toBe(2); // Pawn: ±y (directExclusion removes x)
  expect(flat[26]!.moves.length).toBe(4); // PawnStarting: ±y1, ±y2
  expect(flat[27]!.moves.length).toBe(4); // PawnAttacking: 2-agonals
});

test("subpieces enumerate recursively (Pawn carries PawnStarting + PawnAttacking)", () => {
  const subs = enumerateSubPieces(tt[6]!).map((p) => p.id);
  expect(subs).toEqual([6, 26, 27]);
  const check = enumerateSubPieces(tt[12]!).map((p) => p.id);
  expect(check).toEqual([12, 10, 11]);
});

test("TT pawn offsets: after directExclusion only ±y and ±m remain (color filter at check time)", () => {
  const pawn = tt[6]!.moves.map((m) => m.join(",")).sort();
  expect(pawn).toEqual(["0,-1,0,0", "0,0,-1,0", "0,0,1,0", "0,1,0,0"].sort());
  expect(tt[6]!.moves.some((m) => m[3] !== 0)).toBe(false); // t excluded by directExclusion [1,0,0,1]
});
