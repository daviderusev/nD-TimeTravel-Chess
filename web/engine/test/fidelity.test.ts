import { describe, expect, test } from "bun:test";
import { createGame } from "../src/game";
import { parseSetup } from "../src/variants";
import { gameFrom5DFEN } from "../src/notation5d";
import type { MVTime } from "../src/multiverse";
import type { Move } from "../src/rules";

describe("fidelity: Present-only submission", () => {
  test("a future playable board is optional: it neither is required nor blocks submission", () => {
    const g = createGame({ variant: "tt-standard" });
    g.applyMove([6, 0, 0, 0], [5, 2, 0, 0]); // 1. Nf3
    g.submitTurn();
    g.applyMove([6, 7, 0, 1], [5, 5, 0, 1]); // 1... Nf6
    g.submitTurn();
    g.applyMove([5, 2, 0, 2], [6, 2, 0, 0]); // 2. Nf3>g3@(0,0): branches to L+1, origin advances to t3
    // the Present is recomputed after the sub-move: it is dragged back to t1,
    // and the new Present board is Black's, so White may submit at once
    expect((g.mv as MVTime).presentTime()).toBe(1);
    expect(g.pendingBoards(0)).toEqual([]);
    expect(g.canSubmitTurn()).toBe(true);
    expect(g.submitTurn()).toBe(true);
    // Black must play only the Present board (1,1); (0,3) is Black's too but
    // lies beyond the Present, so it is optional
    expect(g.pendingBoards(1)).toEqual([{ m: 1, t: 1 }]);
    expect(g.optionalBoards(1)).toContainEqual({ m: 0, t: 3 });
    expect(g.applyMove([6, 7, 1, 1], [5, 5, 1, 1])).not.toBeNull(); // Ng8-f6 on (1,1)
    expect(g.optionalBoards(1)).toContainEqual({ m: 0, t: 3 }); // still unplayed
    expect(g.canSubmitTurn()).toBe(true); // and not blocking submission
    expect(g.submitTurn()).toBe(true);
    expect(g.pendingBoards(0)).toEqual([{ m: 1, t: 2 }]);
  });

  test("an inactive timeline counts neither for the Present nor as a required board", () => {
    // Rebuilt via loadHistory (the save/load path): White branches twice,
    // Black never branches, so White's second timeline (L+2) is inactive.
    const g = createGame({ variant: "tt-standard" });
    const turns: Move[][] = [
      [{ commands: [{ pfrom: 4, pto: 0, from: [6, 0, 0, 0], to: [5, 2, 0, 0] }] }],
      [{ commands: [{ pfrom: 68, pto: 0, from: [6, 7, 0, 1], to: [5, 5, 0, 1] }] }],
      [{ commands: [{ pfrom: 4, pto: 0, from: [5, 2, 0, 2], to: [7, 2, 0, 0] }] }],
      [{ commands: [{ pfrom: 68, pto: 0, from: [6, 7, 1, 1], to: [5, 5, 1, 1] }] }],
      [{ commands: [{ pfrom: 4, pto: 6, from: [7, 2, 1, 2], to: [5, 1, 0, 0] }] }],
    ];
    g.loadHistory(turns);
    const mv = g.mv as MVTime;
    expect(mv.timelines()).toEqual([
      [0, 3],
      [1, 3],
      [2, 1],
    ]);
    expect(mv.isActiveTimeline(1)).toBe(true);
    expect(mv.isActiveTimeline(2)).toBe(false);
    expect(mv.presentTime()).toBe(3); // the inactive (2,1) board does not drag the Present back
    expect(g.currentPlayer).toBe(1);
    expect(g.pendingBoards(1)).toEqual([
      { m: 0, t: 3 },
      { m: 1, t: 3 },
    ]);
  });
});

