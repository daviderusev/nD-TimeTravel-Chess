/** Multiverses: MVTime (time travel, ported from MVTime.cs) and Singularity (flat, from Singularity.cs). */
import type { Coord, Dims } from "./types";
import { PIECE_COUNT, pieceType } from "./types";
import { coordIndex, indexCoord, inBounds, coordKey } from "./coords";

export interface MoveCommand {
  pfrom: number;
  pto: number;
  from: Coord;
  to: Coord;
}

export interface BoardView {
  pieces: Int32Array;
  changes: Int32Array;
}

export interface MVNodeState {
  m: number;
  t: number;
  /** spatial board state (length = prod(spatialDims)) */
  pieces: Int32Array;
  /** per-square change counter: 0 = still on its starting square */
  changes: Int32Array;
}

export interface PendingBoard {
  m: number;
  t: number;
}

/** Everything RuleSet / Game need from a multiverse implementation. */
export interface MultiverseLike {
  readonly dims: Dims;
  readonly spatialDims: Dims;
  readonly timeIndex: number;
  /** true for MVTime (time travel), false for Singularity (flat board) */
  readonly timeTravel: boolean;
  initializeMultiverse(boardState: number[]): void;
  getNode(m: number, t: number): MVNodeState | null;
  nodeAt(coord: Coord): MVNodeState | null;
  getBoardFromCoordinate(coord: Coord): BoardView | null;
  getBoardSize(): Dims;
  isInBounds(coord: Coord | null | undefined): boolean;
  getPieceAt(coord: Coord | null | undefined): number;
  setPieceAt(piece: number, coord: Coord): void;
  incrementChangeCounter(coord: Coord): void;
  decrementChangeCounter(coord: Coord): void;
  getChangeCounter(coord: Coord): number;
  isStarting(coord: Coord): boolean;
  hasTimeline(m: number): boolean;
  timelineLength(m: number): number;
  timelines(): Array<[number, number]>;
  allNodes(): MVNodeState[];
  isTimePlayers(t: number, player: number): boolean;
  isPlayersBoard(coord: Coord, player: number): boolean;
  isBoardActive(coord: Coord): boolean;
  countPlayersActiveBoards(player: number): number;
  presentTime(): number;
  isActiveTimeline(m: number): boolean;
  presentBoards(player: number): PendingBoard[];
  boardsNeedingMove(player: number): PendingBoard[];
  optionalBoards(player: number): PendingBoard[];
  getPlayableNodes(player: number): MVNodeState[] | null;
  getStrip(from: Coord, to: Coord, timeIndex: number): number[] | null;
  getRoyalty(): Coord[] | null;
  applyMove(commands: MoveCommand[]): void;
  loadNodes(boards: Array<{ m: number; t: number; pieces: ArrayLike<number>; moved?: ArrayLike<unknown> }>): void;
  snapshot(): unknown;
  restore(snap: unknown): void;
}

/** Shared strip math: pieces on the cells after `from` up to and including `to`. */
function stripCore(
  getPieceAt: (coord: Coord) => number,
  hasBoardAt: (coord: Coord) => boolean,
  from: Coord,
  to: Coord,
  timeIndex: number,
  skipCell?: (coord: Coord) => boolean,
): number[] | null {
  if (!from || !to) return null;
  const n = Math.min(from.length, to.length);
  const offset: number[] = new Array(n).fill(0);
  for (let i = 0; i < n; i++) offset[i] = to[i] - from[i];
  // G3: T is a normal axis — the strip walks every ply. (The reference
  // halved the time offset and stepped by 2 to match its doubled-time
  // AddCoordinate; `timeIndex` is now unused and kept only for parity.)
  const mx = Math.max(...offset);
  const mn = Math.min(...offset);
  const maxAbs = Math.abs(mx > -mn ? mx : mn);
  let gcf = 1;
  for (let i = 1; i <= maxAbs; i++) {
    let divisible = true;
    for (let j = 0; j < offset.length; j++) {
      divisible = divisible && Math.abs(offset[j]) % i === 0;
    }
    gcf = divisible ? i : gcf;
  }
  for (let i = 0; i < offset.length; i++) offset[i] = Math.trunc(offset[i] / gcf);
  const steps = gcf;
  const strip: number[] = new Array(steps).fill(0);
  const sentinel = from.slice();
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < offset.length; j++) sentinel[j] = from[j] + offset[j] * (i + 1);
    if (skipCell && skipCell(sentinel)) {
      strip[i] = 0; // non-square: never blocks (see MVTime.getStrip, G4)
    } else if (hasBoardAt(from)) {
      strip[i] = getPieceAt(sentinel);
    }
  }
  return strip;
}

