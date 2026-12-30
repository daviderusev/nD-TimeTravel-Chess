/** Move generation / legality, ported from RuleSet.cs and nChessPiece.cs. */
import { COND, PIECE_COUNT, PT, makePiece, pieceColor, pieceType, type Coord } from "./types";
import { addCoord, coordEquals, indexCoord } from "./coords";
import { enumerateSubPieces, hasCondition, type PieceDef } from "./pieces";
import type { MultiverseLike } from "./multiverse";

export interface Command {
  pfrom: number;
  pto: number;
  from: Coord;
  to: Coord;
}

export interface Move {
  commands: Command[];
}

export interface Click {
  playerTurn: number;
  pieceFrom: number;
  pieceTo: number;
  coordFrom: Coord;
  coordTo: Coord;
}

export interface RuleSetOptions {
  timeIndex: number;
  enforceTurns?: boolean;
  enforceMoves?: boolean;
  allowDrops?: boolean;
  dropsIndex?: number;
}

/** Hard-coded forwards vector from PiecePallete.GetForwards(). */
const FORWARDS = [0, 1, 0, 1, 1, 0];

/** Pawn-family types (incl. reverse pawn and the pawn state pieces). */
const PAWN_FAMILY = new Set([6, 13, 15, 26, 27, 28, 29]);

/** The command a move is notated / identified by: for castling that is the
 *  KING command, even though the rook command is stored (and applied) first
 *  so the rook vacates its square before the king lands on it. */
export function mainCommand(move: Move): Command {
  if (move.commands.length > 1) {
    const king = move.commands.find((c) => pieceType(c.pfrom) === PT.KING && c.from[1] === c.to[1] && Math.abs(c.to[0] - c.from[0]) === 2 && c.from.slice(2).join(",") === c.to.slice(2).join(","));
    if (king) return king;
  }
  return move.commands[0];
}

export class Rules {
  /** Re-entrancy guard: while attack squares are being computed, castling
   *  generation is off (a king does not attack by castling, and castling
   *  legality itself depends on attack squares). */
  private castleGuard = 0;
  constructor(
    readonly palette: (PieceDef | null)[],
    readonly opts: RuleSetOptions,
  ) {}

  get timeIndex(): number {
    return this.opts.timeIndex;
  }

  getPiece(typeId: number): PieceDef | null {
    return this.palette[typeId] ?? null;
  }

  // ---- conditions (nChessPiece.CheckConditions) ----------------------------

  private passColorExclusions(piece: PieceDef, offset: number[], color: number): boolean {
    if (piece.colorExclusions && piece.colorModifiers) {
      for (const excl of piece.colorExclusions) {
        if (!excl) continue;
        for (const mod of piece.colorModifiers) {
          if (!mod) continue;
          const n = Math.min(offset.length, excl.length, mod.length);
          for (let i = 0; i < n; i++) {
            let sign = 1;
            if (color !== 0) sign = mod[i] === 0 ? 1 : -1;
            if (offset[i] * sign * excl[i] > 0) return false;
          }
        }
      }
    }
    return true;
  }

  private passDirectExclusion(piece: PieceDef, offset: number[]): boolean {
    if (piece.directExclusions) {
      for (const excl of piece.directExclusions) {
        if (!excl) continue;
        const n = Math.min(offset.length, excl.length);
        for (let i = 0; i < n; i++) {
          if (Math.abs(offset[i]) * excl[i] > 0) return false;
        }
      }
    }
    return true;
  }

  private passGeneralExclusions(
    piece: PieceDef,
    pieceFrom: number,
    pieceTo: number,
    colorFrom: number,
    colorTo: number,
    isStarting: boolean,
  ): boolean {
    if (piece.conditions) {
      for (const cond of piece.conditions) {
        if (cond === COND.STARTING && !isStarting) return false;
        if (cond === COND.ATTACKING) {
          if (pieceTo === 0) return false;
          if (!(colorFrom !== colorTo)) return false;
        }
        if (cond === COND.NONCAPTURE && !(pieceTo === 0)) return false;
      }
    }
    return true;
  }

