import { describe, expect, test } from "bun:test";
import { createGame } from "../src/game";
import { parseSetup } from "../src/variants";
import { moveText } from "../src/notation";
import { formatSubmove, gameFrom5DFEN, gameTo5DFEN, submoveTo5DPGN } from "../src/notation5d";

const OPEN = "r3k2r/8/8/8/8/8/8/R3K2R"; // both kings, both rooks, clear back ranks

describe("castling: legal castles (K1)", () => {
  test("O-O: king to g1, rook hops to f1, notation O-O and 5DPGN (0T0)Kg1~", () => {
    const g = createGame({ variant: "tt-standard", setup: parseSetup(OPEN, 8, 8) });
    expect(g.targets([4, 0, 0, 0])).toContainEqual([6, 0, 0, 0]);
    const mv = g.canMakeMove([4, 0, 0, 0], [6, 0, 0, 0])!;
    expect(mv.commands).toHaveLength(2); // rook command first, king command second
    expect(formatSubmove(submoveTo5DPGN(g, mv))).toBe("(0T0)Kg1~");
    expect(g.applyMove([4, 0, 0, 0], [6, 0, 0, 0])).not.toBeNull();
    expect(moveText(g.pendingMoves[0])).toBe("O-O");
    expect(g.getPiece([6, 0, 0, 1])).toBe(1); // king g1 on the advanced board
    expect(g.getPiece([5, 0, 0, 1])).toBe(5); // rook f1
    expect(g.getPiece([4, 0, 0, 1])).toBe(0); // e1 vacated
    expect(g.getPiece([7, 0, 0, 1])).toBe(0); // h1 vacated
  });

  test("O-O-O: king to c1, rook hops to d1, notation O-O-O", () => {
    const g = createGame({ variant: "tt-standard", setup: parseSetup(OPEN, 8, 8) });
    const mv = g.applyMove([4, 0, 0, 0], [2, 0, 0, 0]);
    expect(mv).not.toBeNull();
    expect(moveText(mv!)).toBe("O-O-O");
    expect(g.getPiece([2, 0, 0, 1])).toBe(1);
    expect(g.getPiece([3, 0, 0, 1])).toBe(5);
    expect(g.getPiece([0, 0, 0, 1])).toBe(0);
  });

  test("flat game: castling works on a 2D board too", () => {
    const g = createGame({ variant: "flat-8x8", setup: parseSetup(OPEN, 8, 8) });
    expect(g.applyMove([4, 0], [6, 0])).not.toBeNull();
    expect(g.getPiece([6, 0])).toBe(1);
    expect(g.getPiece([5, 0])).toBe(5);
  });
});

describe("castling: blocked (K3, K4)", () => {
  test("blocked by a piece between king and rook", () => {
    const g = createGame({ variant: "tt-standard", setup: parseSetup("r3k2r/8/8/8/8/8/8/R3KB1R", 8, 8) }); // bishop f1
    expect(g.targets([4, 0, 0, 0]) ?? []).not.toContainEqual([6, 0, 0, 0]);
    expect(g.canMakeMove([4, 0, 0, 0], [6, 0, 0, 0])).toBeNull();
  });

  test("blocked when the king is in check ON the castle board", () => {
    const g = createGame({ variant: "tt-standard", setup: parseSetup("k3r3/8/8/8/8/8/8/R3K2R", 8, 8) }); // Re8 x-rays e1
    expect(g.isInCheck(0)).toBe(true);
    expect(g.canMakeMove([4, 0, 0, 0], [6, 0, 0, 0])).toBeNull();
    expect(g.canMakeMove([4, 0, 0, 0], [2, 0, 0, 0])).toBeNull();
  });

  test("blocked when the king passes through an attacked square; the other side stays legal", () => {
    const g = createGame({ variant: "tt-standard", setup: parseSetup("k4r1r/8/8/8/8/8/8/R3K2R", 8, 8) }); // Rf8 covers f1
    expect(g.canMakeMove([4, 0, 0, 0], [6, 0, 0, 0])).toBeNull();
    expect(g.canMakeMove([4, 0, 0, 0], [2, 0, 0, 0])).not.toBeNull();
  });

  test("ALLOWED when the only check is temporal: the prohibition is not generalized (K4)", () => {
    // Black bishop on timeline +1's board attacks e1@(0,0) along the (x,L)
    // diagonal — a real pass-test check — but no black piece on (0,0)
    // attacks e1, f1 or g1, so White may still castle.
    const g = gameFrom5DFEN("(0T0)k7/8/8/8/8/8/8/8/R3K2R (1T0)k7/8/8/8/8/8/8/8/3b4:w");
    expect(g.isInCheck(0)).toBe(true);
    const mv = g.applyMove([4, 0, 0, 0], [6, 0, 0, 0]);
    expect(mv).not.toBeNull();
    expect(g.getPiece([6, 0, 0, 1])).toBe(1);
    expect(g.getPiece([5, 0, 0, 1])).toBe(5);
  });
});