// ---------------------------------------------------------------------------
// MVTime — 8x8 + time + timelines
// ---------------------------------------------------------------------------

export interface MvSnapshot {
  nodes: MVNodeState[];
  timelineMaxT: Array<[number, number]>;
  stackLen: number;
}

export class MVTime implements MultiverseLike {
  readonly dims: Dims;
  readonly spatialDims: Dims;
  readonly timeIndex: number;
  readonly timeTravel = true as const;

  private nodes = new Map<string, MVNodeState>();
  private timelineMaxT = new Map<number, number>();
  readonly gameStack: MVNodeState[] = [];
  private lastNodeSplit: MVNodeState[] = [];

  constructor(dims: Dims, timeIndex: number) {
    this.dims = dims.slice();
    this.timeIndex = timeIndex;
    this.spatialDims = dims.slice(0, timeIndex - 1);
  }

  static key(m: number, t: number): string {
    return `${m},${t}`;
  }

  // ---- access --------------------------------------------------------------

  getNode(m: number, t: number): MVNodeState | null {
    return this.nodes.get(MVTime.key(m, t)) ?? null;
  }

  nodeAt(coord: Coord): MVNodeState | null {
    const n = coord.length;
    return this.getNode(coord[n - 2], coord[n - 1]);
  }

  getBoardFromCoordinate(coord: Coord): BoardView | null {
    const node = this.nodeAt(coord);
    return node ? { pieces: node.pieces, changes: node.changes } : null;
  }

  getBoardSize(): Dims {
    return this.spatialDims;
  }

  isInBounds(coord: Coord | null | undefined): boolean {
    if (!coord) return false;
    if (!this.nodeAt(coord)) return false;
    return inBounds(coord, this.spatialDims);
  }

  getPieceAt(coord: Coord | null | undefined): number {
    if (!coord) return -1;
    const node = this.nodeAt(coord);
    if (!node) return -1;
    if (!inBounds(coord, this.spatialDims)) return -1;
    return node.pieces[coordIndex(coord, this.spatialDims)];
  }

  setPieceAt(piece: number, coord: Coord): void {
    const node = this.nodeAt(coord);
    if (!node || !inBounds(coord, this.spatialDims)) return;
    node.pieces[coordIndex(coord, this.spatialDims)] = piece;
  }

  incrementChangeCounter(coord: Coord): void {
    const node = this.nodeAt(coord);
    if (!node || !inBounds(coord, this.spatialDims)) return;
    node.changes[coordIndex(coord, this.spatialDims)]++;
  }

  decrementChangeCounter(coord: Coord): void {
    const node = this.nodeAt(coord);
    if (!node || !inBounds(coord, this.spatialDims)) return;
    const i = coordIndex(coord, this.spatialDims);
    node.changes[i]--;
    if (node.changes[i] < 0) node.changes[i] = 0;
  }

  getChangeCounter(coord: Coord): number {
    if (!this.isInBounds(coord)) return -1;
    const node = this.nodeAt(coord)!;
    return node.changes[coordIndex(coord, this.spatialDims)];
  }

