import { test, expect } from "bun:test";
import { createGame } from "../src/game";
import { Rules } from "../src/rules";

test("drop-mode helpers match RuleSet.cs (generateCaptureCommand / IsDrop)", () => {
  const g = createGame({ variant: "tt-standard" });
  const rules = new Rules(g.rules.palette, { timeIndex: 3, allowDrops: true, dropsIndex: 2 });
  const cap = rules.generateCaptureCommand(70, [4, 4, 0, 0]); // black pawn captured
  expect(cap).not.toBeNull();
  expect(cap!.pfrom).toBe(6); // (70 + 64) % 128 -> white pawn into white hand
  expect(cap!.pto).toBe(0);
  expect(cap!.from).toEqual([0, 0, 2, 0]); // coordinate[dropsIndex] = 2 * piece_color
  expect(rules.generateCaptureCommand(0, [0, 0, 0, 0])).toBeNull();
  // allowDrops off: no capture command (v1 default)
  expect(g.rules.generateCaptureCommand(70, [4, 4, 0, 0])).toBeNull();
});
