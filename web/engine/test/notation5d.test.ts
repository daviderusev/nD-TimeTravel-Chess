import { describe, expect, test } from "bun:test";
import { createGame } from "../src/game";
import { format5DPGN, formatSubmove, gameFrom5DFEN, gameTo5DFEN, parse5DFEN, parse5DPGN, parseSubmove, submoveTo5DPGN } from "../src/notation5d";

describe("5DFEN", () => {
  test("initial TT position exports in community format", () => {
    const g = createGame({ variant: "tt-standard" });
    expect(gameTo5DFEN(g)).toBe("(0T0)rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR:w");
  });

  test("flat position exports without a board prefix", () => {
    const g = createGame({ variant: "flat-8x8" });
    expect(gameTo5DFEN(g)).toBe("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR:w");
  });

  test("round trip through a branched multiverse preserves boards, turn and queue", () => {
    const g = createGame({ variant: "tt-standard" });
    g.applyMove([6, 0, 0, 0], [5, 2, 0, 0]); g.submitTurn();
    g.applyMove([6, 7, 0, 1], [5, 5, 0, 1]); g.submitTurn();
    g.applyMove([5, 2, 0, 2], [6, 2, 0, 0]); // branch to L+1 (Nf3>g3@(0,0) since G3)
    const fen = gameTo5DFEN(g);
    const g2 = gameFrom5DFEN(fen);
    const boards = (gg: typeof g) => gg.mv.allNodes().map((n) => [n.m, n.t, Array.from(n.pieces)]);
    expect(boards(g2)).toEqual(boards(g));
    expect(g2.currentPlayer).toBe(g.currentPlayer);
    expect(g2.mv.timelines()).toEqual(g.mv.timelines());
    expect(g2.pendingBoards(0)).toEqual(g.pendingBoards(0));
    expect(gameTo5DFEN(g2)).toBe(fen); // second round trip is stable
  });

  test("royal queen imports as type 16 and is in check from the rook", () => {
    const g = gameFrom5DFEN("(0T0)k3r3/8/8/8/8/8/8/4Y3:w");
    expect(g.getPiece([4, 0, 0, 0])).toBe(16);
    expect(g.isInCheck(0)).toBe(true);
  });

  test("parse rejects a board whose rows disagree in width", () => {
    expect(() => parse5DFEN("(0T0)9/8/8/8/8/8/8/8:w")).toThrow();
    expect(() => parse5DFEN("(0T0)8/8/8/8/8/8/8/8")).toThrow(); // no trailer
  });
});

describe("5DPGN", () => {
  test("research example: a quiet turn round-trips", () => {
    const text = "1. (0T1)d4 / (0T1)d6";
    expect(format5DPGN(parse5DPGN(text))).toBe(text);
  });

  test("research example: a branching capture with check + Present marks round-trips", () => {
    const text = "(-1T4)Nc3>>x(0T2)c3+~";
    const s = parseSubmove(text);
    expect(s).toEqual({
      board: { l: -1, t: 4 },
      piece: "N",
      fromSquare: "c3",
      jump: ">>",
      destBoard: { l: 0, t: 2 },
      dest: "c3",
      capture: true,
      check: "+",
      present: true,
    });
    expect(formatSubmove(s)).toBe(text);
  });

  test("submoveTo5DPGN: opening pawn and knight moves are Present moves", () => {
    const g = createGame({ variant: "tt-standard" });
    const e4 = g.canMakeMove([4, 1, 0, 0], [4, 3, 0, 0])!;
    expect(formatSubmove(submoveTo5DPGN(g, e4))).toBe("(0T0)e4~");
    const nf3 = g.canMakeMove([6, 0, 0, 0], [5, 2, 0, 0])!;
    expect(formatSubmove(submoveTo5DPGN(g, nf3))).toBe("(0T0)Nf3~");
  });

  test("submoveTo5DPGN: a knight jump into the past is a branch (>>)", () => {
    const g = createGame({ variant: "tt-standard" });
    g.applyMove([6, 0, 0, 0], [5, 2, 0, 0]); g.submitTurn();
    g.applyMove([6, 7, 0, 1], [5, 5, 0, 1]); g.submitTurn();
    const mv = g.canMakeMove([5, 2, 0, 2], [6, 2, 0, 0])!;
    expect(formatSubmove(submoveTo5DPGN(g, mv))).toBe("(0T2)Nf3>>(0T0)g3~");
  });
});