  isStarting(coord: Coord): boolean {
    return this.getChangeCounter(coord) === 0;
  }

  // ---- initialization ------------------------------------------------------

  initializeMultiverse(boardState: number[]): void {
    const size = this.spatialDims.reduce((a, b) => a * b, 1);
    const pieces = new Int32Array(size);
    for (let i = 0; i < Math.min(boardState.length, size); i++) {
      const p = boardState[i];
      pieces[i] = pieceType(p) === 30 ? 0 : p;
    }
    const node: MVNodeState = { m: 0, t: 0, pieces, changes: new Int32Array(size) };
    this.nodes = new Map([[MVTime.key(0, 0), node]]);
    this.timelineMaxT = new Map([[0, 0]]);
    this.gameStack.length = 0;
    this.gameStack.push(node);
  }

  /** Replace the whole multiverse (5DFEN import): nodes + timeline extents. */
  loadNodes(boards: Array<{ m: number; t: number; pieces: ArrayLike<number>; moved?: ArrayLike<unknown> }>): void {
    const size = this.spatialDims.reduce((a, b) => a * b, 1);
    this.nodes = new Map();
    this.timelineMaxT = new Map();
    this.gameStack.length = 0;
    const idx = (mm: number) => (mm < 0 ? Math.abs(mm) * 2 - 1 : Math.abs(mm) * 2);
    const sorted = boards.slice().sort((a, b) => idx(a.m) - idx(b.m) || a.t - b.t);
    for (const b of sorted) {
      const changes = new Int32Array(size);
      if (b.moved) for (let i = 0; i < size; i++) if (b.moved[i]) changes[i] = 1; // 5DFEN `+`: the piece has moved
      const node: MVNodeState = { m: b.m, t: b.t, pieces: Int32Array.from(b.pieces), changes };
      this.setNode(node);
      this.gameStack.push(node);
    }
  }

  // ---- timeline bookkeeping ------------------------------------------------

  private setNode(node: MVNodeState): void {
    this.nodes.set(MVTime.key(node.m, node.t), node);
    const cur = this.timelineMaxT.get(node.m);
    this.timelineMaxT.set(node.m, cur === undefined ? node.t : Math.max(cur, node.t));
  }

  hasTimeline(m: number): boolean {
    return this.timelineMaxT.has(m);
  }

  timelineLength(m: number): number {
    const maxT = this.timelineMaxT.get(m);
    return maxT === undefined ? 0 : maxT + 1;
  }

  timelines(): Array<[number, number]> {
    return [...this.timelineMaxT.entries()].sort((a, b) => a[0] - b[0]);
  }

  allNodes(): MVNodeState[] {
    return [...this.nodes.values()].sort((a, b) => a.m - b.m || a.t - b.t);
  }

  private cloneNodeWithClear(source: MVNodeState, m: number, t: number): MVNodeState {
    const pieces = source.pieces.slice();
    for (let i = 0; i < pieces.length; i++) {
      if (pieceType(pieces[i]) === 30) pieces[i] = 0; // ClearEnpassant / ClearGhostPawns
    }
    return { m, t, pieces, changes: source.changes.slice() };
  }

  advanceTimeline(m: number): MVNodeState | null {
    const maxT = this.timelineMaxT.get(m);
    if (maxT === undefined) return null;
    const source = this.getNode(m, maxT);
    if (!source) return null;
    const node = this.cloneNodeWithClear(source, m, source.t + 1);
    this.gameStack.push(node);
    this.setNode(node);
    return node;
  }

  splitTimeline(boardTraveledTo: MVNodeState): MVNodeState | null {
    const mTarget = boardTraveledTo.t % 2 === 0 ? 1 : -1;
    let m = 0;
    let found = false;
    while (!found) {
      if (mTarget > 0) {
        m++;
        if (!this.hasTimeline(m)) found = true;
      }
      if (mTarget < 0) {
        m--;
        if (!this.hasTimeline(m)) found = true;
      }
    }
    const node = this.cloneNodeWithClear(boardTraveledTo, m, boardTraveledTo.t + 1);
    this.gameStack.push(node);
    this.setNode(node);
    return node;
  }