  private passOcclusion(mv: MultiverseLike, piece: PieceDef, colorFrom: number, from: Coord, to: Coord): boolean {
    if (!piece.conditions) return true;
    if (!hasCondition(piece, COND.NONOCCLUDED)) return true;
    const strip = mv.getStrip(from, to, this.timeIndex);
    let isClear = true;
    if (strip) {
      for (let i = 0; i < strip.length - 1; i++) {
        const v = strip[i];
        isClear = isClear && (v === 0 || v % PIECE_COUNT === 30) && v !== -1;
      }
      const last = strip[strip.length - 1];
      const lastColor = Math.trunc(last / PIECE_COUNT);
      if (last !== 0 && lastColor === colorFrom) isClear = false;
    }
    return isClear;
  }

  checkConditions(mv: MultiverseLike, piece: PieceDef | null, command: Command): boolean {
    if (!piece) return true;
    const from = command.from;
    const to = command.to;
    const isStarting = mv.isStarting(from);
    const pieceFrom = command.pfrom;
    const pieceTo = command.pto;
    const colorFrom = pieceColor(pieceFrom);
    const colorTo = pieceColor(pieceTo);
    const n = Math.min(from.length, to.length);
    const offset = new Array(n).fill(0);
    for (let i = 0; i < n; i++) offset[i] = to[i] - from[i];

    if (!this.passColorExclusions(piece, offset, colorFrom)) return false;
    if (!this.passDirectExclusion(piece, offset)) return false;
    if (!this.passGeneralExclusions(piece, pieceFrom, pieceTo, colorFrom, colorTo, isStarting)) return false;
    if (!this.passOcclusion(mv, piece, colorFrom, from, to)) return false;
    return true;
  }

  // ---- per-move validation (RuleSet.IsMoveValid) ---------------------------

  private isDrop(from: Coord, to: Coord): boolean {
    if (!this.opts.allowDrops) return false;
    const dropsIndex = this.opts.dropsIndex ?? 0;
    return from[dropsIndex] !== 1 || to[dropsIndex] !== 1;
  }

  isMoveValid(mv: MultiverseLike, subpiece: PieceDef, from: Coord, to: Coord): boolean {
    if (!from || !to) return false;
    if (this.isDrop(from, to)) return false;
    if (!mv.getBoardFromCoordinate(from) || !mv.getBoardFromCoordinate(to)) return false;
    const pieceFrom = mv.getPieceAt(from);
    const pieceTo = mv.getPieceAt(to);
    const colorFrom = pieceColor(pieceFrom);
    const colorTo = pieceColor(pieceTo);
    const ghost = pieceType(pieceTo) === 30;
    if (pieceTo > 0 && colorFrom === colorTo && !ghost) return false;
    return this.checkConditions(mv, subpiece, { pfrom: pieceFrom, pto: pieceTo, from, to });
  }

  // ---- targets (RuleSet.CreateTargetCoords) --------------------------------

  targets(mv: MultiverseLike, coord: Coord | null): Coord[] | null {
    if (!mv || !coord) return null;
    if (!mv.getBoardFromCoordinate(coord)) return null;
    const pieceIndex = mv.getPieceAt(coord);
    if (pieceIndex <= 0) return null;
    const piece = this.getPiece(pieceIndex % PIECE_COUNT);
    if (!piece) return null;
    const subpieces = enumerateSubPieces(piece);
    const out: Coord[] = [];
    for (const sp of subpieces) {
      for (const offset of sp.moves) {
        const coordTo = addCoord(coord, offset, this.timeIndex);
        if (this.isMoveValid(mv, sp, coord, coordTo) && mv.isInBounds(coordTo)) out.push(coordTo);
      }
    }
    if (pieceType(pieceIndex) === PT.KING) out.push(...this.castleTargets(mv, coord));
    return out.length ? out : null;
  }

