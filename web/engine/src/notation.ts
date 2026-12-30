/** Human-readable move notation (ours; compact and unambiguous for 5D/TT play). */
import { PIECE_COUNT, pieceColor, pieceType } from "./types";
import type { Command, Move } from "./rules";

const FILES = "abcdefgh";
const RANKS = "12345678";

const LETTERS: Record<number, string> = {
  1: "K",
  2: "Q",
  3: "B",
  4: "N",
  5: "R",
  6: "P",
  7: "U",
  8: "D",
  9: "P",
  10: "Q",
  11: "N",
  13: "P",
  14: "V",
  15: "P",
  26: "P",
  27: "P",
  28: "P",
  29: "P",
  30: "G",
};

export function squareName(x: number, y: number): string {
  return (FILES[x] ?? "?") + (RANKS[y] ?? "?");
}

export function boardName(m: number, t: number): string {
  return `m${m}·t${t}`;
}

/** Short label: "e2" on a flat board, "e2 @m0,t3" on a time-travel board. */
export function coordText(coord: number[]): string {
  if (coord.length <= 2) return squareName(coord[0], coord[1]);
  return `${squareName(coord[0], coord[1])}@${boardName(coord[2], coord[3])}`;
}

export function pieceLetter(piece: number): string {
  const t = pieceType(piece);
  const letter = LETTERS[t] ?? "?";
  return pieceColor(piece) === 0 ? letter : letter.toLowerCase();
}

/** Text for one command; the main command of a move carries the full move text. */
export function commandText(cmd: Command): string {
  const from = cmd.from;
  const to = cmd.to;
  const letter = pieceLetter(cmd.pfrom);
  const sameBoard =
    from.length <= 2 || (from[2] === to[2] && from[3] === to[3]);
  const ghostTarget = pieceType(cmd.pto) === 30;
  const capture = cmd.pto !== 0 && (!ghostTarget || pieceType(cmd.pfrom) === 6);
  let s = letter + squareName(from[0], from[1]);
  s += capture ? "x" : "→";
  s += squareName(to[0], to[1]);
  if (!sameBoard && from.length > 2) {
    s += ` ${boardName(from[2], from[3])}→${boardName(to[2], to[3])}`;
  } else if (from.length > 2) {
    s += ` ${boardName(from[2], from[3])}`;
  }
  return s;
}

/**
 * Full text for a move: main command plus suffixes for the generated commands
 * (promotion =Q, en passant, ghost pawn).
 */
export function moveText(move: Move): string {
  const [main, ...extra] = move.commands;
  if (!main) return "(empty)";
  let s = commandText(main);
  const mainType = pieceType(main.pfrom);
  const mainColor = pieceColor(main.pfrom);
  for (const cmd of extra) {
    const t = pieceType(cmd.pfrom);
    if (t === 30) {
      // ghost pawn placed at the midpoint of a double step
      s += ` gh@${squareName(cmd.from[0], cmd.from[1])}`;
    } else if (cmd.pfrom === 0 && pieceType(cmd.pto) === 6) {
      // en passant: captured pawn removed (same square as target when to == from)
      s += " e.p.";
    } else if (t !== 0 && cmd.pto === main.pfrom && mainType !== t) {
      // promotion command: pfrom = promoted piece, pto = pawn
      s += `=${LETTERS[t] ?? "Q"}${mainColor === 0 ? "" : ""}`;
    }
  }
  return s;
}

export function turnText(moves: Move[]): string {
  return moves.map(moveText).join("  ");
}

export { PIECE_COUNT };
