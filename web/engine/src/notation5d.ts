/** Community 5DPGN / 5DFEN notation (Shad Amethyst's standard), as a layer
 *  over the engine. This module does NOT replace serialize.ts (the Unity
 *  save format) or notation.ts (our compact in-app text); it is the import /
 *  export format for interoperability with other 5D Chess tools.
 *
 *  Piece letters differ from notation.ts where the community standard does:
 *  princess is S (not P), royal queen is Y, common king is C, brawn is W.
 *  Pawn-family engine types (pawn, reverse pawn, pawn states) all export as
 *  pawns; importing a pawn yields the plain pawn type. Ghost pawns (engine
 *  en-passant bookkeeping) are never exported.
 *
 *  5DFEN: one group per live board, `(L T)` prefixed in time-travel games
 *  (unprefixed on a flat board), rows from the top rank down, `/`-separated,
 *  digits for empty runs, uppercase = White. Trailer `:w` / `:b` is the
 *  side to move. Example (initial position):
 *    (0T0)rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR:w
 *  5DFEN carries no per-piece moved state, so after an import every piece
 *  counts as unmoved (pawn double steps / castling rights are as if the
 *  position had just been set up) — the same limitation FEN has. Moved
 *  state IS carried by the community `+` suffix on a piece letter (the
 *  encoding 5d-chess-js documents): export appends it from the node's
 *  change counters, import restores the counters via loadNodes.
 *
 *  5DPGN: `<n>. <white sub-moves> / <black sub-moves>` per turn. A sub-move
 *  is `(LT)` + piece letter (none for pawns) + destination square; a move to
 *  another board inserts the source square, then `>` (destination board is
 *  its timeline's latest) or `>>` (it branches a new timeline), an optional
 *  capture `x`, the destination `(LT)` and square. Suffixes: `=Q` promotion,
 *  then `+` check / `#` checkmate / `*` softmate, then `~` when the move was
 *  made on a Present board. Examples:
 *    1. (0T1)d4 / (0T1)d6
 *    (-1T4)Nc3>>x(0T2)c3+~
 */
import { createGame, type Game } from "./game";
import { squareName } from "./notation";
import { PT, pieceColor, pieceType } from "./types";
import { mainCommand, type Move } from "./rules";

const TYPE_TO_LETTER: Record<number, string> = {
  1: "K", 2: "Q", 3: "B", 4: "N", 5: "R", 6: "P", 7: "U", 8: "D", 9: "S",
  10: "Q", 11: "N", 13: "P", 14: "V", 15: "P", 16: "Y", 17: "C",
  26: "P", 27: "P", 28: "P", 29: "P",
};

const LETTER_TO_TYPE: Record<string, number> = {
  K: 1, Q: 2, B: 3, N: 4, R: 5, P: 6, U: 7, D: 8, S: 9, Y: 16, C: 17, V: 14,
};

const PAWN_TYPES = new Set([6, 13, 15, 26, 27, 28, 29]);

// ---------------------------------------------------------------------------
// 5DFEN
// ---------------------------------------------------------------------------

export interface FenBoard {
  m: number;
  t: number;
  pieces: number[];
  /** per-square moved flags (the 5DFEN `+` suffix), parallel to pieces */
  moved?: boolean[];
}

export interface FenPosition {
  boards: FenBoard[];
  activePlayer: 0 | 1;
  dx: number;
  dy: number;
  timeTravel: boolean;
}

function boardRows(pieces: ArrayLike<number>, dx: number, dy: number, changes?: ArrayLike<number>): string {
  const rows: string[] = [];
  for (let r = 0; r < dy; r++) {
    const y = dy - 1 - r;
    let row = "";
    let empty = 0;
    for (let x = 0; x < dx; x++) {
      const p = pieces[x + dx * y] ?? 0;
      const type = pieceType(p);
      if (type === 0 || type === PT.GHOST_PAWN) {
        empty++;
        continue;
      }
      const letter = TYPE_TO_LETTER[type];
      if (!letter) throw new Error(`5DFEN: no letter for piece type ${type}`);
      if (empty) { row += String(empty); empty = 0; }
      row += pieceColor(p) === 0 ? letter : letter.toLowerCase();
      if (changes && (changes[x + dx * y] ?? 0) > 0) row += "+"; // the piece has moved
    }
    if (empty) row += String(empty);
    rows.push(row);
  }
  return rows.join("/");
}

export function gameTo5DFEN(game: Game): string {
  const dx = game.dims[0] || 8;
  const dy = game.dims[1] || 8;
  const parts = game.mv.allNodes().map((node) => {
    const rows = boardRows(node.pieces, dx, dy, node.changes);
    return game.isTimeTravel ? `(${node.m}T${node.t})${rows}` : rows;
  });
  return parts.join(" ") + (game.currentPlayer === 0 ? ":w" : ":b");
}