  isCoordinateInTargetCoords(mv: MultiverseLike, from: Coord, to: Coord): boolean {
    if (!to || !from) return false;
    const targets = this.targets(mv, from);
    if (!targets) return false;
    for (const t of targets) {
      if (mv.isInBounds(t) && coordEquals(t, to)) return true;
    }
    return false;
  }

  // ---- check detection (RuleSet.GetCheckingCoordinates / GeneratePossibleChecking) ----

  private possibleChecking(mv: MultiverseLike, coord: Coord): Coord[] | null {
    const piece = this.getPiece(12); // CheckDetector
    if (!piece) return null;
    const subpieces = enumerateSubPieces(piece); // [12, QueenCapture, KnightCapture]
    const out: Coord[] = [];
    for (const sp of subpieces) {
      // check pieces use the king coordinate as the origin and the candidate attacker square as target
      for (const offset of sp.moves) {
        const coordTo = addCoord(coord, offset, this.timeIndex);
        if (this.isMoveValid(mv, sp, coord, coordTo)) out.push(coordTo);
      }
    }
    return out.length ? out : null;
  }

  /** Live royalty coords of `player` that the opponent could capture (pass test). */
  checkedRoyalty(mv: MultiverseLike, player: number): Coord[] {
    const royalty = mv.getRoyalty();
    if (!royalty) return [];
    const out: Coord[] = [];
    for (const coord of royalty) {
      const piece = mv.getPieceAt(coord);
      if (piece === 0 || pieceColor(piece) !== player) continue;
      const rm = coord.length > 2 ? coord[coord.length - 2] : 0;
      if (!mv.isActiveTimeline(rm)) continue;
      if (this.getCheckingCoordinates(mv, coord) === null) continue;
      out.push(coord.slice());
    }
    return out;
  }

  getCheckingCoordinates(mv: MultiverseLike, kingCoord: Coord | null): Coord[] | null {
    if (!kingCoord) return null;
    const valid = this.possibleChecking(mv, kingCoord);
    if (!valid) return null;
    const out: Coord[] = [];
    for (const c of valid) {
      const cm = c.length > 2 ? c[c.length - 2] : 0;
      if (mv.isInBounds(c) && mv.isBoardActive(c) && mv.isActiveTimeline(cm)) {
        const piece = mv.getPieceAt(c);
        if (piece >= 0 && this.isCoordinateInTargetCoords(mv, c, kingCoord)) out.push(c);
      }
    }
    return out.length ? out : null;
  }

  /**
   * Check as the official pass test: could the opponent, after `player`
   * passes on every Present board, capture any of `player`'s live royals
   * (king or royal queen, on an active timeline) from any board/time?
   * This counts a royal in check on the player's OWN board too. The Unity
   * reference (GameInstance.IsPlayerInCheck) exempts the own board — the
   * research overrides that for submission and mate evaluation; moving
   * into check mid-action remains legal, only submission is gated (see
   * Game.canSubmitTurn). Attackers and royals on inactive timelines do
   * not count (frozen timelines cannot be played); the research leaves
   * that point open, flagged in SUMMARY.
   */
  isPlayerInCheck(mv: MultiverseLike, player: number): boolean {
    const royalty = mv.getRoyalty();
    if (!royalty) return false;
    for (const coord of royalty) {
      const piece = mv.getPieceAt(coord);
      if (piece !== 0 && pieceColor(piece) === player) {
        const rm = coord.length > 2 ? coord[coord.length - 2] : 0;
        if (!mv.isActiveTimeline(rm)) continue;
        if (this.getCheckingCoordinates(mv, coord) !== null) return true;
      }
    }
    return false;
  }

  // ---- move construction (RuleSet.CanMakeMove and command generators) ------

