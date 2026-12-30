import { test, expect } from "bun:test";
import { createGame } from "../src/game";
import { parseSetup } from "../src/variants";

const key = (c: number[]) => c.join(",");
const set = (arr: number[][] | null) => (arr ?? []).map(key).sort();

test("flat 8x8: opening targets match standard chess", () => {
  const g = createGame({ variant: "flat-8x8" });
  expect(g.currentPlayer).toBe(0);
  const e2 = [4, 1];
  expect(set(g.targets(e2))).toEqual(["4,2", "4,3"]); // e3, e4
  const g1 = [6, 0];
  expect(set(g.targets(g1))).toEqual(["5,2", "7,2"]); // Nf3, Nh3
  expect(g.targets([0, 0])).toBeNull(); // a1 rook blocked
  expect(g.targets([3, 0])).toBeNull(); // d1 queen blocked
  expect(set(g.targets([1, 0]))).toEqual(["0,2", "2,2"]); // Nb1: Na3, Nc3
});

test("flat 8x8: pawn double step, ghost pawn, turn alternation", () => {
  const g = createGame({ variant: "flat-8x8" });
  const mv = g.applyMove([4, 1], [4, 3]); // e2-e4
  expect(mv).not.toBeNull();
  expect(mv!.commands.length).toBe(2); // main + ghost pawn
  expect(g.getPiece([4, 3])).toBe(6); // white pawn on e4
  expect(g.getPiece([4, 1])).toBe(0);
  expect(g.getPiece([4, 2])).toBe(30); // ghost pawn at e3
  expect(g.currentPlayer).toBe(1); // auto-submit flipped the turn
  expect(g.turns.length).toBe(1);
  // black pawn double step works the same way
  expect(g.applyMove([4, 6], [4, 4])).not.toBeNull();
  expect(g.getPiece([4, 4])).toBe(70); // 6 + 64
  expect(g.currentPlayer).toBe(0);
});

test("flat 8x8: en passant capture removes the pawn behind the ghost pawn", () => {
  const g = createGame({ variant: "flat-8x8" });
  g.applyMove([4, 1], [4, 3]); // 1. e4
  g.applyMove([0, 6], [0, 4]); // 1... a5
  g.applyMove([4, 3], [4, 4]); // 2. e5
  g.applyMove([3, 6], [3, 4]); // 2... d5 (ghost at d6 = [3,5])
  expect(g.getPiece([3, 5])).toBe(94); // black ghost pawn (30 + 64) after 2... d5
  const before = g.getPiece([3, 4]);
  expect(before).toBe(70); // black pawn on d5
  // white pawn e5 captures the ghost on d6 -> the d5 pawn is removed
  const mv = g.applyMove([4, 4], [3, 5]);
  expect(mv).not.toBeNull();
  expect(g.getPiece([3, 5])).toBe(6); // white pawn landed on d6
  expect(g.getPiece([3, 4])).toBe(0); // captured pawn removed
});

test("flat 8x8: check detection", () => {
  const setup = parseSetup("4r3/8/8/8/8/8/8/4K3", 8, 8); // black rook e8, white king e1
  const g = createGame({ variant: "flat-8x8", setup });
  expect(g.isInCheck(0)).toBe(true);
  expect(g.isInCheck(1)).toBe(false); // no black king on the board
  const blocked = parseSetup("4r3/8/8/8/4P3/8/8/4K3", 8, 8); // white pawn e4 blocks the file
  const g2 = createGame({ variant: "flat-8x8", setup: blocked });
  expect(g2.isInCheck(0)).toBe(false);
});

test("flat 8x8: cannot submit without a move or while in check", () => {
  const g = createGame({ variant: "flat-8x8" });
  expect(g.canSubmitTurn()).toBe(false);
  const setup = parseSetup("4r3/8/8/8/8/8/8/4K3", 8, 8);
  const g2 = createGame({ variant: "flat-8x8", setup });
  g2.applyMove([4, 0], [4, 1]); // king steps to e2 — still on the rook's file
  expect(g2.isInCheck(0)).toBe(true);
  expect(g2.currentPlayer).toBe(0); // canSubmitTurn refused: in check, turn stays open
  g2.undo();
  expect(g2.applyMove([4, 0], [3, 0])).not.toBeNull(); // Kd1 escapes the file
  expect(g2.currentPlayer).toBe(1); // submitted, black to move
});