describe("fidelity: check as the pass test", () => {
  test("a king in check on its OWN board counts: the turn cannot be submitted until it is resolved", () => {
    const setup = parseSetup("k3r3/8/8/8/8/8/8/4K3", 8, 8); // black Ke8? no: black king a8, rook e8, white king e1
    const g = createGame({ variant: "tt-standard", setup });
    expect(g.isInCheck(0)).toBe(true); // the Unity reference exempted this board; the pass test does not
    expect(g.checkBoards(0)).toEqual([expect.objectContaining({ m: 0, t: 0 })]);
    expect(g.applyMove([4, 0, 0, 0], [4, 1, 0, 0])).not.toBeNull(); // Ke2: still on the rook's file
    expect(g.isInCheck(0)).toBe(true);
    expect(g.canSubmitTurn()).toBe(false);
    g.undo();
    expect(g.applyMove([4, 0, 0, 0], [3, 0, 0, 0])).not.toBeNull(); // Kd1 escapes the file
    expect(g.canSubmitTurn()).toBe(true);
  });

  test("a royal queen is royal and a common king is not", () => {
    const ySetup = parseSetup("k3r3/8/8/8/8/8/8/4Y3", 8, 8); // white royal queen e1 under the e8 rook
    const gy = createGame({ variant: "tt-standard", setup: ySetup });
    expect(gy.getPiece([4, 0, 0, 0])).toBe(16);
    expect(gy.isInCheck(0)).toBe(true);
    const cSetup = parseSetup("k3r3/8/8/8/8/8/8/4C3", 8, 8); // white common king e1: not a royal
    const gc = createGame({ variant: "tt-standard", setup: cSetup });
    expect(gc.getPiece([4, 0, 0, 0])).toBe(17);
    expect(gc.isInCheck(0)).toBe(false);
  });

  test("check with a spatial escape is neither mate nor softmate", () => {
    const setup = parseSetup("k3r3/8/8/8/8/8/8/4K3", 8, 8);
    const g = createGame({ variant: "tt-standard", setup });
    expect(g.isInCheck(0)).toBe(true);
    expect(g.gameOver()).toBeNull();
    expect(g.isSoftmate(0)).toBe(false); // Kd1 resolves it without branching
  });
});

describe("fidelity: softmate", () => {
  test("in check, escapes only by branching into the past: softmate, and not a result", () => {
    // Rebuilt for the corrected geometry (G3). The old position relied on
    // the doubled-time quirk: its escape was the king stepping 1 in T,
    // which used to land 2 plies back on (0,0). Now a 1-in-T step lands on
    // the opponent's board (illegal), so that position is plain checkmate.
    // Here the skeleton is the same — White Kg1 boxed in by f2/g2/h2 pawns,
    // Ra1+ along the rank, f1/h1 covered, no capture and no block — but the
    // only resolving move is the king stepping one TIMELINE sideways onto
    // board (1,2). Timeline 1's latest board is (1,4), so (1,2) is a past
    // board: the step splits a new timeline (which is born inactive, so
    // the escaped king is not scanned there). Every non-branching move
    // leaves the king in check on the advanced board (0,3).
    const g = gameFrom5DFEN(
      "(0T0)k7/8/8/8/8/8/8/4K3 (0T1)k7/8/8/8/8/8/8/4K3 (0T2)k7/8/8/8/8/8/5PPP/r5K1 " +
      "(1T0)k7/8/8/8/8/8/8/4K3 (1T1)k7/8/8/8/8/8/8/4K3 (1T2)k7/8/8/8/8/8/8/4K3 " +
      "(1T3)k7/8/8/8/8/8/8/4K3 (1T4)k7/8/8/8/8/8/8/4K3:w",
    );
    expect((g.mv as MVTime).timelines()).toEqual([
      [0, 2],
      [1, 4],
    ]);
    expect(g.currentPlayer).toBe(0);
    expect(g.pendingBoards(0)).toEqual([{ m: 0, t: 2 }]);
    expect(g.isInCheck(0)).toBe(true);
    expect(g.gameOver()).toBeNull(); // softmate is not a result
    expect(g.isSoftmate(0)).toBe(true);
    expect(g.isSoftmate(1)).toBe(false);
    // a spatial step does not resolve the check: Kf1 is playable mid-turn
    // but the turn cannot be submitted with the rook still on the rank
    expect(g.applyMove([6, 0, 0, 2], [5, 0, 0, 2])).not.toBeNull(); // Kf1
    expect(g.canSubmitTurn()).toBe(false);
    g.undo();
    // the branching escape: Kg1 steps sideways onto the past board (1,2)
    expect(g.applyMove([6, 0, 0, 2], [6, 0, 1, 2])).not.toBeNull();
    expect((g.mv as MVTime).timelines()).toEqual([
      [0, 3],
      [1, 4],
      [2, 3],
    ]);
    expect(g.canSubmitTurn()).toBe(true);
    expect(g.submitTurn()).toBe(true);
    expect(g.currentPlayer).toBe(1);
  });
});