import { describe, expect, test } from "bun:test";
import { createGame } from "../src/index";

// Piece codes: type + 64 * colour (white = 0, black = 1); index = x + 8*y, y = 0 is rank 1.
const K = 1, Q = 2, R = 5, P = 6;
function position(pieces: Record<number, number>) {
  const setup = new Array(64).fill(0);
  for (const [idx, p] of Object.entries(pieces)) setup[Number(idx)] = p;
  return createGame({ variant: "tt-standard", isTimeTravel: false, setup });
}

describe("game over", () => {
  test("starting position is not over", () => {
    const g = createGame({ variant: "tt-standard", isTimeTravel: false });
    expect(g.gameOver()).toBeNull();
  });

  test("back-rank mate: in check with no resolving move loses", () => {
    // White Kg1 behind f2/g2/h2 pawns; black Ra1 checks along rank 1, black Ke8.
    const g = position({ 6: K, 13: P, 14: P, 15: P, 0: R + 64, 60: K + 64 });
    expect(g.isInCheck(0)).toBe(true);
    expect(g.checkBoards(0)).toEqual([expect.objectContaining({ m: 0, t: 0 })]);
    const over = g.gameOver();
    expect(over).toEqual({ winner: 1, reason: "checkmate", player: 0 });
    // detection is pure: nothing was played or undone away
    expect(g.currentPlayer).toBe(0);
    expect(g.pendingMoves.length).toBe(0);
    expect(g.turns.length).toBe(0);
    expect(g.getPiece([6, 0])).toBe(K);
  });

  test("check with an escape square is not mate", () => {
    // White Ke1 checked down the e-file by black Re8; Kd1/Kf1 escape. Black Ka8.
    const g = position({ 4: K, 60: R + 64, 56: K + 64 });
    expect(g.isInCheck(0)).toBe(true);
    expect(g.gameOver()).toBeNull();
  });

  test("not in check with no legal move is stalemate (draw)", () => {
    // White Ka1; black Qb3 covers a2/b1/b2 without giving check; black Ke8.
    const g = position({ 0: K, 17: Q + 64, 60: K + 64 });
    expect(g.isInCheck(0)).toBe(false);
    expect(g.gameOver()).toEqual({ winner: null, reason: "stalemate", player: 0 });
  });
});
