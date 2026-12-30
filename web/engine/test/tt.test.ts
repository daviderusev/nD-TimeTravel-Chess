import { test, expect } from "bun:test";
import { createGame } from "../src/game";
import type { MVTime } from "../src/multiverse";

const key = (c: number[]) => c.join(",");
const set = (arr: number[][] | null) => (arr ?? []).map(key).sort();

test("TT start: one active board (m=0,t=0) and standard opening targets", () => {
  const g = createGame({ variant: "tt-standard" });
  expect(g.currentPlayer).toBe(0);
  expect(g.pendingBoards(0)).toEqual([{ m: 0, t: 0 }]);
  // e2 pawn: e3 (single), e4 (double). White pawns may not stay in place or move to missing boards.
  expect(set(g.targets([4, 1, 0, 0]))).toEqual(["4,2,0,0", "4,3,0,0"]);
  // g1 knight: f3 and h3 on the same board
  expect(set(g.targets([6, 0, 0, 0]))).toEqual(["5,2,0,0", "7,2,0,0"]);
  // a1 rook blocked
  expect(g.targets([0, 0, 0, 0])).toBeNull();
  expect(g.canSubmitTurn()).toBe(false); // nothing pending yet
});

test("TT: a standard move advances the timeline to t+1 and the turn flips on submit", () => {
  const g = createGame({ variant: "tt-standard" });
  const mv = g.applyMove([6, 0, 0, 0], [5, 2, 0, 0]); // Ng1-f3
  expect(mv).not.toBeNull();
  // clone landed on the new node, the old node is untouched
  expect(g.getPiece([5, 2, 0, 1])).toBe(4);
  expect(g.getPiece([6, 0, 0, 1])).toBe(0);
  expect(g.getPiece([5, 2, 0, 0])).toBe(0);
  expect(g.getPiece([6, 0, 0, 0])).toBe(4);
  // white has no boards left; submitting flips to black
  expect(g.pendingBoards(0)).toEqual([]);
  expect(g.canSubmitTurn()).toBe(true);
  expect(g.submitTurn()).toBe(true);
  expect(g.currentPlayer).toBe(1);
  expect(g.pendingBoards(1)).toEqual([{ m: 0, t: 1 }]);
  // black knight from the t=1 board: f6/h6 on its own board, plus f6 on the
  // t=0 board — a (2 in y, 1 in T) jump; T is a normal axis since G3, so the
  // T component lands 1 ply away, not 2
  expect(set(g.targets([6, 7, 0, 1]))).toEqual(["5,5,0,1", "6,5,0,0", "7,5,0,1"]);
  expect(g.applyMove([6, 7, 0, 1], [5, 5, 0, 1])).not.toBeNull(); // Ng8-f6
  expect(g.submitTurn()).toBe(true);
  expect(g.currentPlayer).toBe(0);
  expect(g.pendingBoards(0)).toEqual([{ m: 0, t: 2 }]);
});