function parseRows(text: string, dxIn: number | null, dyIn: number | null): { pieces: number[]; dx: number; dy: number; moved: boolean[] } {
  const rows = text.split("/");
  const dy = rows.length;
  if (dyIn !== null && dy !== dyIn) throw new Error(`5DFEN: board has ${dy} rows, expected ${dyIn}`);
  let dx = dxIn;
  const grid: number[][] = [];
  const gridMoved: boolean[][] = [];
  for (const row of rows) {
    const cells: number[] = [];
    const movedCells: boolean[] = [];
    let i = 0;
    while (i < row.length) {
      const ch = row[i];
      if (ch >= "0" && ch <= "9") {
        let n = 0;
        while (i < row.length && row[i] >= "0" && row[i] <= "9") { n = n * 10 + Number(row[i]); i++; }
        for (let k = 0; k < n; k++) { cells.push(0); movedCells.push(false); }
        continue;
      }
      const type = LETTER_TO_TYPE[ch.toUpperCase()];
      if (!type) throw new Error(`5DFEN: unknown piece letter '${ch}'`);
      cells.push((ch === ch.toLowerCase() ? 1 : 0) * 64 + type);
      movedCells.push(false);
      i++;
      if (row[i] === "+") { movedCells[movedCells.length - 1] = true; i++; } // `+`: the piece has moved
    }
    if (dx === null) dx = cells.length;
    if (cells.length !== dx) throw new Error(`5DFEN: row '${row}' has width ${cells.length}, expected ${dx}`);
    grid.push(cells);
    gridMoved.push(movedCells);
  }
  if (dx === null || dx === 0) throw new Error("5DFEN: empty board");
  const pieces = new Array(dx * dy).fill(0);
  const moved = new Array(dx * dy).fill(false);
  for (let r = 0; r < dy; r++) {
    const y = dy - 1 - r;
    for (let x = 0; x < dx; x++) { pieces[x + dx * y] = grid[r][x]; moved[x + dx * y] = gridMoved[r][x]; }
  }
  return { pieces, dx, dy, moved };
}

export function parse5DFEN(text: string): FenPosition {
  const m = /:([wb])\s*$/.exec(text.trim());
  if (!m) throw new Error("5DFEN: missing ':w' / ':b' side-to-move trailer");
  const activePlayer = (m[1] === "w" ? 0 : 1) as 0 | 1;
  const body = text.trim().slice(0, m.index).trim();
  const tokens = body.split(/\s+/).filter(Boolean);
  if (!tokens.length) throw new Error("5DFEN: no boards");
  const boards: FenBoard[] = [];
  let dx: number | null = null;
  let dy: number | null = null;
  let timeTravel = false;
  for (const tok of tokens) {
    const pre = /^\((-?\d+)T(\d+)\)/.exec(tok);
    let bm = 0;
    let bt = 0;
    let rest = tok;
    if (pre) {
      timeTravel = true;
      bm = Number(pre[1]);
      bt = Number(pre[2]);
      rest = tok.slice(pre[0].length);
    }
    const parsed = parseRows(rest, dx, dy);
    dx = parsed.dx;
    dy = parsed.dy;
    boards.push({ m: bm, t: bt, pieces: parsed.pieces, moved: parsed.moved });
  }
  return { boards, activePlayer, dx: dx!, dy: dy!, timeTravel };
}

export function gameFrom5DFEN(text: string): Game {
  const pos = parse5DFEN(text);
  const mini = pos.dx === 5 && pos.dy === 5;
  if (!pos.timeTravel) {
    const g = createGame({ variant: mini ? "tt-5x5" : "flat-8x8", setup: pos.boards[0].pieces });
    g.currentPlayer = pos.activePlayer;
    return g;
  }
  const g = createGame({ variant: mini ? "tt-5x5" : "tt-standard" });
  g.mv.loadNodes(pos.boards);
  g.currentPlayer = pos.activePlayer;
  return g;
}

// ---------------------------------------------------------------------------
// 5DPGN
// ---------------------------------------------------------------------------

export interface PgnBoardRef {
  l: number;
  t: number;
}

export interface PgnSubMove {
  board: PgnBoardRef;
  /** community piece letter; "" for pawns */
  piece: string;
  /** source square — present only on jump / branch moves */
  fromSquare?: string;
  dest: string;
  jump: "" | ">" | ">>";
  destBoard?: PgnBoardRef;
  capture: boolean;
  promotion?: string;
  check: "" | "+" | "#" | "*";
  /** the move was made on a Present board */
  present: boolean;
}

export interface PgnTurn {
  n: number;
  white: PgnSubMove[];
  black: PgnSubMove[];
}

