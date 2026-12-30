/** Core constants and small helpers shared by the engine modules. */

export type Coord = number[];
export type Dims = number[];

/** piece = color * PIECE_COUNT + type; black adds PIECE_COUNT. */
export const PIECE_COUNT = 64;

/** Piece type ids (from the Unity project's Western palette). */
export const PT = {
  EMPTY: 0,
  KING: 1,
  QUEEN: 2,
  BISHOP: 3,
  KNIGHT: 4,
  ROOK: 5,
  PAWN: 6,
  UNICORN: 7,
  DRAGON: 8,
  PRINCESS: 9,
  QUEEN_CAPTURE: 10,
  KNIGHT_CAPTURE: 11,
  CHECK_DETECTOR: 12,
  R_PAWN: 13,
  DEVIL: 14,
  PAWN_NONSTART: 15,
  ROYAL_QUEEN: 16,
  COMMON_KING: 17,
  PAWN_STARTING: 26,
  PAWN_ATTACKING: 27,
  R_PAWN_STARTING: 28,
  R_PAWN_ATTACKING: 29,
  GHOST_PAWN: 30,
  SHOGI_KING: 32,
  CROSS: 33,
  EX: 34,
  S_ROOK: 35,
  S_BISHOP: 36,
  GOLD: 37,
  SILVER: 38,
  S_KNIGHT: 39,
  LANCE: 40,
  S_PAWN: 41,
} as const;

/** Move conditions (nChessPiece.CONDITION_*). */
export const COND = {
  STARTING: 1,
  ATTACKING: 2,
  NONCAPTURE: 3,
  NONOCCLUDED: 4,
} as const;

export const WHITE = 0;
export const BLACK = 1;

export function pieceType(piece: number): number {
  return ((piece % PIECE_COUNT) + PIECE_COUNT) % PIECE_COUNT;
}

export function pieceColor(piece: number): number {
  return Math.trunc(piece / PIECE_COUNT);
}

export function makePiece(type: number, color: number): number {
  return color * PIECE_COUNT + type;
}
