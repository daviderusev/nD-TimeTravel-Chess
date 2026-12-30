/** Game state: turn lifecycle, submit rule, undo — ported from GameInstance.cs + Historian.cs. */
import { Rules, type Click, type Move } from "./rules";
import { MVTime, Singularity, type MultiverseLike, type PendingBoard } from "./multiverse";
import { buildWesternPalette } from "./palette";
import type { Coord, Dims } from "./types";
import { PIECE_COUNT } from "./types";
import { VARIANTS, type VariantDef } from "./variants";

export interface GameOptions {
  variant?: string;
  dims?: Dims;
  timeIndex?: number;
  setup?: number[];
  isTimeTravel?: boolean;
  useForwardLateral?: boolean;
  allowPromotion?: boolean;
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
    this.dims = (opts.dims ?? v.dims).slice();
    this.timeIndex = opts.timeIndex ?? v.timeIndex;
    this.isTimeTravel = opts.isTimeTravel ?? v.isTimeTravel;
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
    if (this.autoSubmit) this.submitTurn();
    return move;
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
