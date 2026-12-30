/** Game state: turn lifecycle, submit rule, undo — ported from GameInstance.cs + Historian.cs. */
import { Rules, type Click, type Move } from "./rules";
import { MVTime, Singularity, type MultiverseLike, type PendingBoard } from "./multiverse";
import { buildWesternPalette } from "./palette";
import type { Coord, Dims } from "./types";
import { PIECE_COUNT, pieceColor } from "./types";
import { VARIANTS, type VariantDef } from "./variants";

export interface GameOptions {
  variant?: string;
  dims?: Dims;
  timeIndex?: number;
  setup?: number[];
  isTimeTravel?: boolean;
  useForwardLateral?: boolean;
  allowPromotion?: boolean;
  /**
   * UI convenience: submit the turn automatically as soon as the move leaves
   * nothing required to play and no optional board to move on (default false —
   * the reference engine keeps submission explicit).
   */
  autoSubmitTurn?: boolean;
}

export interface GameOver {
  /** winning player, or null for a draw */
  winner: 0 | 1 | null;
  reason: "checkmate" | "stalemate";
  /** player to move who has no submittable turn */
  player: number;
}

export interface CheckBoard {
  m: number;
  t: number;
  coord: Coord;
}

interface UndoPoint {
  mv: unknown;
  currentPlayer: number;
  pendingLen: number;
  turnsLen: number;
}

export class Game {
  readonly variantId: string;
  readonly name: string;
  readonly dims: Dims;
  readonly timeIndex: number;
  readonly isTimeTravel: boolean;
  readonly autoSubmit: boolean;
  readonly autoSubmitTurn: boolean;
  readonly mv: MultiverseLike;
  readonly rules: Rules;

  currentPlayer = 0;
  /** moves of the turn being composed (not yet submitted) */
  pendingMoves: Move[] = [];
  /** submitted turns, each a list of moves */
  turns: Move[][] = [];

  private readonly initialSetup: number[];
  private undoStack: UndoPoint[] = [];

  constructor(opts: GameOptions = {}) {
    const v: VariantDef = VARIANTS[opts.variant ?? "tt-standard"];
    if (!v) throw new Error(`unknown variant '${opts.variant}'`);
    this.variantId = v.id;
    this.name = v.name;
    this.isTimeTravel = opts.isTimeTravel ?? v.isTimeTravel;
    const givenDims = (opts.dims ?? v.dims).slice();
    // a flat game (isTimeTravel:false) must use spatial dims only — a 4D variant
    // forced flat would otherwise generate time/timeline target offsets on a 2D board
    this.dims = this.isTimeTravel || givenDims.length <= 2 ? givenDims : givenDims.slice(0, 2);
    this.timeIndex = opts.timeIndex ?? (this.isTimeTravel ? v.timeIndex : 2);
    const setup = opts.setup ?? v.setup;
    const dims = this.dims;
    this.initialSetup = setup.slice();

    this.mv = this.isTimeTravel ? new MVTime(dims, this.timeIndex) : new Singularity(dims, this.timeIndex);
    this.mv.initializeMultiverse(setup);

    const palette = buildWesternPalette(dims, {
      isTimeTravel: this.isTimeTravel,
      useForwardLateral: opts.useForwardLateral ?? v.useForwardLateral,
      allowPromotion: opts.allowPromotion ?? v.allowPromotion,
    });
    this.rules = new Rules(palette, {
      timeIndex: this.timeIndex,
      enforceTurns: true,
      enforceMoves: true,
      allowDrops: false,
    });
    this.autoSubmit = !this.isTimeTravel;
    this.autoSubmitTurn = opts.autoSubmitTurn ?? false;
  }

  // ---- queries -------------------------------------------------------------

  getPiece(coord: Coord): number {
    return this.mv.getPieceAt(coord);
  }

  targets(coord: Coord): Coord[] | null {
    const raw = this.rules.targets(this.mv, coord);
    if (!raw) return null;
    // the reference engine emits a target once per generating subpiece (e.g. Pawn + PawnStarting);
    // the public API returns unique squares/boards
    const seen = new Set<string>();
    const out: Coord[] = [];
    for (const c of raw) {
      const k = c.join(",");
      if (!seen.has(k)) {
        seen.add(k);
        out.push(c);
      }
    }
    return out;
  }