  canMakeMove(mv: MultiverseLike, currentPlayersTurn: number, click: Click): Move | null {
    const { pieceFrom, pieceTo, coordFrom, coordTo } = click;
    const enforceTurns = this.opts.enforceTurns !== false;
    const enforceMoves = this.opts.enforceMoves !== false;

    if (!mv.isPlayersBoard(coordFrom, pieceColor(pieceFrom))) return null;
    if (!mv.isPlayersBoard(coordTo, pieceColor(pieceFrom))) return null;
    if (!mv.isBoardActive(coordFrom)) return null;
    if (enforceTurns && pieceColor(pieceFrom) !== currentPlayersTurn) return null;
    // Castling (K1): the one move whose destination may hold your own rook
    // (the distance-2 variant case, K5) — it must be tried before the
    // own-colour destination guard below rejects that square.
    if (pieceType(pieceFrom) === PT.KING) {
      const rookCmd = this.generateCastlingCommand(mv, coordFrom, coordTo);
      if (rookCmd) return { commands: [rookCmd, { pfrom: pieceFrom, pto: pieceTo, from: coordFrom.slice(), to: coordTo.slice() }] };
    }
    if (!(pieceTo === 0 || pieceColor(pieceFrom) !== pieceColor(pieceTo))) return null;
    if (enforceMoves && !this.isCoordinateInTargetCoords(mv, coordFrom, coordTo)) return null;
    // Official en passant is spatial / same-board only: a ghost pawn on a
    // different board than the capturing pawn is not a legal target at all.
    if (pieceType(pieceTo) === PT.GHOST_PAWN && coordFrom.length > 2 && (coordFrom[coordFrom.length - 2] !== coordTo[coordTo.length - 2] || coordFrom[coordFrom.length - 1] !== coordTo[coordTo.length - 1])) return null;

    const move: Move = { commands: [{ pfrom: pieceFrom, pto: pieceTo, from: coordFrom.slice(), to: coordTo.slice() }] };
    const enPassant = this.generateEnPassantCommand(mv, pieceFrom, pieceTo, coordFrom, coordTo);
    if (enPassant) move.commands.push(enPassant);
    const ghost = this.generateGhostPawnCommand(pieceFrom, coordFrom, coordTo);
    if (ghost) move.commands.push(ghost);
    const capture = this.generateCaptureCommand(pieceTo, coordFrom);
    if (capture) move.commands.push(capture);
    const promotion = this.generatePromotionCommand(mv, pieceFrom, coordFrom, coordTo);
    if (promotion) move.commands.push(promotion);
    return move;
  }

  // ---- castling (official: spatial only, checklist K1–K5) ------------------

  /**
   * Is `square` attacked by a `byColor` piece sitting on the SAME board?
   * Castling's check prohibition is not generalized across turns and
   * timelines (K4): only physical, same-board attackers count, so a king
   * in temporal (pass-test) check may still castle.
   */
  isAttackedOnBoard(mv: MultiverseLike, square: Coord, byColor: number): boolean {
    const board = mv.getBoardFromCoordinate(square);
    if (!board) return false;
    this.castleGuard++;
    try {
      const dims = mv.getBoardSize();
      for (let s = 0; s < board.pieces.length; s++) {
        const piece = board.pieces[s] ?? 0;
        if (piece <= 0 || pieceColor(piece) !== byColor) continue;
        const from = [...indexCoord(s, dims), ...square.slice(2)];
        if (PAWN_FAMILY.has(pieceType(piece))) {
          if (this.pawnAttacksSquare(mv, from, square, piece)) return true;
        } else {
          const tg = this.targets(mv, from);
          if (tg && tg.some((c) => coordEquals(c, square))) return true;
        }
      }
      return false;
    } finally {
      this.castleGuard--;
    }
  }

  /** Pawn captures onto a (possibly empty) square: the ATTACKING condition
   *  makes plain target lists skip empty squares, so test the pawn's
   *  capture subpieces directly against a hypothetical king on `square`. */
  private pawnAttacksSquare(mv: MultiverseLike, from: Coord, square: Coord, pawn: number): boolean {
    const def = this.getPiece(pieceType(pawn));
    if (!def) return false;
    const victim = makePiece(PT.KING, 1 - pieceColor(pawn));
    for (const sp of enumerateSubPieces(def)) {
      if (!hasCondition(sp, COND.ATTACKING)) continue;
      for (const offset of sp.moves) {
        const c = addCoord(from, offset, this.timeIndex);
        if (!coordEquals(c, square)) continue;
        if (this.checkConditions(mv, sp, { pfrom: pawn, pto: victim, from, to: c })) return true;
      }
    }
    return false;
  }

