import { test, expect } from "bun:test";
import { boardSvg, carouselCellPx, fitCellPx, glyph, sqName, zoomCellPx } from "../src/render";

test("fitCellPx: a single board is capped at 340px and fits both axes", () => {
  expect(fitCellPx(570, 800, 1, 1, 20)).toBe(340); // 570px split-view pane: NOT 540
  expect(fitCellPx(390, 700, 1, 1, 12)).toBe(330); // 390px phone: board + 44px label = pane
  expect(fitCellPx(1600, 900, 3, 2, 20)).toBe(340); // wide desktop still capped
  expect(fitCellPx(570, 800, 6, 1, 20)).toBe(68); // many columns: shrink until the axis column fits too
  expect(fitCellPx(570, 800, 10, 1, 20)).toBe(64); // absolute floor
  expect(fitCellPx(1200, 600, 2, 4, 20)).toBe(92); // tall grid shrinks until it fits vertically
});

test("boardSvg hides coordinate labels on small cells, shows them on large ones", () => {
  const pieces = new Array(64).fill(0);
  expect(boardSvg({ pieces, labels: true, cellPx: 96 })).not.toContain('class="lb"');
  expect(boardSvg({ pieces, labels: true, cellPx: 200 })).toContain('class="lb"');
  expect(boardSvg({ pieces, labels: true })).toContain('class="lb"'); // flat board: no cellPx, always labelled
  const dots = boardSvg({ pieces, targets: new Set([0]) });
  expect(dots).toContain('r="0.19"'); // target dots are the selection language now, drawn bigger
});

test("zoomCellPx: zoomed board fits pane width and height, max 640", () => {
  expect(zoomCellPx(570, 800)).toBe(546);
  expect(zoomCellPx(1600, 1000)).toBe(640);
  expect(zoomCellPx(390, 500)).toBe(366);
});

test("carouselCellPx: 1.5 board widths fit the pane (board + quarter-peek each side)", () => {
  expect(carouselCellPx(554)).toBe(338); // 570px pane: board 346 + gaps/peeks = 554
  expect(carouselCellPx(374)).toBe(218); // 390px phone
  expect(carouselCellPx(1200)).toBe(420); // cap: never a wall-sized board
  expect(carouselCellPx(200)).toBe(120); // floor
});

test("sqName maps coordinates to algebraic squares", () => {
  expect(sqName(0, 0)).toBe("a1");
  expect(sqName(7, 7)).toBe("h8");
  expect(sqName(4, 3)).toBe("e4");
});

test("glyph: solid glyph for both colours (CSS paints .pc.w / .pc.b)", () => {
  expect(glyph(1)).toBe("\u265A"); // king glyph, both colours
  expect(glyph(65)).toBe("\u265A");
  expect(glyph(6)).toBe("\u265F"); // pawn glyph, both colours
  expect(glyph(70)).toBe("\u265F");
  expect(glyph(30)).toBe(""); // ghost pawn is not a piece
  expect(glyph(94)).toBe("");
});

test("glyph: royal queen and common king have their own glyphs, not the pawn fallback", () => {
  expect(glyph(16)).toBe("\u265B"); // royal queen, both colours
  expect(glyph(80)).toBe("\u265B");
  expect(glyph(17)).toBe("\u265A"); // common king, both colours
  expect(glyph(81)).toBe("\u265A");
});