const SUBMOVE_RE = /^\((-?\d+)T(\d+)\)([A-Z]?)([a-h][1-9])?(>>|>)?(x)?(?:\((-?\d+)T(\d+)\))?([a-h][1-9])(?:=([A-Z]))?([+#*])?(~)?$/;

export function parseSubmove(token: string): PgnSubMove {
  const m = SUBMOVE_RE.exec(token);
  if (!m) throw new Error(`5DPGN: cannot parse move '${token}'`);
  const out: PgnSubMove = {
    board: { l: Number(m[1]), t: Number(m[2]) },
    piece: m[3] ?? "",
    dest: m[9],
    jump: (m[5] ?? "") as PgnSubMove["jump"],
    capture: m[6] === "x",
    check: (m[11] ?? "") as PgnSubMove["check"],
    present: m[12] === "~",
  };
  if (m[4]) out.fromSquare = m[4];
  if (m[7] !== undefined) out.destBoard = { l: Number(m[7]), t: Number(m[8]) };
  if (m[10]) out.promotion = m[10];
  return out;
}

export function formatSubmove(s: PgnSubMove): string {
  return `(${s.board.l}T${s.board.t})${s.piece}${s.fromSquare ?? ""}${s.jump}${s.capture ? "x" : ""}${s.destBoard ? `(${s.destBoard.l}T${s.destBoard.t})` : ""}${s.dest}${s.promotion ? `=${s.promotion}` : ""}${s.check}${s.present ? "~" : ""}`;
}

export function parse5DPGN(text: string): PgnTurn[] {
  const turns: PgnTurn[] = [];
  let cur: PgnTurn | null = null;
  let side: "white" | "black" = "white";
  for (const tok of text.split(/\s+/).filter(Boolean)) {
    const tn = /^(\d+)\.$/.exec(tok);
    if (tn) {
      cur = { n: Number(tn[1]), white: [], black: [] };
      turns.push(cur);
      side = "white";
      continue;
    }
    if (tok === "/") { side = "black"; continue; }
    if (!cur) throw new Error(`5DPGN: move '${tok}' before any turn number`);
    cur[side].push(parseSubmove(tok));
  }
  return turns;
}

export function format5DPGN(turns: PgnTurn[]): string {
  return turns
    .map((t) => `${t.n}. ${t.white.map(formatSubmove).join(" ")}${t.black.length ? ` / ${t.black.map(formatSubmove).join(" ")}` : ""}`)
    .join("\n");
}

/**
 * Build the 5DPGN record for one engine move. Call BEFORE applying the move:
 * the Present flag and the jump/branch distinction are properties of the
 * position the move is made in. Check suffixes are left "" — they are a
 * property of the completed turn, not of the single sub-move.
 */
export function submoveTo5DPGN(game: Game, move: Move): PgnSubMove {
  const main = mainCommand(move);
  if (!main) throw new Error("5DPGN: empty move");
  const type = pieceType(main.pfrom);
  const piece = PAWN_TYPES.has(type) ? "" : TYPE_TO_LETTER[type];
  if (piece === undefined) throw new Error(`5DPGN: no letter for piece type ${type}`);
  const from = main.from;
  const to = main.to;
  const l = from[2] ?? 0;
  const t = from[3] ?? 0;
  const dl = to[2] ?? 0;
  const dt = to[3] ?? 0;
  const isCastle = type === PT.KING && from[1] === to[1] && Math.abs(to[0] - from[0]) === 2 && from.slice(2).join(",") === to.slice(2).join(",");
  const out: PgnSubMove = {
    board: { l, t },
    piece,
    dest: squareName(to[0], to[1]),
    jump: "",
    capture:
      !isCastle &&
      ((main.pto !== 0 && pieceType(main.pto) !== PT.GHOST_PAWN) ||
        move.commands.some((c) => c.pfrom === 0 && pieceType(c.pto) === PT.PAWN)),
    check: "",
    present: game.pendingBoards(pieceColor(main.pfrom)).some((b) => b.m === l && b.t === t),
  };
  if (from.length > 2 && (dl !== l || dt !== t)) {
    const latest = new Map(game.mv.timelines()).get(dl);
    out.jump = game.mv.getNode(dl, dt) && latest !== undefined && dt < latest ? ">>" : ">";
    out.destBoard = { l: dl, t: dt };
    out.fromSquare = squareName(from[0], from[1]);
  }
  const promo = move.commands.find((c) => c.pto === main.pfrom && c.pfrom !== 0 && pieceType(c.pfrom) !== PT.GHOST_PAWN);
  if (promo) out.promotion = TYPE_TO_LETTER[pieceType(promo.pfrom)];
  return out;
}