  /** Validate one castling direction; returns the rook's square and the
   *  king's destination, or null. K1 same rank / same board, K2 both
   *  pieces unmoved (change counter 0 on their squares), K3 the squares
   *  between are vacant (the scan stops at the first piece), K4 the king
   *  is not in, does not pass through, and does not land in PHYSICAL
   *  check, K5 any same-rank rook at least 2 squares away qualifies —
   *  including a rook exactly 2 away, whose square is the destination. */
  private castleSide(mv: MultiverseLike, from: Coord, dir: number): { rook: Coord; dest: Coord } | null {
    const king = mv.getPieceAt(from);
    if (pieceType(king) !== PT.KING) return null;
    if (!mv.isStarting(from)) return null;
    const color = pieceColor(king);
    const width = mv.getBoardSize()[0] ?? 8;
    for (let x = from[0] + dir; x >= 0 && x < width; x += dir) {
      const sq = from.slice();
      sq[0] = x;
      const p = mv.getPieceAt(sq);
      if (p === 0 || pieceType(p) === PT.GHOST_PAWN) continue;
      if (pieceType(p) !== PT.ROOK || pieceColor(p) !== color) return null;
      if (Math.abs(x - from[0]) < 2) return null;
      if (!mv.isStarting(sq)) return null;
      const dest = from.slice();
      dest[0] = from[0] + 2 * dir;
      const thru = from.slice();
      thru[0] = from[0] + dir;
      const enemy = 1 - color;
      if (this.isAttackedOnBoard(mv, from, enemy)) return null;
      if (this.isAttackedOnBoard(mv, thru, enemy)) return null;
      if (this.isAttackedOnBoard(mv, dest, enemy)) return null;
      return { rook: sq, dest };
    }
    return null;
  }

  /** Legal castling destinations for the king on `from` (feeds targets()). */
  castleTargets(mv: MultiverseLike, from: Coord): Coord[] {
    if (this.castleGuard > 0) return [];
    const out: Coord[] = [];
    for (const dir of [-1, 1]) {
      const side = this.castleSide(mv, from, dir);
      if (side) out.push(side.dest);
    }
    return out;
  }

  /** The rook half of a castle move (it is stored — and applied — FIRST,
   *  so in the distance-2 case the rook has left the square the king
   *  lands on). The rook lands on the square the king traversed. */
  generateCastlingCommand(mv: MultiverseLike, coordFrom: Coord, coordTo: Coord): Command | null {
    if (coordFrom.length !== coordTo.length) return null;
    if (coordTo[1] !== coordFrom[1]) return null;
    if (Math.abs(coordTo[0] - coordFrom[0]) !== 2) return null;
    for (let i = 2; i < coordFrom.length; i++) if (coordFrom[i] !== coordTo[i]) return null;
    const side = this.castleSide(mv, coordFrom, Math.sign(coordTo[0] - coordFrom[0]));
    if (!side || !coordEquals(side.dest, coordTo)) return null;
    const thru = coordFrom.slice();
    thru[0] = coordFrom[0] + Math.sign(coordTo[0] - coordFrom[0]);
    return { pfrom: mv.getPieceAt(side.rook), pto: 0, from: side.rook.slice(), to: thru };
  }

