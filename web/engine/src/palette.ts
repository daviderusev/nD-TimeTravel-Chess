/** Western piece palette, ported from Western.cs (PiecePallete/Western). */
import { PT } from "./types";
import type { Dims } from "./types";
import {
  addColorExclusion,
  addColorModifier,
  addDirectExclusion,
  addPermutable,
  addPromotion,
  generatePieceMoves,
  newPiece,
  setAgonals,
  setConditions,
  setMutualExclusions,
  setRange,
  type PieceDef,
} from "./pieces";

export interface PaletteOptions {
  isTimeTravel: boolean;
  useForwardLateral: boolean;
  allowPromotion: boolean;
}

/** All k-agonals 1..dimensionCount (PiecePallete.AllAgonals). */
function allAgonals(dimensionCount: number): number[] {
  return Array.from({ length: dimensionCount }, (_, i) => i + 1);
}

/**
 * Build the Western palette and generate every piece's move offsets.
 * Returns a 64-slot array indexed by piece type id (null where unassigned).
 */
export function buildWesternPalette(dims: Dims, opts: PaletteOptions): (PieceDef | null)[] {
  const D = dims.length;
  const isTT = opts.isTimeTravel;
  const useFL = opts.useForwardLateral;
  const allowPromotions = opts.allowPromotion;

  // forward_lateral_rule: Western.cs fills i < coordinate_length - (TT ? 2 : 0)
  const forwardLateralRule: number[][] = [new Array(D).fill(0), new Array(D).fill(0)];
  for (let i = 0; i < D - (isTT ? 2 : 0); i++) {
    forwardLateralRule[0][i] = i & 1;
    forwardLateralRule[1][i] = (i + 1) & 1;
  }

  const colorModifier = new Array(D).fill(0);
  const colorExclusion = new Array(D).fill(0);
  const directExclusion = new Array(D).fill(0);
  const promotionDistance = new Array(D).fill(0);
  for (let i = 0; i < D; i++) {
    colorModifier[i] = i & 1;
    colorExclusion[i] = -(i & 1);
    directExclusion[i] = (i + 1) & 1;
    promotionDistance[i] = -((i + 1) & 1);
  }
  if (isTT) {
    colorModifier[D - 2] = 1;
    colorModifier[D - 1] = 0;
    colorExclusion[D - 2] = -1;
    colorExclusion[D - 1] = 0;
    directExclusion[D - 2] = 0;
    directExclusion[D - 1] = 1;
    promotionDistance[D - 1] = 0;
    promotionDistance[D - 1] = -1; // faithful: the reference sets D-3 then D-1? see note below
  }

  const all = allAgonals(D);

  const King = newPiece("King", PT.KING, D);
  setAgonals(King, all);
  setRange(King, 1);
  if (useFL) setMutualExclusions(King, forwardLateralRule);

  const Queen = newPiece("Queen", PT.QUEEN, D);
  setAgonals(Queen, all);
  setConditions(Queen, [4 /* NONOCCLUDED */]);
  if (useFL) setMutualExclusions(Queen, forwardLateralRule);

  const Bishop = newPiece("Bishop", PT.BISHOP, D);
  setAgonals(Bishop, [2]);
  setConditions(Bishop, [4]);
  if (useFL) setMutualExclusions(Bishop, forwardLateralRule);

  const Knight = newPiece("Knight", PT.KNIGHT, D);
  addPermutable(Knight, [1, 2]);
  if (useFL) setMutualExclusions(Knight, forwardLateralRule);

  const Rook = newPiece("Rook", PT.ROOK, D);
  setAgonals(Rook, [1]);
  setConditions(Rook, [4]);
  if (useFL) setMutualExclusions(Rook, forwardLateralRule);

  const Pawn = newPiece("Pawn", PT.PAWN, D);
  setAgonals(Pawn, [1]);
  setRange(Pawn, 1);
  addColorModifier(Pawn, colorModifier);
  addColorExclusion(Pawn, colorExclusion);
  addDirectExclusion(Pawn, directExclusion);
  setConditions(Pawn, [3 /* NONCAPTURE */]);
  if (allowPromotions) addPromotion(Pawn, promotionDistance, PT.QUEEN);

  const PawnNonStart = newPiece("Pawn NonStart", PT.PAWN_NONSTART, D);
  setAgonals(PawnNonStart, [1]);
  setRange(PawnNonStart, 1);
  addColorModifier(PawnNonStart, colorModifier);
  addColorExclusion(PawnNonStart, colorExclusion);
  addDirectExclusion(PawnNonStart, directExclusion);
  setConditions(PawnNonStart, [3]);
  if (allowPromotions) addPromotion(PawnNonStart, promotionDistance, PT.QUEEN);

  const PawnStarting = newPiece("Pawn Starting", PT.PAWN_STARTING, D);
  setAgonals(PawnStarting, [1]);
  setRange(PawnStarting, 2);
  addColorModifier(PawnStarting, colorModifier);
  addColorExclusion(PawnStarting, colorExclusion);
  addDirectExclusion(PawnStarting, directExclusion);
  setConditions(PawnStarting, [1 /* STARTING */, 3, 4]);
  setMutualExclusions(PawnStarting, forwardLateralRule);

  const PawnAttacking = newPiece("Pawn Attacking", PT.PAWN_ATTACKING, D);
  setAgonals(PawnAttacking, [2]);
  setRange(PawnAttacking, 1);
  addColorModifier(PawnAttacking, colorModifier);
  addColorExclusion(PawnAttacking, colorExclusion);
  setConditions(PawnAttacking, [2 /* ATTACKING */]);
  setMutualExclusions(PawnAttacking, forwardLateralRule);

  Pawn.subpieces = [PawnStarting, PawnAttacking];
  PawnNonStart.subpieces = [PawnAttacking];

  const Unicorn = newPiece("Unicorn", PT.UNICORN, D);
  setAgonals(Unicorn, [3]);
  setConditions(Unicorn, [4]);

  const Dragon = newPiece("Dragon", PT.DRAGON, D);
  setAgonals(Dragon, [4]);
  setConditions(Dragon, [4]);

  const Princess = newPiece("Princess", PT.PRINCESS, D);
  Princess.subpieces = [Rook, Bishop];
  setConditions(Princess, [4]);

  const QueenCapture = newPiece("Queen Capture", PT.QUEEN_CAPTURE, D);
  setAgonals(QueenCapture, all);
  setConditions(QueenCapture, [4, 2]);

  const KnightCapture = newPiece("Knight Capture", PT.KNIGHT_CAPTURE, D);
  addPermutable(KnightCapture, [1, 2]);
  setConditions(KnightCapture, [4, 2]);
  if (useFL) setMutualExclusions(KnightCapture, forwardLateralRule);

  const CheckDetector = newPiece("Check Detector", PT.CHECK_DETECTOR, D);
  CheckDetector.subpieces = [QueenCapture, KnightCapture];

  const RoyalQueen = newPiece("Royal Queen", PT.ROYAL_QUEEN, D);
  setAgonals(RoyalQueen, all);
  setConditions(RoyalQueen, [4]);
  if (useFL) setMutualExclusions(RoyalQueen, forwardLateralRule);

  const CommonKing = newPiece("Common King", PT.COMMON_KING, D);
  setAgonals(CommonKing, all);
  setRange(CommonKing, 1);
  if (useFL) setMutualExclusions(CommonKing, forwardLateralRule);

  const rPawn = newPiece("Reverse Pawn", PT.R_PAWN, D);
  setAgonals(rPawn, [1]);
  setRange(rPawn, 1);
  addColorModifier(rPawn, colorModifier);
  addColorExclusion(rPawn, colorModifier); // reference passes color_modifier here
  addDirectExclusion(rPawn, directExclusion);
  setConditions(rPawn, [3]);
  if (useFL) setMutualExclusions(rPawn, forwardLateralRule);
  if (allowPromotions) addPromotion(rPawn, promotionDistance, PT.QUEEN);

  const Devil = newPiece("Devil", PT.DEVIL, D);
  setAgonals(Devil, [5]);
  setConditions(Devil, [4]);

  const rPawnStarting = newPiece("Reverse Pawn Starting", PT.R_PAWN_STARTING, D);
  setAgonals(rPawnStarting, [1]);
  setRange(rPawnStarting, 2);
  addColorModifier(rPawnStarting, colorModifier);
  addColorExclusion(rPawnStarting, colorModifier);
  addDirectExclusion(rPawnStarting, directExclusion);
  setConditions(rPawnStarting, [1, 3, 4]);
  if (useFL) setMutualExclusions(rPawnStarting, forwardLateralRule);

  const rPawnAttacking = newPiece("Reverse Pawn Attacking", PT.R_PAWN_ATTACKING, D);
  setAgonals(rPawnAttacking, [2]);
  setRange(rPawnAttacking, 1);
  addColorModifier(rPawnAttacking, colorModifier);
  addColorExclusion(rPawnAttacking, colorModifier);
  setMutualExclusions(rPawnAttacking, forwardLateralRule);
  setConditions(rPawnAttacking, [2]);
  if (useFL) setMutualExclusions(rPawnAttacking, forwardLateralRule);

  rPawn.subpieces = [rPawnStarting, rPawnAttacking];

  const GhostPawn = newPiece("Ghost Pawn", PT.GHOST_PAWN, D);

  // Shogi pieces, ported from Western.cs (ids 32..41 were missing entirely).
  // Their colour vectors are the literal length-4 arrays used in Western.cs.
  const sKing = newPiece("Shogi King", PT.SHOGI_KING, D);
  setAgonals(sKing, all);
  setRange(sKing, 1);
  if (useFL) setMutualExclusions(sKing, forwardLateralRule);

  const Cross = newPiece("Cross", PT.CROSS, D);
  setAgonals(Cross, [1]);
  setRange(Cross, 1);
  if (useFL) setMutualExclusions(Cross, forwardLateralRule);

  const Ex = newPiece("Ex", PT.EX, D);
  setAgonals(Ex, [2]);
  setRange(Ex, 1);
  if (useFL) setMutualExclusions(Ex, forwardLateralRule);

  const sRook = newPiece("sRook", PT.S_ROOK, D);
  setAgonals(sRook, [1]);
  setConditions(sRook, [4]);

  const sBishop = newPiece("sBishop", PT.S_BISHOP, D);
  setAgonals(sBishop, [2]);
  setConditions(sBishop, [4]);
  if (useFL) setMutualExclusions(sBishop, forwardLateralRule);

  const Gold = newPiece("Gold", PT.GOLD, D);
  setAgonals(Gold, [2]);
  setRange(Gold, 1);
  addColorModifier(Gold, [0, 1, 0, 1]);
  addColorExclusion(Gold, [0, -1, 0, -1]);
  Gold.subpieces = [Cross];
  if (useFL) setMutualExclusions(Gold, forwardLateralRule);

  const Silver = newPiece("Silver", PT.SILVER, D);
  setAgonals(Silver, [1]);
  setRange(Silver, 1);
  addDirectExclusion(Silver, [1, 0, 1, 0]);
  addColorModifier(Silver, [0, 1, 0, 1]);
  addColorExclusion(Silver, [0, -1, 0, -1]);
  Silver.subpieces = [Ex];
  if (useFL) setMutualExclusions(Silver, forwardLateralRule);

  const sKnight = newPiece("sKnight", PT.S_KNIGHT, D);

  const Lance = newPiece("sLance", PT.LANCE, D);
  setAgonals(Lance, [1]);
  addColorModifier(Lance, [0, 1, 0, 1]);
  addColorExclusion(Lance, [0, -1, 0, -1]);
  addDirectExclusion(Lance, [1, 0, 1, 0]);
  setConditions(Lance, [4]);

  const sPawn = newPiece("sPawn", PT.S_PAWN, D);
  setAgonals(sPawn, [1]);
  setRange(sPawn, 1);
  addColorModifier(sPawn, [0, 1, 0, 1]);
  addColorExclusion(sPawn, [0, -1, 0, -1]);
  addDirectExclusion(sPawn, [1, 0, 1, 0]);

  const palette: (PieceDef | null)[] = new Array(64).fill(null);
  const assign = (p: PieceDef): void => {
    palette[p.id] = p;
  };
  assign(King);
  assign(Queen);
  assign(Bishop);
  assign(Knight);
  assign(Rook);
  assign(Pawn);
  assign(rPawn);
  assign(Unicorn);
  assign(Dragon);
  assign(Princess);
  assign(QueenCapture);
  assign(KnightCapture);
  assign(CheckDetector);
  assign(RoyalQueen);
  assign(CommonKing);
  assign(Devil);
  assign(PawnStarting);
  assign(PawnAttacking);
  assign(rPawnStarting);
  assign(rPawnAttacking);
  assign(PawnNonStart);
  assign(GhostPawn);
  assign(sKing);
  assign(Cross);
  assign(Ex);
  assign(sRook);
  assign(sBishop);
  assign(Gold);
  assign(Silver);
  assign(sKnight);
  assign(Lance);
  assign(sPawn);

  // generate offsets for every assigned piece (recursion reaches subpieces too)
  for (const p of palette) if (p) generatePieceMoves(p, dims);

  return palette;
}
