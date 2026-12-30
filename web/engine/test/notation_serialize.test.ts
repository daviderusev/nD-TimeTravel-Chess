import { test, expect } from "bun:test";
import { createGame } from "../src/game";
import { moveText, commandText, turnText, squareName, coordText } from "../src/notation";
import { serializeTurns, deserializeTurns, serializeMoves, deserializeMoves } from "../src/serialize";

test("notation: opening knight move text (TT: same board)", () => {
  const g = createGame({ variant: "tt-standard" });
  const mv = g.applyMove([6, 0, 0, 0], [5, 2, 0, 0])!;
  expect(mv).not.toBeNull();
  expect(moveText(mv)).toBe("Ng1→f3 m0·t0");
  expect(commandText(mv.commands[0])).toContain("Ng1");
  expect(squareName(4, 1)).toBe("e2");
});

test("notation: pawn double step shows ghost placement, capture shows x", () => {
  const g = createGame({ variant: "flat-8x8" });
  const mv = g.applyMove([4, 1], [4, 3])!; // e2-e4
  expect(moveText(mv)).toBe("Pe2→e4 gh@e3");
  g.applyMove([0, 6], [0, 4]); // a7-a5
  g.applyMove([4, 3], [4, 4]); // e5
  g.applyMove([3, 6], [3, 4]); // d7-d5 (ghost at d6)
  const cap = g.applyMove([4, 4], [3, 5]); // exd6 e.p. — must answer at once
  expect(moveText(cap!)).toContain("x");
  expect(moveText(cap!)).toContain("e.p.");
});

test("notation: time-travel move includes both boards", () => {
  const g = createGame({ variant: "tt-standard" });
  g.applyMove([6, 0, 0, 0], [5, 2, 0, 0]); g.submitTurn();
  g.applyMove([6, 7, 0, 1], [5, 5, 0, 1]); g.submitTurn();
  const mv = g.applyMove([5, 2, 0, 2], [7, 2, 0, 0])!;
  expect(mv).not.toBeNull();
  const text = moveText(mv);
  expect(text).toContain("Nf3→h3");
  expect(text).toContain("m0·t2→m0·t0");
  expect(coordText([4, 1, 0, 2])).toBe("e2@m0·t2");
  expect(turnText([mv])).toBe(text);
});

test("serialize: round trip preserves turns, moves and commands", () => {
  const g = createGame({ variant: "tt-standard" });
  g.applyMove([6, 0, 0, 0], [5, 2, 0, 0]); g.submitTurn();
  g.applyMove([6, 7, 0, 1], [5, 5, 0, 1]); g.submitTurn();
  g.applyMove([5, 2, 0, 2], [7, 2, 0, 0]); g.submitTurn();
  const ints = serializeTurns(g.turns);
  expect(ints.length).toBeGreaterThan(0);
  const back = deserializeTurns(ints);
  expect(back.length).toBe(g.turns.length);
  expect(JSON.stringify(back)).toBe(JSON.stringify(g.turns));
  // second round trip is stable
  expect(JSON.stringify(deserializeTurns(serializeTurns(back)))).toBe(JSON.stringify(back));
});

test("serialize: pending moves round trip (flat pawn double step has 2 commands)", () => {
  const g = createGame({ variant: "flat-8x8" });
  const mv = g.applyMove([4, 1], [4, 3])!;
  const ints = serializeMoves([mv]);
  const back = deserializeMoves(ints);
  expect(back.length).toBe(1);
  expect(back[0].commands.length).toBe(2);
  expect(JSON.stringify(back[0])).toBe(JSON.stringify(mv));
});

test("serialize: format matches Unity History.Serialized() record shape", () => {
  const g = createGame({ variant: "flat-8x8" });
  g.applyMove([4, 1], [4, 3]);
  const ints = serializeTurns(g.turns);
  // first record: len 11, turn 0, move 0, pfrom 6 (white pawn), pto 0, fromLen 2, x=4, y=1, toLen 2, x=4, y=3
  expect(ints[0]).toBe(11);
  expect(ints.slice(1, 6)).toEqual([0, 0, 6, 0, 2]);
  expect(ints.slice(6, 8)).toEqual([4, 1]);
  expect(ints[8]).toBe(2);
  expect(ints.slice(9, 11)).toEqual([4, 3]);
  // second record is the ghost pawn command (record 1 starts at index ints[0])
  const second = ints[0];
  expect(ints[second]).toBe(11);
  expect(ints[second + 3]).toBe(30); // ghost pawn
});