  generateEnPassantCommand(mv: MultiverseLike, pieceFrom: number, pieceTo: number, coordFrom: Coord, coordTo: Coord): Command | null {
    if (pieceTo % PIECE_COUNT !== 30) return null;
    if (pieceFrom % PIECE_COUNT !== 6) return null;
    if (coordFrom.length > 2 && (coordFrom[coordFrom.length - 2] !== coordTo[coordTo.length - 2] || coordFrom[coordFrom.length - 1] !== coordTo[coordTo.length - 1])) return null;
    const direction = -1 + 2 * pieceColor(pieceFrom);
    for (let i = 0; i < coordTo.length; i++) {
      const offset = new Array(coordTo.length).fill(0);
      offset[i] = FORWARDS[i] * direction;
      const target = coordTo.map((v, j) => v + offset[j]);
      if (mv.isInBounds(target)) {
        const pieceAt = mv.getPieceAt(target);
        if (pieceAt % PIECE_COUNT === 6 && pieceColor(pieceAt) !== pieceColor(pieceFrom)) {
          const color = pieceColor(pieceAt);
          return { pfrom: 0, pto: 6 + color * PIECE_COUNT, from: target, to: target.slice() };
        }
      }
    }
    return null;
  }

  generateGhostPawnCommand(pieceIndex: number, coordFrom: Coord, coordTo: Coord): Command | null {
    if (pieceIndex % PIECE_COUNT !== 6) return null;
    let maxOffset = 0;
    for (let i = 0; i < coordTo.length; i++) maxOffset = Math.max(maxOffset, Math.abs(coordTo[i] - coordFrom[i]));
    if (maxOffset !== 2) return null;
    const color = pieceColor(pieceIndex);
    const average = coordFrom.map((v, i) => Math.trunc((coordTo[i] + v) / 2));
    return { pfrom: 30 + color * PIECE_COUNT, pto: 0, from: average, to: average.slice() };
  }

  generateCaptureCommand(pieceTo: number, coordFrom: Coord): Command | null {
    if (pieceTo === 0 || !this.opts.allowDrops) return null;
    const coordinate = new Array(coordFrom.length).fill(0);
    const pieceColorValue = pieceColor(pieceTo);
    const flippedPiece = (pieceTo + PIECE_COUNT) % (2 * PIECE_COUNT);
    coordinate[this.opts.dropsIndex ?? 0] = 2 * pieceColorValue;
    return { pfrom: flippedPiece, pto: 0, from: coordinate, to: coordinate.slice() };
  }

  passPromotion(piece: PieceDef, boardSize: number[], coord: Coord, color: number): number {
    if (!piece.promotionDistance || !piece.promotionPiece) return 0;
    const pd = piece.promotionDistance[0];
    const n = Math.min(pd.length, coord.length, boardSize.length);
    if (color === 0) {
      const minDistance: number[] = new Array(coord.length).fill(-1);
      for (let i = 0; i < n; i++) minDistance[i] = pd[i] === -1 ? -1 : boardSize[i] - 1 - pd[i];
      for (let i = 0; i < coord.length; i++) if (coord[i] < minDistance[i]) return 0;
      return piece.promotionPiece[0];
    }
    const maxDistance: number[] = new Array(coord.length).fill(Number.MAX_SAFE_INTEGER);
    for (let i = 0; i < n; i++) maxDistance[i] = pd[i] === -1 ? boardSize[i] : pd[i];
    for (let i = 0; i < coord.length; i++) if (coord[i] > maxDistance[i]) return 0;
    return piece.promotionPiece[0];
  }

  generatePromotionCommand(mv: MultiverseLike, pieceIndex: number, coordFrom: Coord, coordTo: Coord): Command | null {
    const boardSize = mv.getBoardSize();
    const piece = this.getPiece(pieceIndex % PIECE_COUNT);
    if (!piece) return null;
    const color = pieceColor(pieceIndex);
    const from = this.passPromotion(piece, boardSize, coordFrom, color);
    const to = this.passPromotion(piece, boardSize, coordTo, color);
    const promotion = Math.max(from, to);
    if (promotion !== 0) {
      return { pfrom: promotion + color * PIECE_COUNT, pto: pieceIndex, from: coordTo.slice(), to: coordTo.slice() };
    }
    return null;
  }
}