describe("castling: unmoved rights (K2)", () => {
  test("blocked after the king moved away and back", () => {
    const g = createGame({ variant: "tt-standard", setup: parseSetup(OPEN, 8, 8) });
    g.applyMove([4, 0, 0, 0], [4, 1, 0, 0]); g.submitTurn(); // Ke2
    g.applyMove([4, 7, 0, 1], [4, 6, 0, 1]); g.submitTurn(); // Ke7
    g.applyMove([4, 1, 0, 2], [4, 0, 0, 2]); // Ke1 again — but it has moved
    expect(g.canMakeMove([4, 0, 0, 2], [6, 0, 0, 2])).toBeNull();
    expect(g.canMakeMove([4, 0, 0, 2], [2, 0, 0, 2])).toBeNull();
  });

  test("blocked on the side whose rook moved; the other side keeps its rights", () => {
    const g = createGame({ variant: "tt-standard", setup: parseSetup(OPEN, 8, 8) });
    g.applyMove([7, 0, 0, 0], [7, 1, 0, 0]); g.submitTurn(); // 1. Rh2
    g.applyMove([4, 7, 0, 1], [4, 6, 0, 1]); g.submitTurn(); // 1... Ke7
    g.applyMove([7, 1, 0, 2], [7, 0, 0, 2]); g.submitTurn(); // 2. Rh1 — the h-rook has moved
    g.applyMove([4, 6, 0, 3], [4, 5, 0, 3]); g.submitTurn(); // 2... Ke6
    expect(g.canMakeMove([4, 0, 0, 4], [6, 0, 0, 4])).toBeNull();       // O-O blocked (h-rook moved)
    expect(g.canMakeMove([4, 0, 0, 4], [2, 0, 0, 4])).not.toBeNull();  // O-O-O still allowed (a-rook unmoved)
  });

  test("a common king cannot castle", () => {
    const g = createGame({ variant: "tt-standard", setup: parseSetup("k7/8/8/8/8/8/8/R3C2R", 8, 8) });
    expect(g.canMakeMove([4, 0, 0, 0], [6, 0, 0, 0])).toBeNull();
    expect(g.canMakeMove([4, 0, 0, 0], [2, 0, 0, 0])).toBeNull();
  });
});

describe("castling: variant rooks (K5)", () => {
  test("any same-rank rook at least 2 squares away: rook on b1", () => {
    const g = createGame({ variant: "tt-standard", setup: parseSetup("k7/8/8/8/8/8/8/1R2K3", 8, 8) });
    const mv = g.applyMove([4, 0, 0, 0], [2, 0, 0, 0]);
    expect(mv).not.toBeNull();
    expect(moveText(mv!)).toBe("O-O-O");
    expect(g.getPiece([2, 0, 0, 1])).toBe(1); // king c1
    expect(g.getPiece([3, 0, 0, 1])).toBe(5); // rook d1 (the traversed square)
    expect(g.getPiece([1, 0, 0, 1])).toBe(0); // b1 vacated
  });

  test("rook exactly 2 away: the king lands on the rook's square", () => {
    const g = createGame({ variant: "tt-standard", setup: parseSetup("k7/8/8/8/8/8/8/4K1R1", 8, 8) }); // rook g1
    const mv = g.applyMove([4, 0, 0, 0], [6, 0, 0, 0]);
    expect(mv).not.toBeNull();
    expect(moveText(mv!)).toBe("O-O");
    expect(g.getPiece([6, 0, 0, 1])).toBe(1); // king on g1, not erased by the rook command
    expect(g.getPiece([5, 0, 0, 1])).toBe(5); // rook on f1
  });
});

describe("castling: moved state survives 5DFEN (K2, N3)", () => {
  test("a `K+` king has no castling rights; an `R+` rook loses only its side", () => {
    const kingMoved = gameFrom5DFEN("(0T0)k7/8/8/8/8/8/8/8/R3K+2R:w");
    expect(kingMoved.canMakeMove([4, 0, 0, 0], [6, 0, 0, 0])).toBeNull();
    expect(kingMoved.canMakeMove([4, 0, 0, 0], [2, 0, 0, 0])).toBeNull();
    const rookMoved = gameFrom5DFEN("(0T0)k7/8/8/8/8/8/8/8/R+3K2R:w");
    expect(rookMoved.canMakeMove([4, 0, 0, 0], [2, 0, 0, 0])).toBeNull();
    expect(rookMoved.canMakeMove([4, 0, 0, 0], [6, 0, 0, 0])).not.toBeNull();
  });

  test("round trip: a played game exports `+` marks and re-imports with rights intact", () => {
    const g = createGame({ variant: "tt-standard", setup: parseSetup(OPEN, 8, 8) });
    g.applyMove([0, 0, 0, 0], [0, 2, 0, 0]); g.submitTurn(); // Ra3 (the a-rook has moved)
    g.applyMove([4, 7, 0, 1], [4, 6, 0, 1]); g.submitTurn(); // Ke7
    const fen = gameTo5DFEN(g);
    expect(fen).toContain("R+");
    const g2 = gameFrom5DFEN(fen);
    expect(gameTo5DFEN(g2)).toBe(fen); // stable, marks included
    expect(g2.canMakeMove([4, 0, 0, 2], [6, 0, 0, 2])).not.toBeNull(); // kingside rights survived
    expect(g2.canMakeMove([4, 0, 0, 2], [2, 0, 0, 2])).toBeNull(); // the a-rook is on a3, not a castle rook
  });
});