test("TT: a move back in time splits a new timeline, advances both, and keeps parity rules", () => {
  const g = createGame({ variant: "tt-standard" });
  g.applyMove([6, 0, 0, 0], [5, 2, 0, 0]); // 1. Nf3 (t=1)
  g.submitTurn();
  g.applyMove([6, 7, 0, 1], [5, 5, 0, 1]); // 1... Nf6 (t=2)
  g.submitTurn();
  expect(g.currentPlayer).toBe(0);

  const from = [5, 2, 0, 2]; // white knight f3 on the present board
  const targets = g.targets(from)!;
  const keys = set(targets);
  // knight time-travel targets (G3: offsets land as written — a 1 in T is 1 ply)
  expect(keys).toContain(key([7, 2, 0, 1])); // h3 on the t=1 board (x+2, time -1)
  expect(keys).toContain(key([3, 2, 0, 1])); // d3 on the t=1 board (x-2, time -1)
  expect(keys).toContain(key([5, 4, 0, 1])); // f5 on the t=1 board (y+2, time -1)
  expect(keys).toContain(key([6, 2, 0, 0])); // g3 on the t=0 board (x+1, time -2)
  expect(keys).toContain(key([5, 3, 0, 0])); // f4 on the t=0 board (y+1, time -2)
  expect(keys).toContain(key([4, 4, 0, 2])); // e5 on the present board (x-1, y+2)
  expect(keys).toContain(key([6, 4, 0, 2])); // g5 on the present board

  const mv = g.applyMove(from, [6, 2, 0, 0]); // time-travel move to g3 on (0,0)
  expect(mv).not.toBeNull();
  // new timeline m=1 at t=1 (clone of board (0,0) + the knight), origin timeline advanced to t=3 without it
  const mvt = g.mv as MVTime;
  expect(mvt.timelines()).toEqual([
    [0, 3],
    [1, 1],
  ]);
  // C# GetPlayableNodes walks timelines in multiverse index order (0, -1, 1, -2, 2, …)
  const playable = mvt.getPlayableNodes(1)!;
  expect(playable.map((n) => [n.m, n.t])).toEqual([
    [0, 3],
    [1, 1],
  ]);
  expect(g.getPiece([6, 2, 1, 1])).toBe(4); // knight arrived
  expect(g.getPiece([5, 2, 0, 3])).toBe(0); // removed from the origin timeline's new board
  expect(g.getPiece([5, 2, 0, 2])).toBe(4); // past node unchanged
  expect(g.getPiece([4, 1, 1, 1])).toBe(6); // cloned initial position on the new timeline
  // white is done: the only present-eligible board (m=1,t=1) is black's
  expect(g.pendingBoards(0)).toEqual([]);
  expect(g.canSubmitTurn()).toBe(true);
  expect(g.submitTurn()).toBe(true);
  expect(g.currentPlayer).toBe(1);
  expect(g.pendingBoards(1)).toEqual([{ m: 1, t: 1 }]);
  // black moves on the new timeline; the m=0 timeline (t=3, white's) is beyond the present time and not required
  expect(g.applyMove([6, 7, 1, 1], [5, 5, 1, 1])).not.toBeNull(); // Ng8-f6 on (1,1)
  expect((g.mv as MVTime).timelines()).toEqual([
    [0, 3],
    [1, 2],
  ]);
  expect(g.submitTurn()).toBe(true);
  expect(g.currentPlayer).toBe(0);
  expect(g.pendingBoards(0)).toEqual([{ m: 1, t: 2 }]);
});

test("TT: undo restores the multiverse exactly", () => {
  const g = createGame({ variant: "tt-standard" });
  const before = (g.mv as MVTime).snapshot();
  g.applyMove([6, 0, 0, 0], [5, 2, 0, 0]);
  expect(g.undo()).toBe(true);
  const after = (g.mv as MVTime).snapshot();
  expect(JSON.stringify(after)).toBe(JSON.stringify(before));
  expect(g.currentPlayer).toBe(0);
  expect(g.pendingMoves.length).toBe(0);
  expect(g.getPiece([5, 2, 0, 1])).toBe(-1); // node (0,1) is gone
});

test("autoSubmitTurn: the last required move submits the turn by itself", () => {
  const g = createGame({ variant: "tt-standard", autoSubmitTurn: true });
  g.applyMove([6, 0, 0, 0], [5, 2, 0, 0]); // 1. Nf3 — the only board this turn
  expect(g.currentPlayer).toBe(1);
  expect(g.pendingMoves.length).toBe(0);
  expect(g.turns.length).toBe(1);
  g.applyMove([6, 7, 0, 1], [5, 5, 0, 1]); // 1... Nf6
  expect(g.currentPlayer).toBe(0);
  expect(g.turns.length).toBe(2);
  // default stays explicit (reference engine semantics)
  const h = createGame({ variant: "tt-standard" });
  h.applyMove([6, 0, 0, 0], [5, 2, 0, 0]);
  expect(h.currentPlayer).toBe(0);
  expect(h.canSubmitTurn()).toBe(true);
});