test("boardSvg never draws a ghost pawn: type 30 is invisible on every board", () => {
  const pieces = new Array(64).fill(0);
  pieces[4 + 8 * 2] = 30; // ghost pawn e3
  pieces[4 + 8 * 1] = 6; // a real pawn e2, for contrast
  const svg = boardSvg({ pieces });
  expect(svg).not.toContain("ghost-ring");
  expect(svg).not.toContain("ghost-txt");
  expect(svg).not.toContain("e.p.");
  expect((svg.match(/<text class="pc /g) ?? []).length).toBe(1); // only the real pawn
});

test("boardSvg renders a 5x5 board for the 5x5 variants", () => {
  const pieces = new Array(25).fill(0);
  pieces[4 + 5 * 1] = 6; // white pawn e2
  pieces[0] = 5; // white rook a1
  const svg = boardSvg({ pieces, dx: 5, dy: 5, labels: true, sqAttr: true });
  expect((svg.match(/data-sq=/g) ?? []).length).toBe(25);
  expect(svg).toContain('viewBox="-0.02 -0.02 5.04 5.04"');
  expect(svg).toContain('data-sq="4,4"');
  expect(svg).not.toContain('data-sq="5,0"');
  expect(svg).not.toContain('data-sq="7,7"');
  expect((svg.match(/<text class="pc /g) ?? []).length).toBe(2);
  const flipped = boardSvg({ pieces, dx: 5, dy: 5, flip: true });
  expect(flipped).toContain('viewBox="-0.02 -0.02 5.04 5.04"');
});

test("boardSvg arrows: spatial is a straight in-board line, jump curves, preview is dimmed", () => {
  const pieces = new Array(64).fill(0);
  const spatial = boardSvg({ pieces, arrows: [{ from: 12, to: 28, kind: "spatial" }] });
  expect(spatial).toContain('<line class="arr arr-spatial" pathLength="1"');
  const jump = boardSvg({ pieces, arrows: [{ from: 12, to: 28, kind: "jump" }] });
  expect(jump).toContain('<path class="arr arr-jump" pathLength="1"');
  const prev = boardSvg({ pieces, arrows: [{ from: 12, to: 28, kind: "spatial", preview: true }] });
  expect(prev).toContain("arr-preview");
  const slid = boardSvg({ pieces: (() => { const p = new Array(64).fill(0); p[28] = 6; return p; })(), anim: { from: 12, to: 28 } });
  expect(slid).toContain("animateTransform");
  expect(boardSvg({ pieces })).not.toContain("animateTransform");
});

test("boardSvg 5x5 arrow geometry uses dx for index and flip math", () => {
  const pieces = new Array(25).fill(0);
  const svg = boardSvg({ pieces, dx: 5, dy: 5, arrows: [{ from: 4 + 5 * 1, to: 4 + 5 * 3, kind: "spatial" }] });
  expect(svg).toContain('x1="4.5" y1="3.5" x2="4.5" y2="1.5"'); // e2 -> e4 on a 5-wide board
  const fl = boardSvg({ pieces, dx: 5, dy: 5, flip: true, arrows: [{ from: 4 + 5 * 1, to: 4 + 5 * 3, kind: "spatial" }] });
  expect(fl).toContain('x1="0.5" y1="1.5" x2="0.5" y2="3.5"');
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

test("boardSvg marks targets (dot / capture ring), last move and check", () => {
  const pieces = new Array(64).fill(0);
  pieces[4 + 8 * 7] = 65; // black king e8
  const svg = boardSvg({ pieces, targets: new Set([4 + 8 * 7]), captures: new Set([4 + 8 * 7]), check: 4 + 8 * 7 });
  expect(svg).toContain("capring");
  expect(svg).toContain('class="sq d tgt chk"');
  const svg2 = boardSvg({ pieces, targets: new Set([0]) });
  expect(svg2).toContain("tgt-dot");
  const svg3 = boardSvg({ pieces, last: new Set([4]) });
  expect(svg3).toContain('class="sq l last"');
});

test("boardSvg has no phantom projection: off-board targets are drawn on their own boards", () => {
  const pieces = new Array(64).fill(0);
  const idx = 6 + 8 * 2; // g3
  const svg = boardSvg({ pieces, targets: new Set([idx]) });
  expect(svg).not.toContain("phantom-ring");
  expect(svg).not.toContain("ghostpc");
  expect(svg).not.toContain("data-phantom-tags");
  expect(svg).toContain("tgt-dot"); // same square may keep its normal target dot
  expect((svg.match(/<text class="pc /g) ?? []).length).toBe(0); // ghost is not counted as a piece
});

test("boardSvg badge: a selected piece announces its time-travel target count", () => {
  const pieces = new Array(64).fill(0);
  const svg = boardSvg({ pieces, badge: { idx: 6, text: "⟲2" } });
  expect(svg).toContain('class="ttbadge"');
  expect(svg).toContain("⟲2");
  expect(svg).toContain('x="6.96"'); // top-right corner of g1
  expect(boardSvg({ pieces })).not.toContain("ttbadge");
});
