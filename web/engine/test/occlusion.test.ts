import { describe, expect, test } from "bun:test";
import { gameFrom5DFEN } from "../src/notation5d";

// G4: a slider considers only boards of the colour of the board it moves
// from. Cells on opponent-colour boards and on missing boards are
// non-squares and never block; cells on same-colour boards block normally.
// Positions are 5DFEN imports; sliders start on their timeline's LATEST
// board and travel backwards, so the moves are playable, not just targets.

const EMPTY = "k7/8/8/8/8/8/8/7K"; // black king a8, white king h1
const ROOK = "k7/8/8/8/8/8/8/R6K"; // + white rook a1

describe("occlusion along T (G4)", () => {
  test("a piece on an opponent-colour board in between does not block", () => {
    // Black pawn on a1@(0,3) — a BLACK board. The white rook on a1@(0,4)
    // sliding back along T ignores it: (0,2) and (0,0) are reachable.
    const g = gameFrom5DFEN(
      `(0T0)${EMPTY} (0T1)${EMPTY} (0T2)${EMPTY} (0T3)k7/8/8/8/8/8/8/p6K (0T4)${ROOK}:w`,
    );
    const targets = g.targets([0, 0, 0, 4])!;
    expect(targets).toContainEqual([0, 0, 0, 2]);
    expect(targets).toContainEqual([0, 0, 0, 0]);
    expect(g.canMakeMove([0, 0, 0, 4], [0, 0, 0, 0])).not.toBeNull();
  });

  test("a piece on an own-colour board in between blocks", () => {
    // White pawn on a1@(0,2) — a WHITE board. The rook can still reach
    // (0,3), but nothing beyond the pawn, and not the pawn's own square.
    const g = gameFrom5DFEN(
      `(0T0)${EMPTY} (0T1)${EMPTY} (0T2)k7/8/8/8/8/8/8/P6K (0T3)${EMPTY} (0T4)${ROOK}:w`,
    );
    const targets = g.targets([0, 0, 0, 4])!;
    expect(targets).toContainEqual([0, 0, 0, 3]);
    expect(targets).not.toContainEqual([0, 0, 0, 2]);
    expect(targets).not.toContainEqual([0, 0, 0, 1]);
    expect(targets).not.toContainEqual([0, 0, 0, 0]);
    expect(g.canMakeMove([0, 0, 0, 4], [0, 0, 0, 0])).toBeNull();
  });

  test("missing boards along T are non-squares and do not block", () => {
    // No (0,1) or (0,3) nodes at all: the rook crosses the gap.
    const g = gameFrom5DFEN(`(0T0)${EMPTY} (0T2)${EMPTY} (0T4)${ROOK}:w`);
    expect(g.targets([0, 0, 0, 4])).toContainEqual([0, 0, 0, 0]);
    expect(g.canMakeMove([0, 0, 0, 4], [0, 0, 0, 0])).not.toBeNull();
  });

  test("a diagonal slider crossing an opponent-colour board is not blocked by its pieces", () => {
    // Bishop c1@(0,2) to e1@(0,0): a (x,T) diagonal, dx=+2 dt=-2. The path
    // cell d1@(0,1) holds a black pawn, but (0,1) is a black board — a
    // non-square for this bishop.
    const g = gameFrom5DFEN(
      `(0T0)k7/8/8/8/8/8/8/K7 (0T1)k7/8/8/8/8/8/8/K2p4 (0T2)k7/8/8/8/8/8/8/K1B5:w`,
    );
    expect(g.targets([2, 0, 0, 2])).toContainEqual([4, 0, 0, 0]);
    expect(g.canMakeMove([2, 0, 0, 2], [4, 0, 0, 0])).not.toBeNull();
  });
});
describe("occlusion along L (G4)", () => {
  // A board's colour is its t parity, so a pure-L slide stays on boards of
  // one colour: pieces on intermediate timelines block (any colour of
  // piece), and a missing timeline is a gap that does not block.
  test("an enemy piece on the intermediate timeline blocks, and is itself capturable", () => {
    const g = gameFrom5DFEN(`(0T0)${ROOK} (1T0)k7/8/8/8/8/8/8/p6K (2T0)${EMPTY}:w`);
    const targets = g.targets([0, 0, 0, 0])!;
    expect(targets).toContainEqual([0, 0, 1, 0]); // capture the blocker
    expect(targets).not.toContainEqual([0, 0, 2, 0]); // but not beyond it
    expect(g.canMakeMove([0, 0, 0, 0], [0, 0, 1, 0])).not.toBeNull();
    expect(g.canMakeMove([0, 0, 0, 0], [0, 0, 2, 0])).toBeNull();
  });

  test("an own piece on the intermediate timeline blocks", () => {
    const g = gameFrom5DFEN(`(0T0)${ROOK} (1T0)k7/8/8/8/8/8/8/P6K (2T0)${EMPTY}:w`);
    const targets = g.targets([0, 0, 0, 0])!;
    expect(targets).not.toContainEqual([0, 0, 1, 0]);
    expect(targets).not.toContainEqual([0, 0, 2, 0]);
  });

  test("a gap in timelines does not block", () => {
    // Timeline +1 does not exist; the rook still reaches timeline +2.
    const g = gameFrom5DFEN(`(0T0)${ROOK} (2T0)${EMPTY}:w`);
    expect(g.targets([0, 0, 0, 0])).toContainEqual([0, 0, 2, 0]);
    expect(g.canMakeMove([0, 0, 0, 0], [0, 0, 2, 0])).not.toBeNull();
  });
});