  revertTimeline(m: number): void {
    const maxT = this.timelineMaxT.get(m);
    if (maxT === undefined) return;
    const last = this.getNode(m, maxT);
    if (!last) return;
    if (m === 0 && last.t === 0) return; // never remove the root board
    this.nodes.delete(MVTime.key(m, maxT));
    let hasNonNull = false;
    for (const n of this.nodes.values()) if (n.m === m) { hasNonNull = true; break; }
    // C# truncates length by exactly 1 (new length = old Length-1), even if
    // the new last slot is a hole; only an all-null timeline is removed.
    if (hasNonNull) this.timelineMaxT.set(m, maxT - 1);
    else this.timelineMaxT.delete(m);
  }

  // ---- active boards -------------------------------------------------------

  calculatePresentWidth(): number {
    let posMax = 0;
    let negMax = 0;
    for (const [m] of this.timelineMaxT) {
      if (m > 0) posMax = Math.max(posMax, m);
      if (m < 0) negMax = Math.max(negMax, -m);
    }
    return Math.min(posMax, negMax) + 1;
  }

  calculatePresentTime(): number {
    const mMax = this.calculatePresentWidth();
    const t0 = this.timelineMaxT.get(0);
    if (t0 === undefined) return 0;
    let minTime = t0;
    for (const [m, maxT] of this.timelineMaxT) {
      if (Math.abs(m) <= mMax) minTime = Math.min(minTime, maxT);
    }
    return minTime;
  }

  presentTime(): number {
    return this.calculatePresentTime();
  }

  isActiveTimeline(m: number): boolean {
    return Math.abs(m) <= this.calculatePresentWidth();
  }

  /** Official Present boards: latest boards on active timelines whose t is
   *  the Present time and whose side to move is `player`. */
  presentBoards(player: number): PendingBoard[] {
    const present = this.calculatePresentTime();
    const out: PendingBoard[] = [];
    for (const [m, maxT] of this.timelineMaxT) {
      if (!this.isActiveTimeline(m)) continue;
      const node = this.getNode(m, maxT);
      if (node && node.t === present && this.isTimePlayers(node.t, player)) out.push({ m, t: node.t });
    }
    return out;
  }

  isTimePlayers(t: number, player: number): boolean {
    return t % 2 === player;
  }

  isPlayersBoard(coord: Coord, player: number): boolean {
    const node = this.nodeAt(coord);
    if (!node) return false;
    return this.isTimePlayers(coord[coord.length - 1], player);
  }

  isBoardActive(coord: Coord): boolean {
    const node = this.nodeAt(coord);
    if (!node) return false;
    return this.timelineMaxT.get(node.m) === node.t;
  }

  /** Present boards of `player` still to play (name kept for compatibility). */
  countPlayersActiveBoards(player: number): number {
    return this.presentBoards(player).length;
  }

  /** Boards the player must still play this action: exactly the Present boards. */
  boardsNeedingMove(player: number): PendingBoard[] {
    return this.presentBoards(player);
  }

  /**
   * Playable boards of an active timeline in the FUTURE (right of the present)
   * where it is `player`'s turn: optional moves the player may still make
   * before submitting (GameInstance "playable boards further on").
   */
  optionalBoards(player: number): PendingBoard[] {
    const mMax = this.calculatePresentWidth();
    const present = this.calculatePresentTime();
    const out: PendingBoard[] = [];
    for (const [m, maxT] of this.timelineMaxT) {
      const node = this.getNode(m, maxT);
      if (node && node.t > present && Math.abs(m) <= mMax && this.isTimePlayers(node.t, player)) {
        out.push({ m, t: node.t });
      }
    }
    return out;
  }

