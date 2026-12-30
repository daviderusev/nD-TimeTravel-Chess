/** Human-readable move notation (ours; compact and unambiguous for 5D/TT play). */
import { PIECE_COUNT, pieceColor, pieceType } from "./types";
import { mainCommand, type Command, type Move } from "./rules";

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
  16: "Y",
  17: "C",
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

/** SAN-style text for a main command (+ its generated extra commands). */
function algebraic(main: Command, extra: Command[]): string {
  const from = main.from;
  const to = main.to;
  const type = pieceType(main.pfrom);
  const isPawn = [6, 13, 15, 26, 27, 28, 29].includes(type);
  const enPassant = extra.some((c) => c.pfrom === 0 && pieceType(c.pto) === 6) || pieceType(main.pto) === 30;
  const capture = enPassant || (main.pto !== 0 && pieceType(main.pto) !== 30);
  const dest = squareName(to[0], to[1]);
  const cross = from.length > 2 && to.length > 2 && (from[2] !== to[2] || from[3] !== to[3]);
  let s: string;
  if (type === 1 && Math.abs(to[0] - from[0]) === 2 && to[1] === from[1]) {
    s = to[0] > from[0] ? "O-O" : "O-O-O";
  } else if (cross) {
    s = `${isPawn ? "" : (LETTERS[type] ?? "")}${squareName(from[0], from[1])}→${dest}`;
  } else if (isPawn) {
    s = capture ? `${FILES[from[0]]}x${dest}` : dest;
  } else {
    s = `${LETTERS[type] ?? "?"}${capture ? "x" : ""}${dest}`;
  }
  for (const cmd of extra) {
    const t = pieceType(cmd.pfrom);
    if (t !== 0 && t !== 30 && cmd.pto === main.pfrom && type !== t) s += `=${LETTERS[t] ?? "Q"}`;
  }
  if (enPassant) s += " e.p.";
  if (cross) s += ` T${from[3]} L${from[2]}→T${to[3]} L${to[2]}`;
  return s;
}

export function commandText(cmd: Command): string {
  return algebraic(cmd, []);
}

/**
 * Full text for a move: main command plus suffixes for the generated commands
 * (promotion =Q, en passant, ghost pawn). Castling reads O-O / O-O-O via
 * mainCommand (the king command, not the rook command stored first).
 */
export function moveText(move: Move): string {
  if (!move.commands.length) return "(empty)";
  const main = mainCommand(move);
  const extra = move.commands.filter((c) => c !== main);
  // Ghost-pawn commands are deliberately ignored: no "gh@e3" in SAN.
  return algebraic(main, extra);
}

export function turnText(moves: Move[]): string {
  return moves.map(moveText).join("  ");
}

export { PIECE_COUNT };