  /** Boards the player still has to move on (the board queue). */
  pendingBoards(player: number = this.currentPlayer): PendingBoard[] {
    return this.mv.boardsNeedingMove(player);
  }

  isInCheck(player: number = this.currentPlayer): boolean {
    return this.rules.isPlayerInCheck(this.mv, player);
  }

  /** Boards on which `player`'s king is in check (same rule as isInCheck). */
  checkBoards(player: number = this.currentPlayer): CheckBoard[] {
    const seen = new Set<string>();
    const out: CheckBoard[] = [];
    for (const coord of this.rules.checkedRoyalty(this.mv, player)) {
      const m = coord[2] ?? 0;
      const t = coord[3] ?? 0;
      const k = `${m},${t}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ m, t, coord });
    }
    return out;
  }

  /**
   * Game-over rule, evaluated only at the start of a turn (no pending moves):
   * the player to move must find a sequence of one move per board in
   * pendingBoards(player) after which canSubmitTurn() holds (all required
   * boards played, not in check). If no such sequence exists, a player who
   * is in check loses by checkmate; a player who is not in check draws by
   * stalemate (no legal move). The search is budgeted: if the budget runs
   * out the position is treated as not over, never as mate. Softmate is
   * not a result and is reported separately via isSoftmate().
   */
  gameOver(): GameOver | null {
    if (this.pendingMoves.length) return null;
    const player = this.currentPlayer;
    if (this.hasSubmittableTurn(player)) return null;
    return this.isInCheck(player)
      ? { winner: (1 - player) as 0 | 1, reason: "checkmate", player }
      : { winner: null, reason: "stalemate", player };
  }

  private legalMovesForBoard(board: PendingBoard, player: number): { from: Coord; to: Coord }[] {
    const node = this.mv.getNode(board.m, board.t);
    if (!node) return [];
    const width = this.dims[0] || 8;
    const out: { from: Coord; to: Coord }[] = [];
    for (let i = 0; i < node.pieces.length; i++) {
      const piece = (node.pieces[i] ?? 0) | 0;
      if (piece <= 0 || pieceColor(piece) !== player) continue;
      const from: Coord = this.isTimeTravel
        ? [i % width, Math.floor(i / width), board.m, board.t]
        : [i % width, Math.floor(i / width)];
      const targets = this.targets(from);
      if (!targets) continue;
      for (const to of targets) if (this.canMakeMove(from, to)) out.push({ from, to });
    }
    return out;
  }

  private hasSubmittableTurn(player: number, allowBranching = true): boolean {
    let budget = 4000;
    let inconclusive = false;
    const initial = this.pendingBoards(player).length;
    const maxDepth = initial === 0 ? 0 : initial + 2;
    const dfs = (depth: number): boolean => {
      if (inconclusive) return true;
      if (budget-- <= 0) { inconclusive = true; return true; }
      if (this.currentPlayer !== player) return true; // auto-submitted (single-board variants)
      if (this.canSubmitTurn()) return true;
      if (depth >= maxDepth) return false;
      const pending = this.pendingBoards(player);
      if (!pending.length) return false;
      for (const cand of this.legalMovesForBoard(pending[0], player)) {
        const timelinesBefore = this.mv.timelines().length;
        if (!this.applyMove(cand.from, cand.to)) continue;
        const branched = this.mv.timelines().length > timelinesBefore;
        if (!allowBranching && branched) {
          this.undo();
          continue;
        }
        const ok = dfs(depth + 1);
        this.undo();
        if (ok || inconclusive) return true;
      }
      return false;
    };
    const found = dfs(0);
    return inconclusive || found;
  }

  /**
   * Softmate (official, NOT a game result): the player to move is in check,
   * a submittable turn exists, but every submittable turn includes a move
   * that creates a new timeline (branches into the past). Budget exhaustion
   * inside the search is treated as "not softmate", never as a guess.
   */
  isSoftmate(player: number = this.currentPlayer): boolean {
    if (this.pendingMoves.length) return false;
    if (!this.isInCheck(player)) return false;
    if (!this.hasSubmittableTurn(player, true)) return false; // mate, not softmate
    return !this.hasSubmittableTurn(player, false);
  }

  canMakeMove(from: Coord, to: Coord): Move | null {
    const pieceFrom = this.mv.getPieceAt(from);
    if (pieceFrom <= 0) return null;
    if (!this.mv.isInBounds(to)) return null;
    const pieceTo = this.mv.getPieceAt(to);
    const click: Click = {
      playerTurn: this.currentPlayer,
      pieceFrom,
      pieceTo,
      coordFrom: from,
      coordTo: to,
    };
    return this.rules.canMakeMove(this.mv, this.currentPlayer, click);
  }

  /**
   * Official submission gate: at least one move played, every Present board
   * of the side to move played (the Present is recomputed after every
   * sub-move, so a board that becomes Present mid-action counts), and no
   * live royal left capturable (pass test). Playable boards beyond the
   * Present are optional and never block submission.
   */
  canSubmitTurn(): boolean {
    if (this.pendingMoves.length === 0) return false;
    if (this.rules.isPlayerInCheck(this.mv, this.currentPlayer)) return false;
    if (this.mv.countPlayersActiveBoards(this.currentPlayer) > 0) return false;
    return true;
  }

  // ---- mutations -----------------------------------------------------------

  private pushUndo(): void {
    this.undoStack.push({
      mv: this.mv.snapshot(),
      currentPlayer: this.currentPlayer,
      pendingLen: this.pendingMoves.length,
      turnsLen: this.turns.length,
    });
  }

  /** Apply one move if legal. Returns the move (with all generated commands) or null. */
  applyMove(from: Coord, to: Coord): Move | null {
    const move = this.canMakeMove(from, to);
    if (!move) return null;
    this.pushUndo();
    this.pendingMoves.push(move);
    this.mv.applyMove(move.commands);
    if (this.autoSubmit) {
      if (!this.submitTurn()) {
        // flat/auto-submit variants play one move per turn: a move that leaves the
        // mover's king in check can never be submitted, so it is not a legal move
        this.undo();
        return null;
      }
    } else if (
      this.autoSubmitTurn &&
      this.canSubmitTurn() &&
      this.optionalBoards(this.currentPlayer).length === 0
    ) {
      // the move completed the turn: nothing left to play and no optional board
      this.submitTurn();
    }
    return move;
  }

  /** Playable future boards where the side to move may still play this turn (optional moves). */
  optionalBoards(player: number = this.currentPlayer): PendingBoard[] {
    return this.mv.optionalBoards(player);
  }

  /** Finish the turn when every active board has a move and the player is not in check. */
  submitTurn(): boolean {
    if (!this.canSubmitTurn()) return false;
    const last = this.pendingMoves[this.pendingMoves.length - 1];
    const pfrom = last.commands[0].pfrom;
    const playerFrom = Math.trunc(pfrom / PIECE_COUNT);
    this.turns.push(this.pendingMoves);
    this.pendingMoves = [];
    this.currentPlayer = (playerFrom + 1) % 2;
    return true;
  }

  undo(): boolean {
    const point = this.undoStack.pop();
    if (!point) return false;
    this.mv.restore(point.mv);
    this.currentPlayer = point.currentPlayer;
    this.pendingMoves = this.pendingMoves.slice(0, point.pendingLen);
    this.turns = this.turns.slice(0, point.turnsLen);
    return true;
  }

  /**
   * Rebuild a position from stored turns and pending moves (save/load, replay).
   * Every replayed move pushes an undo point so undo keeps working after a reload.
   */
  loadHistory(turns: Move[][], pending: Move[] = []): void {
    this.mv.initializeMultiverse(this.initialSetup);
    this.turns = [];
    this.pendingMoves = [];
    this.undoStack = [];
    this.currentPlayer = 0;
    for (const turn of turns) {
      if (!turn.length) continue;
      for (const move of turn) {
        this.pushUndo();
        this.mv.applyMove(move.commands);
        this.pendingMoves.push(move);
      }
      const last = this.pendingMoves[this.pendingMoves.length - 1];
      const playerFrom = Math.trunc(last.commands[0].pfrom / PIECE_COUNT);
      this.turns.push(this.pendingMoves);
      this.pendingMoves = [];
      this.currentPlayer = (playerFrom + 1) % 2;
    }
    for (const move of pending) {
      this.pushUndo();
      this.mv.applyMove(move.commands);
      this.pendingMoves.push(move);
    }
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
}

export function createGame(opts: GameOptions = {}): Game {
  return new Game(opts);
}