  getPlayableNodes(player: number): MVNodeState[] | null {
    const out: MVNodeState[] = [];
    const idx = (mm: number) => mm < 0 ? Math.abs(mm) * 2 - 1 : Math.abs(mm) * 2;
    const ordered = [...this.timelineMaxT.entries()].sort((a, b) => idx(a[0]) - idx(b[0]));
    for (const [m, maxT] of ordered) {
      const node = this.getNode(m, maxT);
      if (node && this.isTimePlayers(maxT, player)) out.push(node);
    }
    return out.length ? out : null;
  }

  // ---- moves ---------------------------------------------------------------

  getStrip(from: Coord, to: Coord, timeIndex: number): number[] | null {
    // G4 (official, Wikipedia: sliders "consider only own-colour boards"):
    // a slider's path considers only boards of the colour of the board it
    // moves FROM — for a legal move that is the mover's own colour, since
    // pieces only ever move from their own boards. Cells on opponent-colour
    // boards and cells on missing boards are non-squares: they never block,
    // whatever piece sits there. Cells on same-colour boards block normally.
    // Anchoring on the from-board (not the piece) also keeps attack
    // evaluation correct: an enemy rook sitting on YOUR board still has its
    // same-board path blocked by intervening pieces (castling K4, check).
    const parity = from[from.length - 1] % 2;
    return stripCore(
      (c) => this.getPieceAt(c),
      (c) => this.getBoardFromCoordinate(c) !== null,
      from,
      to,
      timeIndex,
      (c) => {
        const node = this.nodeAt(c);
        return !node || c[c.length - 1] % 2 !== parity;
      },
    );
  }

  getRoyalty(): Coord[] | null {
    // Live royals only: the latest board of each ACTIVE timeline (past boards
    // are history snapshots, inactive timelines are frozen). Royal pieces:
    // king (1), royal queen (16) and shogi king (32); a common king (17) is
    // deliberately NOT royal. The Unity reference scans every board — see
    // SUMMARY for why this port diverges.
    const out: Coord[] = [];
    const idx = (mm: number) => (mm < 0 ? Math.abs(mm) * 2 - 1 : Math.abs(mm) * 2);
    const ordered = [...this.timelineMaxT.entries()].sort((a, b) => idx(a[0]) - idx(b[0]));
    for (const [m, maxT] of ordered) {
      if (!this.isActiveTimeline(m)) continue;
      const node = this.getNode(m, maxT);
      if (!node) continue;
      for (let s = 0; s < node.pieces.length; s++) {
        const type = pieceType(node.pieces[s]);
        if (type === 1 || type === 16 || type === 32) out.push([...indexCoord(s, this.spatialDims), node.m, node.t]);
      }
    }
    return out.length ? out : null;
  }

  applyMove(commands: MoveCommand[]): void {
    const first = commands[0];
    const from = first.from.slice();
    const to = first.to.slice();
    const L = from.length;
    const mIdx = L - 2;
    const tIdx = L - 1;
    const mIdxTo = to.length - 2;
    const tIdxTo = to.length - 1;

    const nodeFrom = this.getNode(from[mIdx], from[tIdx]);
    const nodeTo = this.getNode(to[mIdx], to[tIdx]);
    const nextTo = this.getNode(to[mIdx], to[tIdx] + 1);

    const isStandard = nodeFrom === nodeTo;
    const isAdvanceTo = nextTo === null;
    const isTimeTravel = nextTo !== null;

    if (isStandard) {
      const node = this.advanceTimeline(nodeTo!.m);
      if (node) {
        from[mIdx] = node.m;
        from[tIdx] = node.t;
        to[mIdxTo] = node.m;
        to[tIdxTo] = node.t;
      }
    } else {
      if (isAdvanceTo) {
        const node0 = this.advanceTimeline(nodeTo!.m)!;
        this.lastNodeSplit.push(node0);
        to[mIdxTo] = node0.m;
        to[tIdxTo] = node0.t;
      } else if (isTimeTravel) {
        const node0 = this.splitTimeline(nodeTo!)!;
        to[mIdxTo] = node0.m;
        to[tIdxTo] = node0.t;
      }
      const node1 = this.advanceTimeline(nodeFrom!.m)!;
      from[mIdx] = node1.m;
      from[tIdx] = node1.t;
    }

    const mf = from[mIdx];
    const tf = from[tIdx];
    const mt = to[mIdxTo];
    const tt = to[tIdxTo];

    for (const cmd of commands) {
      const cf = cmd.from.slice();
      const ct = cmd.to.slice();
      cf[cf.length - 2] = mf;
      cf[cf.length - 1] = tf;
      ct[ct.length - 2] = mt;
      ct[ct.length - 1] = tt;
      this.setPieceAt(0, cf);
      this.incrementChangeCounter(cf);
      this.setPieceAt(cmd.pfrom, ct);
      this.incrementChangeCounter(ct);
    }
  }

