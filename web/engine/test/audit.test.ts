import { describe, expect, test } from "bun:test";
import { buildWesternPalette } from "../src/palette";
import { PT } from "../src/types";
import { Singularity } from "../src/multiverse";

describe("audit: Western shogi pieces (Western.cs ids 32..41)", () => {
  const palette = buildWesternPalette([8, 8, 32, 32], {
    isTimeTravel: true,
    useForwardLateral: false,
    allowPromotion: true,
  });

  test("all shogi ids are assigned", () => {
    for (const id of [32, 33, 34, 35, 36, 37, 38, 39, 40, 41]) {
      expect(palette[id]).not.toBeNull();
    }
  });

  test("Shogi King is a range-1 all-agonal piece", () => {
    const k = palette[PT.SHOGI_KING]!;
    expect(k.name).toBe("Shogi King");
    expect(k.range).toBe(1);
    expect(k.moves.length).toBe(80); // sum_{k=1..4} C(4,k) * 2^k = 3^4 - 1
  });

  test("Gold/Silver carry their C# subpieces and colour vectors", () => {
    expect(palette[PT.GOLD]!.subpieces?.[0].id).toBe(PT.CROSS);
    expect(palette[PT.SILVER]!.subpieces?.[0].id).toBe(PT.EX);
    expect(palette[PT.GOLD]!.colorModifiers).toEqual([[0, 1, 0, 1]]);
    expect(palette[PT.SILVER]!.directExclusions).toEqual([[1, 0, 1, 0]]);
  });

  test("sKnight has no moves; Lance is nonoccluded", () => {
    expect(palette[PT.S_KNIGHT]!.moves).toEqual([]);
    expect(palette[PT.LANCE]!.conditions).toEqual([4]);
  });
});

describe("audit: Singularity.GetStrip ignores time_index", () => {
  test("strip walks every intermediate square on a flat board", () => {
    const mv = new Singularity([8, 8], 1);
    const setup = new Array(64).fill(0);
    setup[0 + 8 * 1] = 5; // rook at (0,1)
    mv.initializeMultiverse(setup);
    expect(mv.getStrip([0, 0], [0, 3], 1)).toEqual([5, 0, 0]);
  });
});