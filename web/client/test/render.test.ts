import { test, expect } from "bun:test";
import { boardSvg, glyph, sqName } from "../src/render";

test("sqName maps coordinates to algebraic squares", () => {
  expect(sqName(0, 0)).toBe("a1");
  expect(sqName(7, 7)).toBe("h8");
  expect(sqName(4, 3)).toBe("e4");
});

test("glyph: white uses outlined glyphs, black solid", () => {
  expect(glyph(1)).toBe("\u2654"); // white king (outlined)
  expect(glyph(65)).toBe("\u265A"); // black king (solid)
  expect(glyph(6)).toBe("\u2659"); // white pawn
  expect(glyph(70)).toBe("\u265F"); // black pawn
});

test("boardSvg draws 64 squares, pieces only where occupied, and data-sq when clickable", () => {
  const pieces = new Array(64).fill(0);
  pieces[4 + 8 * 1] = 6; // white pawn e2
  pieces[4 + 8 * 6] = 70; // black pawn e7
  const svg = boardSvg({ pieces, selected: 4 + 8 * 1, targets: new Set([4 + 8 * 3]), captures: new Set(), labels: true, sqAttr: true });
  expect((svg.match(/data-sq=/g) ?? []).length).toBe(64);
  expect((svg.match(/<text class="pc /g) ?? []).length).toBe(2);
  expect(svg).toContain('class="sq d sel"'); // e2 is a dark square on our colouring (x+y odd? 4+1=5 → d)
  expect(svg).toContain('data-sq="4,3"');
  expect(svg).toContain('class="lb"');
});

test("boardSvg marks capture targets with a corner mark and check with a class", () => {
  const pieces = new Array(64).fill(0);
  pieces[4 + 8 * 7] = 65; // black king e8
  const svg = boardSvg({ pieces, targets: new Set([4 + 8 * 7]), captures: new Set([4 + 8 * 7]), check: 4 + 8 * 7 });
  expect(svg).toContain("capmark");
  expect(svg).toContain('class="sq d tgt chk"');
});