  // ---- snapshots -----------------------------------------------------------

  snapshot(): MvSnapshot {
    return {
      nodes: [...this.nodes.values()].map((n) => ({
        m: n.m,
        t: n.t,
        pieces: n.pieces.slice(),
        changes: n.changes.slice(),
      })),
      timelineMaxT: [...this.timelineMaxT.entries()],
      stackLen: this.gameStack.length,
    };
  }

  restore(snap: unknown): void {
    const s = snap as MvSnapshot;
    this.nodes = new Map();
    for (const n of s.nodes) this.nodes.set(MVTime.key(n.m, n.t), n);
    this.timelineMaxT = new Map(s.timelineMaxT);
    this.gameStack.length = Math.min(this.gameStack.length, s.stackLen);
    this.lastNodeSplit.length = 0;
  }
}

// ---------------------------------------------------------------------------
// Singularity — flat board, no time travel (ported from Singularity.cs)
// ---------------------------------------------------------------------------

export class Singularity implements MultiverseLike {
  readonly dims: Dims;
  readonly spatialDims: Dims;
  readonly timeIndex: number;
  readonly timeTravel = false as const;
  private root!: MVNodeState;

  constructor(dims: Dims, timeIndex: number) {
    this.dims = dims.slice();
    this.spatialDims = dims.slice();
    this.timeIndex = timeIndex;
  }

  initializeMultiverse(boardState: number[]): void {
    const size = this.spatialDims.reduce((a, b) => a * b, 1);
    const pieces = new Int32Array(size);
    for (let i = 0; i < Math.min(boardState.length, size); i++) {
      const p = boardState[i];
      pieces[i] = pieceType(p) === 30 ? 0 : p;
    }
    this.root = { m: 0, t: 0, pieces, changes: new Int32Array(size) };
  }

  loadNodes(boards: Array<{ m: number; t: number; pieces: ArrayLike<number>; moved?: ArrayLike<unknown> }>): void {
    if (boards.length) {
      this.initializeMultiverse(Array.from(boards[0].pieces));
      const moved = boards[0].moved;
      if (moved) for (let i = 0; i < moved.length && i < this.root.changes.length; i++) if (moved[i]) this.root.changes[i] = 1;
    }
  }

  getNode(m: number, t: number): MVNodeState | null {
    return m === 0 && t === 0 ? this.root : null;
  }

  nodeAt(_coord: Coord): MVNodeState | null {
    return this.root;
  }

  getBoardFromCoordinate(_coord: Coord): BoardView | null {
    return { pieces: this.root.pieces, changes: this.root.changes };
  }

  getBoardSize(): Dims {
    return this.spatialDims;
  }

  isInBounds(coord: Coord | null | undefined): boolean {
    return inBounds(coord, this.spatialDims);
  }

  getPieceAt(coord: Coord | null | undefined): number {
    if (!coord || !inBounds(coord, this.spatialDims)) return -1;
    return this.root.pieces[coordIndex(coord, this.spatialDims)];
  }

  setPieceAt(piece: number, coord: Coord): void {
    if (!coord || !inBounds(coord, this.spatialDims)) return;
    this.root.pieces[coordIndex(coord, this.spatialDims)] = piece;
  }

  incrementChangeCounter(coord: Coord): void {
    if (!coord || !inBounds(coord, this.spatialDims)) return;
    this.root.changes[coordIndex(coord, this.spatialDims)]++;
  }

  decrementChangeCounter(coord: Coord): void {
    if (!coord || !inBounds(coord, this.spatialDims)) return;
    const i = coordIndex(coord, this.spatialDims);
    this.root.changes[i]--;
    if (this.root.changes[i] < 0) this.root.changes[i] = 0;
  }

  getChangeCounter(coord: Coord): number {
    if (!this.isInBounds(coord)) return -1;
    return this.root.changes[coordIndex(coord, this.spatialDims)];
  }

  isStarting(coord: Coord): boolean {
    return this.getChangeCounter(coord) === 0;
  }

  hasTimeline(m: number): boolean {
    return m === 0;
  }

  timelineLength(m: number): number {
    return m === 0 ? 1 : 0;
  }

  timelines(): Array<[number, number]> {
    return [[0, 0]];
  }

  allNodes(): MVNodeState[] {
    return [this.root];
  }

  isTimePlayers(_t: number, _player: number): boolean {
    return true;
  }

  isPlayersBoard(_coord: Coord, _player: number): boolean {
    return true;
  }

  isBoardActive(_coord: Coord): boolean {
    return true;
  }

  presentTime(): number {
    return 0;
  }

  isActiveTimeline(_m: number): boolean {
    return true;
  }

  presentBoards(_player: number): PendingBoard[] {
    return [{ m: 0, t: 0 }];
  }

  countPlayersActiveBoards(_player: number): number {
    return 0;
  }

  boardsNeedingMove(_player: number): PendingBoard[] {
    return [{ m: 0, t: 0 }];
  }

  optionalBoards(_player: number): PendingBoard[] {
    return [];
  }

  getPlayableNodes(_player: number): MVNodeState[] | null {
    return [this.root];
  }

  getStrip(from: Coord, to: Coord, timeIndex: number): number[] | null {
    // Singularity.cs GetStrip ignores time_index (no halving of the time axis);
    // only MVTime.cs GetStrip applies it.
    return stripCore((c) => this.getPieceAt(c), () => true, from, to, -1);
  }

  getRoyalty(): Coord[] | null {
    const out: Coord[] = [];
    for (let s = 0; s < this.root.pieces.length; s++) {
      const type = pieceType(this.root.pieces[s]);
      if (type === 1 || type === 16 || type === 32) out.push(indexCoord(s, this.spatialDims));
    }
    return out.length ? out : null;
  }

  applyMove(commands: MoveCommand[]): void {
    // Singularity.ApplyMove: clear ghost pawns, then apply each command on the one board
    for (let i = 0; i < this.root.pieces.length; i++) {
      if (pieceType(this.root.pieces[i]) === 30) this.root.pieces[i] = 0;
    }
    for (const cmd of commands) {
      this.setPieceAt(0, cmd.from);
      this.incrementChangeCounter(cmd.from);
      this.setPieceAt(cmd.pfrom, cmd.to);
      this.incrementChangeCounter(cmd.to);
    }
  }

  snapshot(): unknown {
    return {
      pieces: this.root.pieces.slice(),
      changes: this.root.changes.slice(),
    };
  }

  restore(snap: unknown): void {
    const s = snap as { pieces: Int32Array; changes: Int32Array };
    this.root = { m: 0, t: 0, pieces: s.pieces.slice(), changes: s.changes.slice() };
  }
}

export { coordKey, PIECE_COUNT };
