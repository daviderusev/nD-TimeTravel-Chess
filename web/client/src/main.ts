/** nD Time Travel Chess — 2D client (vanilla TS, no framework). */
import {
  boardName,
  createGame,
  deserializeMoves,
  deserializeTurns,
  serializeMoves,
  serializeTurns,
  turnText,
  pieceColor,
  pieceType,
  VARIANTS,
  VARIANT_IDS,
  type Coord,
  type Game,
} from "../../engine/src/index";
import { boardSvg, carouselCellPx, fitCellPx, glyph, sqName, zoomCellPx } from "./render";

const PIECE_NAMES: Record<number, string> = { 1: "King", 2: "Queen", 3: "Bishop", 4: "Knight", 5: "Rook", 6: "Pawn", 16: "Royal Queen", 17: "Common King" };

interface LastAction { fx: number; fy: number; fm: number; ft: number; tx: number; ty: number; tm: number; tt: number; kind: "spatial" | "jump"; by: number; hl?: Record<string, number[]> }

interface View {
  m: number;
  t: number;
  selected: string | null; // "x,y" on the focus board
  selOrigin: string | null; // "m,t" of the board the selected piece sits on
  targets: string[]; // full coord keys ("x,y,m,t" or "x,y")
  camZoom: number; // inner grid width = camZoom x pan-container width (1 = fit all boards)
  camX: number; // persisted pan scroll
  camY: number;
  camBoard: string | null; // "m,t" zoomed to fill the screen, or null when fitted
  camCmd: "fit" | "zoom" | "present" | "scroll" | "reveal" | null; // one-shot camera move consumed by render()
  atlasPage: number;
  eink: boolean;
  flipped: boolean;
  lastByBoard: Record<string, number[]>;
  lastAction: LastAction | null;
  actions: LastAction[]; // one record per played ply, in play order; stays aligned as turns submit
  selAction: number | null; // index into actions selected from the moves list, or null
  illegal: string | null; // "m,t" whose last attempted move was illegal (king left capturable)
  notice: string | null;
  reachOnly: boolean; // dim every board the selected piece cannot reach
  checkPeek: string | null; // "m,t" whose check highlight a clicked "!" badge pins
  autoFlip: boolean; // orient boards to the side to move; manual Flip turns it off
  mapOpen?: boolean; // narrow layout: board map opened in place under the move list
  fitAll?: boolean; // narrow zoom ladder: true = fit-all level; unset/false = carousel (the default)
  peek?: string | null; // "m,t" whose cell a Time-travel peek chip flashed
}
let overState: ReturnType<Game["gameOver"]> = null;

let game: Game;
let view: View = { m: 0, t: 0, selected: null, selOrigin: null, targets: [], camZoom: 1, camX: 0, camY: 0, camBoard: null, camCmd: null, atlasPage: 0, eink: false, flipped: false, lastByBoard: {}, lastAction: null, actions: [], selAction: null, illegal: null, notice: null, reachOnly: false, checkPeek: null, autoFlip: true };

const SAVE_KEY = "ndchess:v1";

// ---------------------------------------------------------------- state helpers

function fresh(variantId: string): void {
  game = createGame({ variant: variantId, autoSubmitTurn: true });
  overState = null;
  view = { ...view, m: 0, t: 0, selected: null, selOrigin: null, targets: [], camZoom: 1, camX: 0, camY: 0, camBoard: null, camCmd: null, atlasPage: 0, flipped: false, lastByBoard: {}, lastAction: null, actions: [], selAction: null, illegal: null, notice: null, reachOnly: false, checkPeek: null };
  ensureFocus();
}

function save(): void {
  try {
    localStorage.setItem(
      SAVE_KEY,
      JSON.stringify({
        variant: game.variantId,
        turns: serializeTurns(game.turns),
        pending: serializeMoves(game.pendingMoves),
        eink: view.eink,
        flipped: view.flipped,
        autoFlip: view.autoFlip,
        actions: view.actions,
        cam: { z: view.camZoom, x: view.camX, y: view.camY, b: view.camBoard },
        m: view.m,
        t: view.t,
      }),
    );
  } catch {
    /* storage unavailable */
  }
}

function load(): void {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      const s = JSON.parse(raw);
      if (s && typeof s.variant === "string" && VARIANTS[s.variant]) {
        game = createGame({ variant: s.variant, autoSubmitTurn: true });
        const dTurns = deserializeTurns(s.turns ?? []);
        const dPending = deserializeMoves(s.pending ?? []);
        game.loadHistory(dTurns, dPending);
        const autoFlip = s.autoFlip !== false;
        const cam = (s.cam && typeof s.cam === "object") ? s.cam : {};
        let acts: LastAction[] = Array.isArray(s.actions) ? s.actions : [];
        let lb: Record<string, number[]> = {};
        if (acts.length) {
          for (const a of acts) if (a.hl) Object.assign(lb, a.hl);
        } else if (dTurns.length || dPending.length) {
          const rb = rebuildActions(dTurns, dPending); // pre-actions save: replay to rebuild records
          acts = rb.actions;
          lb = rb.lastByBoard;
        }
        view = { m: s.m ?? 0, t: s.t ?? 0, selected: null, selOrigin: null, targets: [], camZoom: typeof cam.z === "number" ? cam.z : 1, camX: cam.x ?? 0, camY: cam.y ?? 0, camBoard: cam.b ?? null, camCmd: null, atlasPage: 0, eink: !!s.eink, flipped: autoFlip ? game.currentPlayer === 1 : !!s.flipped, autoFlip, lastByBoard: lb, lastAction: acts[acts.length - 1] ?? null, actions: acts, selAction: null, illegal: null, notice: null, reachOnly: false, checkPeek: null };
        ensureFocus();
        return;
      }
    }
  } catch {
    /* corrupt save: fall through to a new game */
  }
  fresh("tt-standard");
}

function nodeAt(m: number, t: number) {
  return game.mv.getNode(m, t);
}

function maxT(m: number): number {
  let out = -1;
  for (const [mm, t] of game.mv.timelines()) if (mm === m) out = Math.max(out, t);
  return out;
}

function coord(x: number, y: number, m = view.m, t = view.t): Coord {
  return game.isTimeTravel ? [x, y, m, t] : [x, y];
}

/** Spatial dims of the current variant (5x5 variants are not 8x8). */
const DX = (): number => game.dims[0] || 8;
const DY = (): number => game.dims[1] || 8;
const sqi = (x: number, y: number): number => x + DX() * y;

// ---------------------------------------------------------------- camera sizing
// camZoom is a multiplier of the FIT cell (not of the pane width); camBoard
// switches to the zoom-to-board cell. Pane size is measured from the live
// .mvpan (applyCamera / resize) with a first-render estimate as fallback.
let paneW = 0;
let paneH = 0;
const GAP = (): number => (typeof window !== "undefined" && window.innerWidth <= 1023 ? 12 : 20);
const paneWPx = (): number => paneW || (window.innerWidth - (window.innerWidth >= 1024 ? 380 : 16));
const paneHPx = (): number => paneH || Math.max(320, window.innerHeight - 200);
function gridDims(): { cols: number; rows: number } {
  const w = presentWidth();
  const ms = new Set<number>();
  for (const [m] of game.mv.timelines()) if (Math.abs(m) <= w) ms.add(m);
  return { cols: gridCols(), rows: Math.max(1, ms.size) };
}
const fitCell = (): number => { const d = gridDims(); return fitCellPx(paneWPx(), paneHPx(), d.cols, d.rows, GAP()); };
const narrow = (): boolean => typeof window !== "undefined" && window.innerWidth <= 1023;
/** Carousel is the narrow default zoom; it is off while zoomed to one board or at the fit-all level. */
const carouselOn = (): boolean => narrow() && !view.camBoard && !view.fitAll;
/** The cell the zoom multiplier applies to: carousel cell on narrow, fit cell otherwise. */
const baseCell = (): number => (narrow() && !view.fitAll ? carouselCellPx(paneWPx()) : fitCell());
const cellPx = (): number => (view.camBoard ? zoomCellPx(paneWPx(), paneHPx()) : Math.max(72, Math.round(baseCell() * view.camZoom)));
/** Zoom ceiling: the level at which the active (focused) board exactly fits the pane. */
const maxZoom = (): number => Math.max(1, zoomCellPx(paneWPx(), paneHPx()) / baseCell());
const gridWPx = (): number => { const d = gridDims(); return (carouselOn() ? 0 : 44) + d.cols * cellPx() + (d.cols - 1) * GAP(); };
/** Carousel edge padding so the FIRST and LAST board can snap to the centre too. */
function carouselPadX(el: HTMLElement | null): number {
  const pan = el ? (el.parentElement as HTMLElement | null) : null;
  if (!pan || !carouselOn() || view.camBoard) return 0;
  return Math.max(0, Math.round((pan.clientWidth - cellPx()) / 2));
}
function sizeZoomEl(el: HTMLElement | null): void {
  if (!el) return;
  el.style.setProperty("--cell", `${cellPx()}px`);
  const pad = carouselPadX(el);
  el.style.paddingInline = pad ? `${pad}px` : "0";
  el.style.width = `${gridWPx() + pad * 2}px`;
}
let lastFocusKey = ""; // focus board as of the last applyCamera: a change means "centre it"

/** Animation master switch: off for e-ink and for reduced-motion users. */
const ANIM_OK = (): boolean => !view.eink && !(typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

function isPresentBoard(m = view.m, t = view.t): boolean {
  return !game.isTimeTravel || t === maxT(m);
}

function focusPlayable(): boolean {
  if (!game.isTimeTravel) return true;
  return game.pendingBoards(game.currentPlayer).some((b) => b.m === view.m && b.t === view.t);
}

type FocusKind = "playable" | "historical" | "nomove";

function isHistorical(): boolean {
  return game.isTimeTravel && view.t < maxT(view.m);
}

function kindFor(m: number, t: number): FocusKind {
  if (!game.isTimeTravel) return "playable";
  if (t < maxT(m)) return "historical";
  return game.pendingBoards(game.currentPlayer).some((b) => b.m === m && b.t === t) ? "playable" : "nomove";
}

function focusKind(): FocusKind {
  return kindFor(view.m, view.t);
}

interface PresentCtx { pendingSet: Set<string>; presentT: number | null; activeMs: Set<number> }

/** The Present: earliest playable column; its timelines are the active ones. */
function presentCtx(list: Array<{ m: number; t: number }> = game.pendingBoards(game.currentPlayer)): PresentCtx {
  if (!game.isTimeTravel) return { pendingSet: new Set(["0,0"]), presentT: 0, activeMs: new Set([0]) };
  return { pendingSet: new Set(list.map((b) => `${b.m},${b.t}`)), presentT: list.length ? Math.min(...list.map((b) => b.t)) : null, activeMs: new Set(list.map((b) => b.m)) };
}

/** Side to move on a board: current player on must-play boards; a present board
 *  already played flips to the next player, and each step into the past flips again. */
function sideToMove(m: number, t: number, ctx: PresentCtx): number {
  if (ctx.pendingSet.has(`${m},${t}`)) return game.currentPlayer;
  const presentSide = 1 - game.currentPlayer;
  return (maxT(m) - t) % 2 === 0 ? presentSide : 1 - presentSide;
}

/** Frame language: frame-w/frame-b = side to move, playable = thick, past = thin, illegal = red. */
function frameCls(m: number, t: number, ctx: PresentCtx, isCheck = false): string {
  const key = `${m},${t}`;
  const need = ctx.pendingSet.has(key);
  const isPres = t === maxT(m);
  return ["frame-" + (sideToMove(m, t, ctx) === 0 ? "w" : "b"), need ? "playable" : isPres ? "optional" : "past", need ? "need" : "", isCheck || view.illegal === key || view.checkPeek === key ? "illegal" : "", ctx.presentT !== null && t === ctx.presentT ? "present-col" : "", ctx.activeMs.size && !ctx.activeMs.has(m) ? "inactive" : "active"].filter(Boolean).join(" ");
}

function kingIdxAt(m: number, t: number): number | null {
  const node = nodeAt(m, t);
  if (!node) return null;
  for (let i = 0; i < DX() * DY(); i++) { const p = (node.pieces[i] ?? 0) | 0; if (p > 0 && (p % 64 === 1 || p % 64 === 16 || p % 64 === 32) && Math.trunc(p / 64) === game.currentPlayer) return i; }
  return null;
}

/** Opponent pieces (on any board) whose targets include the king on (km,kt). */
function attackersTo(km: number, kt: number): Array<{ x: number; y: number; m: number; t: number }> {
  const k = kingIdxAt(km, kt);
  if (k === null) return [];
  const kx = k % DX(), ky = Math.floor(k / DX());
  const out: Array<{ x: number; y: number; m: number; t: number }> = [];
  for (const [m, t] of game.mv.timelines()) {
    const n = nodeAt(m, t);
    if (!n) continue;
    for (let i = 0; i < DX() * DY(); i++) {
      const p = (n.pieces[i] ?? 0) | 0;
      if (!p || pieceColor(p) === game.currentPlayer) continue;
      let tg: ReturnType<Game["targets"]>;
      try { tg = game.targets((game.isTimeTravel ? [i % DX(), Math.floor(i / DX()), m, t] : [i % DX(), Math.floor(i / DX())]) as Coord); } catch { continue; }
      if (tg?.some((c) => c[0] === kx && c[1] === ky && (!game.isTimeTravel || (c[2] === km && c[3] === kt)))) out.push({ x: i % DX(), y: Math.floor(i / DX()), m, t });
    }
  }
  return out;
}

function timelineMaxMap(): Map<number, number> {
  const map = new Map<number, number>();
  for (const [m, t] of game.mv.timelines()) map.set(m, Math.max(map.get(m) ?? -1, t));
  return map;
}

function advancedM(before: Map<number, number>, targetT: number, originM: number): number | null {
  const hits = [...game.mv.timelines()].filter(([m, t]) => t === targetT && before.get(m) !== t).map(([m]) => m);
  if (hits.length === 1) return hits[0];
  const nonOrigin = hits.filter((m) => m !== originM);
  return nonOrigin.length === 1 ? nonOrigin[0] : null;
}

type MoveT = Game["turns"][number][number];

/** Record for one played ply, computed from the post-move state of the global
 *  game (shared by live play in playTarget and by reload replay). */
function buildAction(from: number[], to: number[], before: Map<number, number>, mover: number): { rec: LastAction; destM: number | null } {
  const fx = from[0], fy = from[1], originM = from[2] ?? 0, originT = from[3] ?? 0;
  const fromIdx = sqi(fx, fy);
  const toIdx = sqi(to[0], to[1]);
  let destM: number | null = null;
  const hl: Record<string, number[]> = {};
  if (!game.isTimeTravel) {
    hl["0,0"] = [fromIdx, toIdx];
  } else if (to.length < 4 || (to[2] === originM && to[3] === originT)) {
    // standard move: the timeline advanced in place, so both squares show on its new present board
    hl[`${originM},${maxT(originM)}`] = [fromIdx, toIdx];
  } else {
    // time-travel move: from-square on the advanced origin board, to-square where the piece now sits
    hl[`${originM},${maxT(originM)}`] = [fromIdx];
    const destT = to[3] + 1;
    destM = advancedM(before, destT, originM) ?? to[2];
    hl[`${destM},${destT}`] = [toIdx];
  }
  const kind: LastAction["kind"] = !game.isTimeTravel || to.length < 4 || (to[2] === originM && to[3] === originT) ? "spatial" : "jump";
  const rec: LastAction = { fx, fy, fm: originM, ft: originT, tx: to[0], ty: to[1], tm: game.isTimeTravel ? (kind === "spatial" ? originM : (destM ?? to[2])) : 0, tt: game.isTimeTravel ? (kind === "spatial" ? maxT(originM) : to[3] + 1) : 0, kind, by: mover, hl };
  return { rec, destM };
}

/** Fallback for saves written before actions were persisted: replay the
 *  stored moves on a scratch game and rebuild the action records. */
function rebuildActions(turns: MoveT[][], pending: MoveT[]): { actions: LastAction[]; lastByBoard: Record<string, number[]> } {
  const actions: LastAction[] = [];
  const lastByBoard: Record<string, number[]> = {};
  const real = game;
  try {
    const scratch = createGame({ variant: real.variantId, autoSubmitTurn: false });
    game = scratch;
    const applyAll = (moves: MoveT[]): void => {
      for (const mv of moves) {
        const c0 = mv.commands?.[0];
        if (!c0) continue;
        const before = timelineMaxMap();
        const mover = scratch.currentPlayer;
        if (!scratch.applyMove(c0.from as Coord, c0.to as Coord)) continue;
        const { rec } = buildAction(c0.from, c0.to, before, mover);
        actions.push(rec);
        Object.assign(lastByBoard, rec.hl);
      }
    };
    for (const turn of turns) {
      applyAll(turn);
      scratch.submitTurn();
    }
    applyAll(pending);
  } catch {
    /* unrebuildable save: live play still works, records stay empty */
  } finally {
    game = real;
  }
  return { actions, lastByBoard };
}

function ensureFocus(): void {
  if (!game.isTimeTravel) {
    view.m = 0;
    view.t = 0;
    return;
  }
  if (nodeAt(view.m, view.t)) return;
  const pb = game.pendingBoards(game.currentPlayer);
  if (pb.length) {
    view.m = pb[0].m;
    view.t = pb[0].t;
    return;
  }
  const tls = game.mv.timelines();
  const t0 = tls.find(([m]) => m === 0);
  const pick = t0 ?? tls[0];
  if (pick) {
    view.m = pick[0];
    view.t = pick[1];
  }
}

function clearSel(): void {
  view.selected = null;
  view.selOrigin = null;
  view.targets = [];
  view.reachOnly = false;
  view.peek = null;
}

function selectedLabel(): string {
  if (!view.selected) return "Selected piece";
  const [x, y] = view.selected.split(",").map(Number);
  const [om, ot] = (view.selOrigin ?? `${view.m},${view.t}`).split(",").map(Number);
  const p = game.getPiece((game.isTimeTravel ? [x, y, om, ot] : [x, y]) as Coord) as number;
  return `${PIECE_NAMES[pieceType(p)] ?? "Piece"} ${sqName(x, y)}`;
}

// ---------------------------------------------------------------- actions

function clickSquare(x: number, y: number): void {
  if (overState) {
    view.notice = "Game over — start a New game, or Undo to take back the last move.";
    return;
  }
  // Cross-board: a click on a focused destination board plays a jump target
  // of the piece selected on its origin board, and never drops the selection.
  if (view.selected && view.selOrigin && view.selOrigin !== `${view.m},${view.t}`) {
    const idx = view.targets.indexOf(coord(x, y).join(","));
    if (idx >= 0) {
      playTarget(idx);
      return;
    }
    view.notice = `${selectedLabel()} has no target on ${boardName(view.m, view.t)} — selection kept.`;
    return;
  }
  const kind = focusKind();
  if (kind !== "playable") {
    clearSel();
    if (kind === "historical") {
      view.notice = `${boardName(view.m, view.t)} is in the past and read-only. Use “Next board” or jump to the present.`;
    } else if (game.canSubmitTurn()) {
      view.notice = `${boardName(view.m, view.t)}: No moves to play here — submit your turn.`;
    } else {
      view.notice = `${boardName(view.m, view.t)}: No moves to play here — pick a board needing a move.`;
    }
    return;
  }
  view.notice = null;
  if (view.selected) {
    const k = coord(x, y).join(",");
    const idx = view.targets.indexOf(k);
    if (idx >= 0) {
      playTarget(idx);
      return;
    }
  }
  const key = `${x},${y}`;
  if (view.selected === key) {
    clearSel();
    return;
  }
  const piece = game.getPiece(coord(x, y));
  if (piece <= 0) {
    clearSel();
    return;
  }
  const tg = game.targets(coord(x, y));
  view.selected = key;
  view.selOrigin = `${view.m},${view.t}`;
  view.targets = tg ? tg.map((c) => c.join(",")) : [];
}

/** Multiverse click: select on any playable board, play a target on ANY board. */
function clickBoardSquare(x: number, y: number, m: number, t: number): void {
  if (overState) {
    view.notice = "Game over — start a New game, or Undo to take back the last move.";
    return;
  }
  if (view.selected) {
    const idx = view.targets.indexOf(game.isTimeTravel ? `${x},${y},${m},${t}` : `${x},${y}`);
    if (idx >= 0) {
      playTarget(idx);
      return;
    }
  }
  const piece = game.getPiece((game.isTimeTravel ? [x, y, m, t] : [x, y]) as Coord) as number;
  const own = piece > 0 && pieceColor(piece) === game.currentPlayer;
  const kind = kindFor(m, t);
  if (kind !== "playable") {
    if (view.selected && !own) {
      view.notice = `${selectedLabel()} has no target on ${boardName(m, t)} — selection kept.`;
      return;
    }
    clearSel();
    view.notice =
      kind === "historical"
        ? `${boardName(m, t)} is in the past and read-only.`
        : `${boardName(m, t)}: No moves to play here — pick a board needing a move.`;
    return;
  }
  if (!own) {
    if (view.selected) view.notice = `${selectedLabel()} has no target on ${boardName(m, t)} — selection kept.`;
    else clearSel();
    return;
  }
  view.notice = null;
  if (view.selected === `${x},${y}` && view.selOrigin === `${m},${t}`) {
    clearSel();
    return;
  }
  const tg = game.targets((game.isTimeTravel ? [x, y, m, t] : [x, y]) as Coord);
  view.selected = `${x},${y}`;
  view.selOrigin = `${m},${t}`;
  view.targets = tg ? tg.map((c) => c.join(",")) : [];
  view.m = m; // keep hint / jump list / focus outline coherent with the selection
  view.t = t;
  // NO camera move on selection: the player stays on the board they tapped.
}

function playTarget(i: number): void {
  if (overState) { view.notice = "Game over — start a New game, or Undo to take back the last move."; return; }
  if (!view.selected) return;
  const [fx, fy] = view.selected.split(",").map(Number);
  const to = view.targets[i].split(",").map(Number);
  const [originM, originT] = (view.selOrigin ?? `${view.m},${view.t}`).split(",").map(Number);
  const kind = kindFor(originM, originT);
  if (kind !== "playable") {
    view.notice =
      kind === "historical"
        ? `${boardName(originM, originT)} is in the past and read-only — moves only count on a present board that still needs one.`
        : game.canSubmitTurn()
          ? "No moves to play here — submit your turn."
          : "No moves to play here — pick a board needing a move.";
    return; // keep the selection: never fail silently
  }
  const before = timelineMaxMap();
  const mover = game.currentPlayer;
  const mv = game.applyMove((game.isTimeTravel ? [fx, fy, originM, originT] : [fx, fy]) as Coord, to);
  if (!mv) {
    view.notice = "That move is not legal here — it may leave a king in check. Pick another target.";
    view.illegal = `${originM},${originT}`; // red frame on the board that would lose its king
    return; // keep the selection so the player can retry
  }
  const { rec, destM } = buildAction(game.isTimeTravel ? [fx, fy, originM, originT] : [fx, fy], to, before, mover);
  Object.assign(view.lastByBoard, rec.hl);
  view.lastAction = rec;
  view.actions.push(view.lastAction); // per-ply record; not cleared on submit, so indexes stay aligned with the moves list
  view.selAction = null;
  view.illegal = null;
  view.checkPeek = null;
  view.notice = null;
  clearSel();
  afterMove(to, destM);
}

function afterMove(to: number[], destM: number | null = null): void {
  if (!game.isTimeTravel) return;
  const pb = game.pendingBoards(game.currentPlayer);
  if (pb.length) {
    view.m = pb[0].m;
    view.t = pb[0].t;
    return;
  }
  // follow the timeline the move landed on to its new present board
  const m = destM ?? to[2];
  view.m = m;
  view.t = maxT(m);
}

function doSubmit(): void {
  if (overState || !game.submitTurn()) return;
  clearSel();
  goNextPending();
}

function goNextPending(): void {
  const pb = game.pendingBoards(game.currentPlayer);
  if (pb.length) {
    const idx = pb.findIndex((b) => b.m === view.m && b.t === view.t);
    const pick = pb[(idx + 1) % pb.length];
    view.m = pick.m;
    view.t = pick.t;
    view.notice = null;
    clearSel();
    return;
  }
  ensureFocus();
}

function doUndo(): void {
  if (!game.undo()) return;
  clearSel();
  view.actions.pop();
  view.selAction = null;
  view.lastByBoard = {}; view.lastAction = null; view.illegal = null; view.checkPeek = null; view.notice = null;
  ensureFocus();
}

function stepT(d: number): void {
  if (!game.isTimeTravel) return;
  const t = view.t + d;
  if (t < 0 || !nodeAt(view.m, t)) return;
  view.t = t;
  clearSel();
}

function stepM(d: number): void {
  if (!game.isTimeTravel) return;
  const ms = game.mv.timelines().map(([m]) => m).sort((a, b) => a - b);
  const i = ms.indexOf(view.m);
  const j = Math.min(ms.length - 1, Math.max(0, i + d));
  if (j === i) return;
  view.m = ms[j];
  view.t = Math.min(view.t, maxT(view.m));
  if (!nodeAt(view.m, view.t)) view.t = maxT(view.m);
  clearSel();
}

function focusBoard(m: number, t: number): void {
  if (!nodeAt(m, t)) return;
  if (view.selected) {
    // Timeline-strip / atlas clicks keep a live selection: show its targets
    // on the newly focused board, or explain that it has none there.
    const has = view.targets.some((k) => {
      const c = k.split(",").map(Number);
      return !game.isTimeTravel || (c[2] === m && c[3] === t);
    });
    view.m = m;
    view.t = t;
    view.notice = has ? null : `${selectedLabel()} has no targets on ${boardName(m, t)} — selection kept.`;
    return;
  }
  view.m = m;
  view.t = t;
  view.notice = null;
  clearSel();
}

// ---------------------------------------------------------------- move list selection

function applySelAction(idx: number): void {
  const a = view.actions[idx];
  if (!a) return;
  view.selAction = idx;
  clearSel();
  if (nodeAt(a.tm, a.tt)) { view.m = a.tm; view.t = a.tt; } // focus the destination board
}

function selectAction(idx: number): void {
  if (!view.actions[idx]) return; // e.g. history loaded without records: clicking does nothing
  if (view.selAction === idx) { view.selAction = null; return; } // click again to clear the highlight
  applySelAction(idx);
}

function stepAction(d: number): void {
  if (!view.actions.length) return;
  const idx = view.selAction == null ? (d > 0 ? 0 : view.actions.length - 1) : Math.min(view.actions.length - 1, Math.max(0, view.selAction + d));
  applySelAction(idx);
}

/** The action whose highlight/arrows are shown: the selected ply's, else the latest move's. */
function effAction(): LastAction | null {
  return (view.selAction != null ? view.actions[view.selAction] : null) ?? view.lastAction;
}

function effLastByBoard(): Record<string, number[]> {
  const a = view.selAction != null ? view.actions[view.selAction] : null;
  if (!a) return view.lastByBoard;
  if (a.hl) return a.hl;
  return a.kind === "spatial" ? { [`${a.tm},${a.tt}`]: [sqi(a.fx, a.fy), sqi(a.tx, a.ty)] } : { [`${a.fm},${a.ft}`]: [sqi(a.fx, a.fy)], [`${a.tm},${a.tt}`]: [sqi(a.tx, a.ty)] };
}

function boardTag(m: number, t: number): string {
  return `T${t} L${m > 0 ? "+" : ""}${m}`;
}

/** Boards a selection touches: its origin board plus every target board. */
function targetBoardSet(): Set<string> {
  const out = new Set<string>();
  if (view.selOrigin) out.add(view.selOrigin);
  for (const k of view.targets) { const c = k.split(",").map(Number); if (c.length > 3) out.add(`${c[2]},${c[3]}`); }
  return out;
}

// ---------------------------------------------------------------- rendering

function esc(s: string): string {
  return s.replace(/[&<>]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;"));
}

function gridCols(): number { let n = 1; for (const [m] of game.mv.timelines()) n = Math.max(n, maxT(m) + 1); return n; }

function presentWidth(): number {
  let pos = 0;
  let neg = 0;
  for (const [m] of game.mv.timelines()) {
    if (m > 0) pos = Math.max(pos, m);
    if (m < 0) neg = Math.max(neg, -m);
  }
  return Math.min(pos, neg) + 1;
}

/** One shared legend: frame / arrow / atlas conventions, behind a (?) toggle. */
function legendHelpHtml(): string {
  return `<details class="help"><summary class="helpbtn" title="Legend" aria-label="Legend help">?</summary><div class="helppop"><h3>Board states — one language everywhere (grid, map, flat board)</h3><ul><li>Frame light / dark = White / Black to move there</li><li>Green frame = a board you still must play this turn · dashed = optional future board · thin + dimmed = past, read-only</li><li>Purple edge = the present column · purple dot on L = active timeline · faded row = inactive timeline</li><li>Red frame or red ! = check / a move that would lose a king</li><li>Green square = selected piece · dots = legal targets · ring = capture · yellow squares = last move · periwinkle squares = jump departure/landing · dimmed board = this piece cannot reach it</li></ul><h3>Arrows</h3><ul><li>Straight, inside one board, yellow = a normal (spatial) move</li><li>Curved, between boards, periwinkle = time travel / a new timeline</li><li>Red = check · pale arrows = previews for the selected piece</li></ul><h3>Turn order</h3><p>The numbered queue under the turn bar is the order to play the boards in. Play each one, then End turn.</p><h3>Play</h3><p>Tap a piece, then a target square (or pick a target from the list). Click any board in the grid or on the board map to focus it.</p><h3>Keys</h3><p>←/→ time · ↑/↓ timeline · n next board · u undo · Enter end turn · e e-ink · f flip · [ ] step recorded move · Esc clear it.</p></div></details>`;
}

/** Boards a selected piece can reach (its origin + every target board), or null
 *  when it has no off-board targets — the official game's reachable set. */
function reachableBoards(): Set<string> | null {
  if (!view.selOrigin || !view.targets.length) return null;
  const boards = new Set<string>([view.selOrigin]);
  let off = false;
  for (const k of view.targets) {
    const c = k.split(",").map(Number);
    if (c.length > 3) {
      boards.add(`${c[2]},${c[3]}`);
      if (`${c[2]},${c[3]}` !== view.selOrigin) off = true;
    }
  }
  return off ? boards : null;
}

function reachCls(m: number, t: number): string {
  const r = reachableBoards();
  return view.reachOnly && r && !r.has(`${m},${t}`) ? " unreach" : "";
}

/** Ordered turn queue: pending boards in present order, current board first. */
function queueHtml(pendingList: Array<{ m: number; t: number }>): string {
  if (!game.isTimeTravel || pendingList.length < 2) return "";
  const chips = pendingList.map((b, i) => `<button class="qchip need${b.m === view.m && b.t === view.t ? " on" : ""}" data-board="${b.m},${b.t}" title="Play board ${i + 1} of ${pendingList.length}: ${boardName(b.m, b.t)}">${i + 1} · ${boardTag(b.m, b.t)}</button>`).join("");
  return `<div class="queue" aria-label="Boards to play this turn, in order"><span class="rail-lbl">Up next</span>${chips}</div>`;
}

/** Timeline rail (L chips to each timeline's present, a camera shortcut) +
 *  the reachable-only toggle. The Time rail is gone: the grid IS the time axis. */
function railsHtml(): string {
  if (!game.isTimeTravel) return "";
  const pendingList = game.pendingBoards();
  const pending = new Set(pendingList.map((b) => `${b.m},${b.t}`));
  const checks = new Set(game.isInCheck() ? game.checkBoards().map((b) => `${b.m},${b.t}`) : []);
  const ctx = presentCtx(pendingList);
  const lchips = [...new Set(game.mv.timelines().map(([m]) => m))]
    .sort((a, b) => b - a)
    .map((m) => {
      const n = pendingList.filter((b) => b.m === m).length;
      const cls = ["rchip", ctx.activeMs.has(m) ? "active" : "inactive", m === view.m ? "on" : "", reachCls(m, maxT(m)).trim()].filter(Boolean).join(" ");
      return `<button class="${cls}" data-board="${m},${maxT(m)}" title="Go to ${boardName(m, maxT(m))} (present of L${m})">L${m > 0 ? "+" : ""}${m}${n ? ` · ${n}` : ""}</button>`;
    })
    .join("");
  return `<div class="rails"><div class="rail lrail"><span class="rail-lbl">Timelines</span>${lchips}</div></div>`;
}

/** Minimap: the whole multiverse as one compact T×L grid (5DC OL / net view);
 *  tap a cell to focus that board. Replaces the old timeline strip. */
function minimapHtml(): string {
  if (!game.isTimeTravel) return "";
  const pending = new Set(game.pendingBoards().map((b) => `${b.m},${b.t}`));
  const checks = new Set(game.isInCheck() ? game.checkBoards().map((b) => `${b.m},${b.t}`) : []);
  const ctx = presentCtx();
  const tgtB = targetBoardSet();
  const ms = [...new Set(game.mv.timelines().map(([m]) => m))].sort((a, b) => b - a);
  const maxAll = Math.max(0, ...ms.map((m) => maxT(m)));
  const head = `<div class="mmrow"><span class="mmlbl"></span>${Array.from({ length: maxAll + 1 }, (_, t) => `<span class="mmhead${t === ctx.presentT ? " pcol" : ""}">T${t}</span>`).join("")}</div>`;
  const rows = ms.map((m) => {
    const cells = Array.from({ length: maxAll + 1 }, (_, t) => {
      if (!nodeAt(m, t)) return '<span class="mmcell empty"></span>';
      const key = `${m},${t}`;
      const cls = ["mmcell", t === ctx.presentT ? "pcol" : "", pending.has(key) ? "need" : "", checks.has(key) ? "chk" : "", m === view.m && t === view.t ? "on" : "", ctx.activeMs.has(m) ? "" : "inactive", tgtB.has(key) ? "tgt" : "", reachCls(m, t).trim()].filter(Boolean).join(" ");
      return `<button class="${cls}" data-board="${key}" title="Focus ${boardName(m, t)}" aria-label="Focus ${boardName(m, t)}"></button>`;
    }).join("");
    return `<div class="mmrow"><span class="mmlbl">L${m > 0 ? "+" : ""}${m}</span>${cells}</div>`;
  }).join("");
  return `<div class="minimap" aria-label="Minimap: whole multiverse, tap a cell to focus that board">${head}${rows}</div>`;
}

function multiverseHtml(pending: Set<string>, checks: Set<string>): string {
  const w = presentWidth();
  const ms = [...new Set(game.mv.timelines().map(([m]) => m))]
    .filter((m) => Math.abs(m) <= w)
    .sort((a, b) => b - a); // + timelines on top
  const maxAll = Math.max(0, ...ms.map((m) => maxT(m)));
  const ctx = presentCtx(game.pendingBoards(game.currentPlayer));
  const tgtBoards = targetBoardSet();
  const rows = ms.map((m) => {
    const cells: string[] = [];
    for (let t = 0; t <= maxAll; t++) {
      const node = nodeAt(m, t);
      if (!node) {
        cells.push('<div class="mvcell empty"></div>');
        continue;
      }
      const need = pending.has(`${m},${t}`);
      const isPres = t === maxT(m);
      const isFocus = m === view.m && t === view.t;
      const isCheck = checks.has(`${m},${t}`);
      let sel: number | null = null;
      const tgt = new Set<number>();
      const cap = new Set<number>();
      if (view.selected && view.selOrigin === `${m},${t}`) {
        const [sx, sy] = view.selected.split(",").map(Number);
        sel = sqi(sx, sy);
      }
      for (const k of view.targets) {
        const c = k.split(",").map(Number);
        if (c[2] !== m || c[3] !== t) continue;
        const i = sqi(c[0], c[1]);
        tgt.add(i);
        if (((node.pieces[i] ?? 0) | 0) !== 0) cap.add(i);
      }
      let chk: number | null = null;
      if (isCheck) {
        for (let i = 0; i < DX() * DY(); i++) {
          const p = (node.pieces[i] ?? 0) | 0;
          if (p > 0 && (p % 64 === 1 || p % 64 === 16 || p % 64 === 32) && Math.trunc(p / 64) === game.currentPlayer) { chk = i; break; }
        }
      }
      const lastSet = new Set(effLastByBoard()[`${m},${t}`] ?? []);
      const jumpSet = new Set<number>();
      const la = effAction();
      if (la?.kind === "jump") for (const i of [...lastSet]) {
        const isJump = la.hl ? (la.hl[`${m},${t}`] ?? []).includes(i) : (la.fm === m && la.ft === maxT(m) && sqi(la.fx, la.fy) === i) || (la.tm === m && la.tt === t && sqi(la.tx, la.ty) === i);
        if (isJump) { lastSet.delete(i); jumpSet.add(i); }
      }
      // C: a spatial last move is an in-board arrow on its destination board only
      const mvArrows = la?.kind === "spatial" && la.tm === m && la.tt === t ? [{ from: sqi(la.fx, la.fy), to: sqi(la.tx, la.ty), kind: "spatial" as const }] : [];
      const mvAnim = ANIM_OK() && la?.kind === "spatial" && la.tm === m && la.tt === t && view.selAction == null ? { from: sqi(la.fx, la.fy), to: sqi(la.tx, la.ty) } : null;
      const isNew = view.selAction == null && la != null && ((la.tm === m && la.tt === t) || (la.kind === "jump" && la.fm === m && t === maxT(m)));
      const states = [need ? "Needs move" : "", isCheck ? "Check" : "", isPres ? (need ? "Present" : "Optional · Present") : "Past"].filter(Boolean).join(" · ");
      const cls = ["mvcell", frameCls(m, t, ctx, isCheck), isPres ? "present" : "", isFocus ? "on" : "", isCheck ? "chk" : "", isNew ? "newboard" : "", tgtBoards.has(`${m},${t}`) ? "tgtboard" : "", view.peek === `${m},${t}` ? "peek" : "", reachCls(m, t).trim()].filter(Boolean).join(" ");
      const bang = isCheck ? `<button class="checkbang" data-check="${m},${t}" title="Show the check on ${boardName(m, t)}" aria-label="Check on ${boardName(m, t)}">!</button>` : "";
      // the selected piece announces its off-board targets right on its square
      const offN = sel != null ? view.targets.filter((k) => { const c = k.split(",").map(Number); return c[2] !== m || c[3] !== t; }).length : 0;
      // a neighbouring target board advertises the swipe: "→ T1 · 2"
      const tgtN = view.targets.filter((k) => { const c = k.split(",").map(Number); return c[2] === m && c[3] === t; }).length;
      const peekHint = tgtN && m === view.m && Math.abs(t - view.t) === 1 ? `<span class="peekhint ${t < view.t ? "l" : "r"}">${t < view.t ? "←" : "→"} T${t} · ${tgtN}</span>` : "";
      cells.push(
        `<div class="${cls}" data-mvcell="${m},${t}"><button class="mvtag" data-mvfocus="${m},${t}" title="Zoom ${boardName(m, t)}${states ? ` · ${states}` : ""} — tap again to fit all" aria-label="Zoom ${boardName(m, t)}${states ? ` · ${states}` : ""}">T${t} L${m > 0 ? "+" : ""}${m}</button>${bang}${peekHint}${boardSvg({ pieces: node.pieces, selected: sel, targets: tgt, captures: cap, check: chk, last: lastSet, jumpSq: jumpSet, badge: sel != null && offN ? { idx: sel, text: `⟲${offN}` } : null, arrows: mvArrows, anim: mvAnim, labels: true, cellPx: cellPx(), dx: DX(), dy: DY(), cls: isFocus ? "mvboard focus" : "mvboard", bsq: `${m},${t}`, sqAttr: isFocus, flip: view.flipped })}</div>`,
      );
    }
    return `<div class="mvrow ${ctx.activeMs.has(m) ? "active" : "inactive"}">${'<span class="mv-llbl ' + (ctx.activeMs.has(m) ? "active" : "") + '">L' + (m > 0 ? "+" : "") + m + (ctx.activeMs.has(m) ? " ●" : "") + "</span>"}${cells.join("")}</div>`;
  });
  const axis = `<div class="mvaxis"><span class="mvcorner">L \\ T</span>${Array.from({ length: maxAll + 1 }, (_, t) => `<span class="mv-tlbl${t === ctx.presentT ? " pcol" : ""}">T${t}${t === ctx.presentT ? " ▼ present" : ""}</span>`).join("")}</div>`;
  return `<div class="mvwrap">${axis}<div class="mvgrid">${rows.join("")}</div></div>`;
}

/** Overlay arrows between boards in the multiverse grid, measured from the live DOM. */
function drawMvArrows(checkAtk: Array<{ x: number; y: number; m: number; t: number; km: number; kt: number }>): void {
  const grid = document.querySelector(".mvgrid");
  if (!grid) return;
  type Pt = readonly [number, number, number, number];
  const acts: Array<{ f: Pt; t: Pt; kind: string; sel?: boolean }> = [];
  // NO selection arrows: a selection is dots on target squares + the target
  // boards' frame glow + minimap flash. Only the last action's jump and any
  // check arrows are drawn in this overlay.
  // C: spatial last moves are drawn in-board by boardSvg (see multiverseHtml);
  // only a jump/branch gets a curved cross-board overlay arrow, from the origin
  // timeline's advanced board (fm, ft+1) to the board the piece landed on.
  const la0 = effAction(); if (la0?.kind === "jump") { const la = la0; const ftAdv = nodeAt(la.fm, la.ft + 1) ? la.ft + 1 : la.ft; acts.push({ f: [la.fx, la.fy, la.fm, ftAdv], t: [la.tx, la.ty, la.tm, la.tt], kind: "jump" }); }
  for (const a of checkAtk) { const k = kingIdxAt(a.km, a.kt); if (k !== null) acts.push({ f: [a.x, a.y, a.m, a.t], t: [k % DX(), Math.floor(k / DX()), a.km, a.kt], kind: "check" }); }
  if (!acts.length) return;
  const gr = grid.getBoundingClientRect();
  if (!gr.width || !gr.height) return;
  const pos = (x: number, y: number, m: number, t: number) => { const el = grid.querySelector(`[data-mvcell="${m},${t}"] .board`); if (!el) return null; const r = el.getBoundingClientRect(); const vx = view.flipped ? DX() - 1 - x : x; const vy = view.flipped ? y : DY() - 1 - y; return [r.left - gr.left + ((vx + 0.5) / DX()) * r.width, r.top - gr.top + ((vy + 0.5) / DY()) * r.height] as const; };
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "mvarrows"); svg.setAttribute("viewBox", `0 0 ${gr.width} ${gr.height}`);
  const defs = document.createElementNS(NS, "defs");
  for (const [kind, colour] of Object.entries({ spatial: "#d9a400", jump: "#7c5cd6", check: "#c62828" })) { const mk = document.createElementNS(NS, "marker"); mk.setAttribute("id", `mvah-${kind}`); mk.setAttribute("viewBox", "0 0 10 10"); mk.setAttribute("refX", "8"); mk.setAttribute("refY", "5"); mk.setAttribute("markerWidth", "7"); mk.setAttribute("markerHeight", "7"); mk.setAttribute("orient", "auto-start-reverse"); const tri = document.createElementNS(NS, "path"); tri.setAttribute("d", "M0,0 L10,5 L0,10 z"); tri.setAttribute("fill", colour); mk.appendChild(tri); defs.appendChild(mk); }
  svg.appendChild(defs);
  for (const a of acts) {
    const p1 = pos(a.f[0], a.f[1], a.f[2], a.f[3]); const p2 = pos(a.t[0], a.t[1], a.t[2], a.t[3]);
    if (!p1 || !p2) continue;
    // shorten the shaft so the arrow sits between the two squares, not through the whole board
    const q1 = [p1[0] + (p2[0] - p1[0]) * 0.22, p1[1] + (p2[1] - p1[1]) * 0.22] as const;
    const q2 = [p2[0] + (p1[0] - p2[0]) * 0.22, p2[1] + (p1[1] - p2[1]) * 0.22] as const;
    const curved = a.kind === "jump" || a.f[2] !== a.t[2];
    const el = document.createElementNS(NS, curved ? "path" : "line");
    if (curved) el.setAttribute("d", `M${q1[0]},${q1[1]} Q${(q1[0] + q2[0]) / 2},${(q1[1] + q2[1]) / 2 - 30} ${q2[0]},${q2[1]}`);
    else { el.setAttribute("x1", `${q1[0]}`); el.setAttribute("y1", `${q1[1]}`); el.setAttribute("x2", `${q2[0]}`); el.setAttribute("y2", `${q2[1]}`); }
    el.setAttribute("class", `mvarr ${a.kind}${a.sel ? " sel" : ""}`); el.setAttribute("marker-end", `url(#mvah-${a.kind})`);
    el.setAttribute("pathLength", "1");
    svg.appendChild(el);
  }
  grid.appendChild(svg);
}

/** Programmatic camera move: in the carousel this is a smooth scrollTo —
 *  the "Apple" glide — landing exactly where scroll-snap would settle. */
function panTo(pan: HTMLElement, left: number, top: number): void {
  if (carouselOn() && ANIM_OK()) pan.scrollTo({ left, top, behavior: "smooth" });
  else { pan.scrollLeft = left; pan.scrollTop = top; }
}

/** Consume the one-shot camera command after a render: restore the persisted
 *  scroll, keep the current board visible, zoom/scroll for fit/zoom/present,
 *  and on "reveal" zoom out (never in) just enough that every target board of
 *  the selection is inside the pan viewport. */
function applyCamera(): void {
  const pan = document.querySelector(".mvpan") as HTMLElement | null;
  if (!pan) return;
  if (pan.clientWidth) paneW = pan.clientWidth;
  // Height budget for the fit = the centre column minus its other rows
  // (selection line, targets). Measuring the pane itself would feed back:
  // on narrow screens the fitted pane hugs the grid, so its height is the
  // grid's height, and the next fit would shrink to match, forever.
  const center = pan.parentElement?.parentElement as HTMLElement | null;
  if (window.innerWidth <= 1023) {
    // narrow layout: the pane hugs the grid, so its height (and the centre
    // column's) depends on the cell. Measure the budget from the viewport and
    // the chrome instead — otherwise every tap shrinks the board a little.
    let used = 0;
    if (center) for (const ch of Array.from(center.children)) if (ch !== pan.parentElement) used += (ch as HTMLElement).offsetHeight + 8;
    const chrome = (document.querySelector(".top") as HTMLElement | null)?.offsetHeight ?? 0;
    const turn = (document.querySelector(".turnbar") as HTMLElement | null)?.offsetHeight ?? 0;
    const act = (document.querySelector(".actionbar") as HTMLElement | null)?.offsetHeight ?? 0;
    const avail = window.innerHeight - chrome - turn - act - used - 16;
    if (avail > 120) paneH = avail;
  } else if (center) {
    let used = 0;
    for (const ch of Array.from(center.children)) if (ch !== pan.parentElement) used += (ch as HTMLElement).offsetHeight + 8;
    const avail = center.clientHeight - used;
    if (avail > 120) paneH = avail;
  } else if (pan.clientHeight) paneH = pan.clientHeight;
  if (!view.camBoard && view.camZoom > maxZoom()) view.camZoom = maxZoom();
  const zoomEl = pan.querySelector(".mvzoom") as HTMLElement | null;
  const cell = pan.querySelector(`[data-mvcell="${view.m},${view.t}"]`) as HTMLElement | null;
  const cmd = view.camCmd;
  view.camCmd = null;
  if (cmd === "fit") {
    view.camZoom = 1; view.camBoard = null;
    pan.scrollLeft = 0; pan.scrollTop = 0;
  } else if (cmd === "reveal") {
    const els = [...targetBoardSet()].map((k) => pan.querySelector(`[data-mvcell="${k}"]`) as HTMLElement | null).filter(Boolean) as HTMLElement[];
    if (els.length) {
      const l = Math.min(...els.map((e) => e.offsetLeft)); const r = Math.max(...els.map((e) => e.offsetLeft + e.offsetWidth)); const tp = Math.min(...els.map((e) => e.offsetTop));
      if (l < pan.scrollLeft || r > pan.scrollLeft + pan.clientWidth) {
        if (r - l > pan.clientWidth) { view.camBoard = null; view.camZoom = Math.max(1, view.camZoom * (pan.clientWidth * 0.98) / (r - l)); }
        panTo(pan, Math.max(0, l - 8), Math.max(0, tp - 8));
      }
    }
  } else if (cell && cmd) {
    // present / zoom / scroll commands land with the focus board centred
    panTo(pan, Math.max(0, cell.offsetLeft - (pan.clientWidth - cell.offsetWidth) / 2), Math.max(0, cell.offsetTop - (pan.clientHeight - cell.offsetHeight) / 2));
  } else if (cell) {
    if (`${view.m},${view.t}` !== lastFocusKey) {
      // a move / jump / next-board changed the focus: centre the present board
      panTo(pan, Math.max(0, cell.offsetLeft - (pan.clientWidth - cell.offsetWidth) / 2), Math.max(0, cell.offsetTop - (pan.clientHeight - cell.offsetHeight) / 2));
    } else {
      pan.scrollLeft = view.camX; pan.scrollTop = view.camY;
      if (cell.offsetLeft < pan.scrollLeft || cell.offsetLeft + cell.offsetWidth > pan.scrollLeft + pan.clientWidth) pan.scrollLeft = Math.max(0, cell.offsetLeft - 8);
      if (cell.offsetTop < pan.scrollTop || cell.offsetTop + cell.offsetHeight > pan.scrollTop + pan.clientHeight) pan.scrollTop = Math.max(0, cell.offsetTop - 8);
    }
  }
  sizeZoomEl(zoomEl); // wrapper is always exactly the grid's size: no dead space
  lastFocusKey = `${view.m},${view.t}`;
  view.camX = pan.scrollLeft; view.camY = pan.scrollTop;
  // Present chip: shown only while the Present board is off-screen.
  const chip = document.getElementById("presentchip");
  if (chip) {
    const pb = game.pendingBoards(game.currentPlayer)[0] ?? { m: view.m, t: view.t };
    const cellEl = pan.querySelector(`[data-mvcell="${pb.m},${pb.t}"]`) as HTMLElement | null;
    let off = false;
    if (cellEl) { const pr = pan.getBoundingClientRect(); const cr = cellEl.getBoundingClientRect(); off = cr.left < pr.left - 4 || cr.right > pr.right + 4 || cr.top < pr.top - 4 || cr.bottom > pr.bottom + 4; }
    chip.style.display = off ? "" : "none";
  }
}

function render(): void {
  const g = game;
  if (view.autoFlip) view.flipped = g.currentPlayer === 1; // hot-seat: side to move at the bottom
  const tt = g.isTimeTravel;
  const node = tt ? nodeAt(view.m, view.t) : g.mv.getNode(0, 0);
  const pieces: ArrayLike<number> = node ? node.pieces : new Int32Array(64);
  const pending = g.pendingBoards(g.currentPlayer);
  const inCheck = g.isInCheck();
  const over = g.gameOver();
  overState = over;
  const checkBoardsList = inCheck ? g.checkBoards(g.currentPlayer) : [];
  let selIdx: number | null = null;
  if (view.selected && (!tt || !view.selOrigin || view.selOrigin === `${view.m},${view.t}`)) {
    const [x, y] = view.selected.split(",").map(Number);
    selIdx = sqi(x, y);
  }
  const tgt = new Set<number>();
  const cap = new Set<number>();
  for (const k of view.targets) {
    const c = k.split(",").map(Number);
    if (tt && (c[2] !== view.m || c[3] !== view.t)) continue;
    const i = sqi(c[0], c[1]);
    tgt.add(i);
    if (((pieces[i] ?? 0) | 0) !== 0) cap.add(i);
  }
  let checkIdx: number | null = null;
  if (inCheck || view.checkPeek === `${view.m},${view.t}`) {
    for (let i = 0; i < DX() * DY(); i++) {
      const p = (pieces[i] ?? 0) | 0;
      if (p > 0 && (p % 64 === 1 || p % 64 === 16 || p % 64 === 32) && Math.trunc(p / 64) === g.currentPlayer) {
        checkIdx = i;
        break;
      }
    }
  }

  const turnName = g.currentPlayer === 0 ? "White" : "Black";
  const isPresent = !tt || view.t === maxT(view.m);
  const kind = focusKind();
  const historical = kind === "historical";
  const canSubmit = !over && g.canSubmitTurn();
  const effA = effAction();
  const last = new Set(effLastByBoard()[`${view.m},${view.t}`] ?? []);
  const checkAtkAll = inCheck ? checkBoardsList.flatMap((b) => attackersTo(b.m, b.t).map((a) => ({ ...a, km: b.m, kt: b.t }))) : [];
  const checkAtk = view.checkPeek ? checkAtkAll.filter((a) => `${a.km},${a.kt}` === view.checkPeek) : checkAtkAll;
  const atkTxt = checkAtk.length ? ` Attacked by ${checkAtk.map((a) => `${sqName(a.x, a.y)} @ ${boardName(a.m, a.t)}`).join(", ")}.` : "";
  const meta: string[] = [];
  if (tt && pending.length) meta.push(`${pending.length} board${pending.length === 1 ? "" : "s"} to play — ${pending.map((b) => esc(boardName(b.m, b.t))).join(", ")}`);
  if (tt && historical) meta.push("Past board · read-only");
  if (g.pendingMoves.length) meta.push(`${g.pendingMoves.length} played this turn`);
  if (canSubmit) meta.push("Ready to submit");
  if (inCheck) meta.push("Check");
  if (over) meta.push(over.reason === "checkmate" ? `Checkmate · ${over.winner === 0 ? "White" : "Black"} wins` : "Draw · stalemate");
  const status = `<span class="turnlead"><i class="pdot ${g.currentPlayer ? "b" : "w"}"></i><strong>${turnName} to move</strong></span>${meta.length ? `<span class="turnmeta">${meta.join(" · ")}</span>` : ""}`;
  const fctx = presentCtx(pending);
  const turnActions = `<span class="turnactions">${tt ? `<button data-act="nextboard"${pending.length ? "" : " disabled"}>Next board (${pending.length})</button>` : ""}<button data-act="undo"${g.canUndo ? "" : " disabled"}>Undo</button>${canSubmit ? `<button class="primary" data-act="submit">End turn</button>` : ""}</span>`;
  // Focus board uses square highlights only; arrows live in the multiverse grid.
  const focusJump = new Set<number>();
  if (effA?.kind === "jump") {
    const hl = effA.hl?.[`${view.m},${view.t}`];
    if (hl) for (const i of hl) focusJump.add(i);
    else {
      if (effA.fm === view.m && effA.tt === view.t) focusJump.add(sqi(effA.fx, effA.fy));
      if (effA.tm === view.m && effA.tt === view.t) focusJump.add(sqi(effA.tx, effA.ty));
    }
  }

  const options = VARIANT_IDS.map(
    (id) => `<option value="${id}"${id === g.variantId ? " selected" : ""}>${esc(VARIANTS[id].name)}</option>`,
  ).join("");

  const crossSel = tt && !!view.selOrigin && view.selOrigin !== `${view.m},${view.t}`;
  const mvMode = tt; // the multiverse grid is the only representation; the flat variant keeps its single board
  const hereCount = view.targets.filter((k) => {
    const c = k.split(",").map(Number);
    return !tt || (c[2] === view.m && c[3] === view.t);
  }).length;
  const jumpCount = view.targets.length - hereCount;
  const selHintHtml = view.selected
    ? `<div class="selhint"><span>${esc(selectedLabel())}${tt ? ` · ${hereCount} move${hereCount === 1 ? "" : "s"} here${jumpCount ? ` · ${jumpCount} time-travel move${jumpCount === 1 ? "" : "s"}` : ""}` : ` · ${view.targets.length} target${view.targets.length === 1 ? "" : "s"}`}</span>${reachableBoards() ? `<button data-act="reach" class="chipbtn${view.reachOnly ? " on" : ""}" title="Dim every board this piece cannot reach">Reachable only</button>` : ""}</div>`
    : "";
  const [selM, selT] = (view.selOrigin ?? `${view.m},${view.t}`).split(",").map(Number);
  const ttIcon = (c: number[]): string => (c[3] < selT ? "⟲" : c[3] > selT ? "⟳" : "⇄"); // back / forward in time, or sideways across timelines
  const targetHtml = view.targets
    .map((k, i) => ({ i, c: k.split(",").map(Number) }))
    .filter(({ c }) => tt && (c[2] !== selM || c[3] !== selT)) // off-board targets only: same-board targets are dots, never chips
    .map(({ i, c }) => `<span class="ttchip"><button class="ttgo" data-act="play:${i}" title="Time-travel move — tap to play it">${ttIcon(c)} ${sqName(c[0], c[1])} · ${boardTag(c[2], c[3])}</button><button class="ttpeek" data-peek="${c[2]},${c[3]}" title="Peek at ${boardName(c[2], c[3])} without playing" aria-label="Peek at ${boardName(c[2], c[3])}">›</button></span>`)
    .join("");

  const moveCells: Array<string | null> = g.turns.map((turn) => esc(turnText(turn)));
  let pendingIdx = -1;
  if (g.pendingMoves.length) {
    while (moveCells.length % 2 !== g.currentPlayer) moveCells.push(null);
    pendingIdx = moveCells.length;
    moveCells.push(esc(turnText(g.pendingMoves)));
  }
  let movesHtml = moveCells.length ? '<div class="turnhead"><span></span><span>White</span><span>Black</span></div>' : "";
  for (let i = 0; i < moveCells.length; i += 2) {
    const turnNo = i / 2 + 1;
    const ply = (idx: number): string => { const txt = moveCells[idx]; return txt ? `<span class="ply${view.selAction === idx ? " sel" : ""}" data-turn="${turnNo}" data-ply="${idx}" style="cursor:pointer${view.selAction === idx ? ";font-weight:700;text-decoration:underline" : ""}">${txt}</span>` : ""; };
    movesHtml += `<div class="turnrow"><span class="num">${turnNo}.</span><span class="turncell${i === pendingIdx ? " pend" : ""}">${ply(i)}</span><span class="turncell${i + 1 === pendingIdx ? " pend" : ""}">${ply(i + 1)}</span></div>`;
  }
  const selA = view.selAction != null ? view.actions[view.selAction] ?? null : null;
  const selCaptionHtml = selA && view.selAction != null ? `<div class="selhint">Move ${view.selAction + 1}: ${moveCells[view.selAction] ?? esc(`${sqName(selA.fx, selA.fy)}→${sqName(selA.tx, selA.ty)}`)} from ${esc(boardName(selA.fm, selA.ft))} to ${esc(boardName(selA.tm, selA.tt))}</div>` : "";

  // One notice slot, fixed priority: game over > check > notice > past-board hint
  const bannerHtml = over
    ? `<div class="banner over" role="alert"><strong>${over.reason === "checkmate" ? `Checkmate — ${over.winner === 0 ? "White" : "Black"} wins.` : "Stalemate — it's a draw."}</strong> ${over.reason === "checkmate" ? `${turnName} is in check and has no move that resolves it.` : `${turnName} is not in check but has no legal move.`} The board is locked. <button data-act="new">New game</button> <button data-act="undo"${g.canUndo ? "" : " disabled"}>Undo last move</button></div>`
    : inCheck
      ? `<div class="banner check" role="alert"><strong>Check.</strong> Your king is in check ${tt && checkBoardsList.length ? `on ${checkBoardsList.map((b) => esc(boardName(b.m, b.t))).join(", ")}` : "on the board"} — you must resolve it before you can submit your turn: capture the checking piece, block the attack, or move your king to safety.${atkTxt}${tt ? ' <button data-act="nextboard">Next board needing a move</button>' : ""}</div>`
      : view.notice
        ? `<div class="banner warn" role="alert">${esc(view.notice)}</div>`
        : tt && historical
          ? `<div class="banner" role="alert"><strong>Past board.</strong> ${esc(boardName(view.m, view.t))} is in the past and read-only — moves only count on a present board that still needs one. <button data-act="nextboard">Next board needing a move</button> <button data-act="present">Jump to present</button></div>`
          : "";
  const queue = queueHtml(pending);
  // flat board arrows: last spatial move, or in-board previews while a piece is selected
  const focusArrows: Array<{ from: number; to: number; kind: "spatial"; preview?: boolean }> = [];
  if (!tt && view.selected && selIdx != null) for (const k of view.targets) { const c = k.split(",").map(Number); focusArrows.push({ from: selIdx, to: sqi(c[0], c[1]), kind: "spatial", preview: true }); }
  else if (!tt && effA?.kind === "spatial") focusArrows.push({ from: sqi(effA.fx, effA.fy), to: sqi(effA.tx, effA.ty), kind: "spatial" });
  const focusAnim = ANIM_OK() && !tt && effA?.kind === "spatial" && view.selAction == null ? { from: sqi(effA.fx, effA.fy), to: sqi(effA.tx, effA.ty) } : null;

  document.body.classList.toggle("eink", view.eink);

  const app = document.getElementById("app")!;
  app.innerHTML = `
  <header class="top">
    <h1>♞ nD Chess <span class="muted-h">multiverse time travel</span></h1>
    <span class="topsp"></span>
    <select id="variant" aria-label="variant">${options}</select>
    <button data-act="new">New</button>
    <span class="tools">
    ${tt ? `<button data-act="fit" title="Fit all boards (0)">Fit</button><button data-act="zoomout" title="Zoom out">−</button><button data-act="zoomin" title="Zoom in">+</button><button data-act="present" title="Go to the present">Present</button>` : ""}
    <button data-act="flip" class="ghost ${view.flipped ? "on" : ""}" title="Flip board (f) — a manual flip turns auto-flip off">Flip${view.autoFlip ? " · auto" : ""}</button>
    <button data-act="eink" class="ghost ${view.eink ? "on" : ""}">${view.eink ? "E-ink ✓" : "E-ink"}</button>
    </span>
    <details class="topmenu"><summary class="menubtn" title="Menu" aria-label="Menu">⋯</summary><div class="menupop"><button data-act="new">New game</button><button data-act="flip" class="${view.flipped ? "on" : ""}">Flip${view.autoFlip ? " · auto" : ""}</button><button data-act="eink" class="${view.eink ? "on" : ""}">${view.eink ? "E-ink ✓" : "E-ink"}</button>${legendHelpHtml()}</div></details>
    ${legendHelpHtml()}
  </header>
  <div class="status turnbar ${g.currentPlayer ? "b" : "w"}" role="status">${status}${turnActions}${queue}</div>
  ${bannerHtml}
  <main${mvMode ? ' class="mvmain"' : ""}>
    <section class="center">
      ${mvMode ? `<div class="panwrap${view.camBoard ? " zoomed" : ""}${carouselOn() ? " carousel" : ""}${carouselOn() && gridDims().rows > 1 ? " multi" : ""}"><div class="mvpan" id="mvpan"><div class="mvzoom" style="--cell:${cellPx()}px;width:${gridWPx()}px">${multiverseHtml(new Set(pending.map((b) => `${b.m},${b.t}`)), new Set(checkBoardsList.map((b) => `${b.m},${b.t}`)))}</div></div><div class="camchips"><button data-act="fit" title="Fit all boards (0)">Fit</button><button data-act="zoomout" title="Zoom out">−</button><button data-act="zoomin" title="Zoom in">+</button></div><button class="presentchip" id="presentchip" data-act="present" style="display:none" title="Go to the present board">Present ⤓</button></div>` : `<div class="boardwrap ${frameCls(view.m, view.t, fctx, inCheck && checkIdx !== null)}">${boardSvg({ pieces, selected: selIdx, targets: tgt, captures: cap, check: checkIdx, last, jumpSq: focusJump, arrows: focusArrows, anim: focusAnim, dx: DX(), dy: DY(), labels: true, sqAttr: true, cls: "focus", flip: view.flipped })}</div>`}
      ${selHintHtml}
      <div class="targets">${view.selected ? (targetHtml ? `<div class="ttrow"><span class="ttlbl">Time travel</span>${targetHtml}</div>` : view.targets.length ? '<span class="muted">Tap a highlighted square on its own board to move.</span>' : '<span class="muted">No legal moves for this piece.</span>') : ""}</div>
    </section>
    <aside class="side">
      <div class="box panel movespanel"><div class="panelhead"><span>Moves</span>${tt ? `<button data-act="map" class="mapchip${view.mapOpen ? " on" : ""}">Map</button>` : ""}</div><div class="moves">${movesHtml || '<span class="muted">No moves yet.</span>'}</div>${selCaptionHtml}${tt && view.mapOpen ? `<div class="mobmap open">${minimapHtml()}</div>` : ""}</div>
      ${tt ? `<div class="box mapbox only-desktop"><h2>Board map</h2>${minimapHtml()}</div>` : ""}
    </aside>
  </main>
  <nav class="actionbar" aria-label="Turn actions">${canSubmit ? `<button class="primary" data-act="submit">End turn</button>` : tt ? `<button data-act="nextboard"${pending.length ? "" : " disabled"}>Next board (${pending.length})</button>` : ""}<button data-act="undo"${g.canUndo ? "" : " disabled"}>Undo</button>${tt ? `<button data-act="zoom">${view.camBoard ? "Fit all" : "Zoom board"}</button>` : ""}</nav>`;
  if (mvMode) { drawMvArrows(checkAtk); applyCamera(); }
}

// ---------------------------------------------------------------- events

interface DragState { x: number; y: number; piece: number; pointerId: number; startX: number; startY: number; active: boolean; wasSelected: boolean }
let drag: DragState | null = null;
let dragGhost: HTMLElement | null = null;
let suppressNextClick = false;
let suppressClickUntil = 0;

function squareFromPoint(clientX: number, clientY: number): { x: number; y: number } | null {
  const svg = document.querySelector(".board.focus");
  if (!svg) return null;
  const r = svg.getBoundingClientRect();
  if (clientX < r.left || clientX >= r.right || clientY < r.top || clientY >= r.bottom) return null;
  const vx = Math.floor(((clientX - r.left) / r.width) * DX());
  const vy = Math.floor(((clientY - r.top) / r.height) * DY());
  return view.flipped ? { x: DX() - 1 - vx, y: vy } : { x: vx, y: DY() - 1 - vy };
}

function cleanupDrag(): void {
  dragGhost?.remove();
  dragGhost = null;
  document.querySelector(".board.focus")?.classList.remove("dragging");
  document.querySelectorAll(".sq.dragover").forEach((el) => el.classList.remove("dragover"));
}

function cancelDrag(clear: boolean, suppress = true): void {
  if (!drag) return;
  cleanupDrag();
  drag = null;
  if (suppress) {
    suppressNextClick = true;
    suppressClickUntil = Date.now() + 600;
  }
  if (clear) clearSel();
}

function handleAct(act: string): void {
  if (act === "new") fresh(game.variantId);
  else if (act === "undo") doUndo();
  else if (act === "submit") doSubmit();
  else if (act === "eink") view.eink = !view.eink;
  else if (act === "flip") { view.autoFlip = false; view.flipped = !view.flipped; }
  else if (act === "reach") view.reachOnly = !view.reachOnly;
  else if (act === "map") view.mapOpen = !view.mapOpen;
  else if (act === "fit") { view.fitAll = true; view.camZoom = 1; view.camBoard = null; view.camCmd = "fit"; }
  else if (act === "zoom") { if (view.camBoard === `${view.m},${view.t}`) { view.camZoom = 1; view.camBoard = null; view.camCmd = "fit"; } else { view.camBoard = `${view.m},${view.t}`; view.camCmd = "zoom"; } }
  else if (act === "zoomin") { if (narrow() && view.fitAll && !view.camBoard) { view.fitAll = false; view.camZoom = 1; view.camCmd = "scroll"; } else { if (view.camBoard) { view.camZoom = zoomCellPx(paneWPx(), paneHPx()) / baseCell(); view.camBoard = null; } view.camZoom = Math.min(maxZoom(), view.camZoom * 1.25); view.camCmd = "scroll"; } }
  else if (act === "zoomout") { if (narrow() && !view.fitAll && !view.camBoard && view.camZoom <= 1) { view.fitAll = true; view.camZoom = 1; view.camCmd = "fit"; } else { if (view.camBoard) { view.camZoom = zoomCellPx(paneWPx(), paneHPx()) / baseCell(); view.camBoard = null; } view.camZoom = Math.max(1, view.camZoom / 1.25); if (view.camZoom === 1) view.camBoard = null; view.camCmd = "scroll"; } }
  else if (act === "t-1") stepT(-1);
  else if (act === "t+1") stepT(1);
  else if (act === "m-1") stepM(-1);
  else if (act === "m+1") stepM(1);
  else if (act === "nextboard") goNextPending();
  else if (act === "present") { const pb = game.pendingBoards(game.currentPlayer); if (pb.length) { view.m = pb[0].m; view.t = pb[0].t; } else view.t = maxT(view.m); view.camBoard = `${view.m},${view.t}`; view.camCmd = "present"; view.notice = null; clearSel(); }
  else if (act.startsWith("play:")) playTarget(Number(act.slice(5)));
}

function boot(): void {
  load();
  const app = document.getElementById("app")!;
  app.addEventListener("scroll", (e) => { const t = e.target as HTMLElement; if (t.id === "mvpan") { view.camX = t.scrollLeft; view.camY = t.scrollTop; } }, true);
  app.addEventListener("wheel", (e) => { if (!e.ctrlKey) return; if (!(e.target as HTMLElement).closest?.(".mvpan")) return; e.preventDefault(); view.camZoom = Math.min(maxZoom(), Math.max(1, view.camZoom * (e.deltaY < 0 ? 1.12 : 0.89))); if (view.camZoom === 1) view.camBoard = null; view.camCmd = "scroll"; save(); render(); }, { passive: false });
  const pinch = new Map<number, { x: number; y: number }>();
  let pinchD = 0;
  app.addEventListener("pointerdown", (e) => { if ((e.target as HTMLElement).closest?.(".mvpan")) pinch.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
  window.addEventListener("pointermove", (e) => { if (!pinch.has(e.pointerId)) return; pinch.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pinch.size === 2) { const [a, b] = [...pinch.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); if (pinchD && d) { if (view.camBoard) { view.camZoom = zoomCellPx(paneWPx(), paneHPx()) / baseCell(); view.camBoard = null; } view.camZoom = Math.min(maxZoom(), Math.max(1, view.camZoom * (d / pinchD))); sizeZoomEl(document.querySelector(".mvzoom") as HTMLElement | null); } pinchD = d; } });
  window.addEventListener("resize", () => { paneW = 0; paneH = 0; render(); });
  window.addEventListener("pointerup", (e) => { if (pinch.delete(e.pointerId)) { pinchD = 0; view.camCmd = "scroll"; save(); } });
  window.addEventListener("pointercancel", (e) => { pinch.delete(e.pointerId); pinchD = 0; });
  app.addEventListener("click", (e) => {
    if (suppressNextClick && Date.now() < suppressClickUntil) {
      suppressNextClick = false;
      return; // the click that ends a drag / drag-arming tap is already handled
    }
    suppressNextClick = false;
    const el = (e.target as HTMLElement | null)?.closest?.("[data-act],[data-check],[data-mvfocus],[data-peek],[data-bsq],[data-sq],[data-board],[data-ply]") as HTMLElement | null;
    if (!el) return;
    if (el.dataset.check) {
      const [m, t] = el.dataset.check.split(",").map(Number);
      view.checkPeek = view.checkPeek === `${m},${t}` ? null : `${m},${t}`;
      view.m = m;
      view.t = t;
    }
    else if (el.dataset.act) handleAct(el.dataset.act);
    else if (el.dataset.mvfocus) {
      const [m, t] = el.dataset.mvfocus.split(",").map(Number);
      if (view.camBoard === `${m},${t}`) { view.camZoom = 1; view.camBoard = null; view.camCmd = "fit"; view.m = m; view.t = t; }
      else if (carouselOn()) focusBoard(m, t); // carousel: tapping a peeking board's tag centres it — no zoom
      else { focusBoard(m, t); view.camBoard = `${m},${t}`; view.camCmd = "zoom"; }
    } else if (el.dataset.peek) {
      const [m, t] = el.dataset.peek.split(",").map(Number);
      view.peek = `${m},${t}`; // flash that board's cell; the target dot is already on it
      focusBoard(m, t); // centre it (carousel) / focus it (desktop) — selection kept, nothing played
    } else if (el.dataset.ply) {
      selectAction(Number(el.dataset.ply));
    } else if (el.dataset.bsq) {
      const [x, y, m, t] = el.dataset.bsq.split(",").map(Number);
      // carousel: a tap on a peeking board centres it first — unless the
      // tapped square is a live target of the current selection (play it)
      if (carouselOn() && (m !== view.m || t !== view.t) && !(view.selected && view.targets.includes(`${x},${y},${m},${t}`))) focusBoard(m, t);
      else clickBoardSquare(x, y, m, t);
    } else if (el.dataset.sq) {
      const [x, y] = el.dataset.sq.split(",").map(Number);
      clickSquare(x, y);
    } else if (el.dataset.board) {
      const [m, t] = el.dataset.board.split(",").map(Number);
      focusBoard(m, t);
    }
    save();
    render();
  });
  app.addEventListener("pointerdown", (e) => {
    if (drag || overState || focusKind() !== "playable") return;
    const gEl = (e.target as HTMLElement | null)?.closest?.(".board.focus [data-sq]") as HTMLElement | null;
    if (!gEl?.dataset.sq) return;
    if (view.selected && view.selOrigin && view.selOrigin !== `${view.m},${view.t}`) return; // cross-board: clicks are handled as jump/notice, never a new drag
    const [x, y] = gEl.dataset.sq.split(",").map(Number);
    const piece = game.getPiece(coord(x, y)) as number;
    if (!piece || pieceColor(piece) !== game.currentPlayer) return;
    const tg = game.targets(coord(x, y));
    if (!tg?.length) return;
    const wasSelected = view.selected === `${x},${y}`;
    view.selected = `${x},${y}`;
    view.selOrigin = `${view.m},${view.t}`;
    view.targets = tg.map((c) => c.join(","));
    view.notice = null;
    drag = { x, y, piece, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, active: false, wasSelected };
    render();
  });
  window.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.active && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 6) return;
    if (!drag.active) {
      drag.active = true;
      const svg = document.querySelector(".board.focus");
      svg?.classList.add("dragging");
      try { (svg as Element & { setPointerCapture?: (id: number) => void })?.setPointerCapture?.(e.pointerId); } catch { /* capture is best-effort */ }
      dragGhost = document.createElement("div");
      dragGhost.className = `drag-ghost ${pieceColor(drag.piece) === 0 ? "w" : "b"}`;
      dragGhost.textContent = glyph(drag.piece);
      document.body.appendChild(dragGhost);
    }
    if (dragGhost) {
      dragGhost.style.left = `${e.clientX}px`;
      dragGhost.style.top = `${e.clientY}px`;
    }
    const sq = squareFromPoint(e.clientX, e.clientY);
    const sqKey = sq ? `${sq.x},${sq.y}` : null;
    const isTarget = !!sq && view.targets.includes(coord(sq.x, sq.y).join(","));
    document.querySelectorAll<HTMLElement>(".board.focus [data-sq]").forEach((el) => {
      el.classList.toggle("dragover", isTarget && el.dataset.sq === sqKey);
    });
  });
  window.addEventListener("pointerup", (e) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = drag;
    const drop = d.active ? squareFromPoint(e.clientX, e.clientY) : null;
    cleanupDrag();
    drag = null;
    suppressNextClick = true;
    suppressClickUntil = Date.now() + 600;
    if (d.active) {
      if (drop) {
        let idx = view.targets.indexOf(coord(drop.x, drop.y).join(","));
        if (idx < 0) { // dropped on a phantom square: play the unique off-board target landing there
          const hits = view.targets.map((k, j) => ({ j, c: k.split(",").map(Number) })).filter(({ c }) => c.length > 3 && c[0] === drop.x && c[1] === drop.y && (c[2] !== view.m || c[3] !== view.t));
          if (hits.length === 1) idx = hits[0].j;
          else if (hits.length > 1) view.notice = "Several boards share that square — tap a phantom tag to choose the destination.";
        }
        if (idx >= 0) playTarget(idx);
        else if (view.notice) { /* ambiguous phantom drop: selection kept */ }
        else if (drop.x !== d.x || drop.y !== d.y) {
          clearSel();
          view.notice = "Drag cancelled — drop on a highlighted square to move.";
        } // dropped back on its own square: drag cancelled, selection kept
      } else {
        clearSel();
      }
    } else if (d.wasSelected) {
      clearSel(); // plain tap on the already-selected piece toggles it off, as click-click did
    }
    save();
    render();
  });
  window.addEventListener("pointercancel", () => {
    if (drag?.active) {
      cancelDrag(true);
      save();
      render();
    } else drag = null;
  });
  app.addEventListener("change", (e) => {
    const el = e.target as HTMLElement;
    if (el.id === "variant") {
      const sel = el as HTMLSelectElement;
      fresh(sel.value);
      save();
      render();
    }
  });
  window.addEventListener("keydown", (ev) => {
    const tag = (ev.target as HTMLElement | null)?.tagName;
    if (tag === "SELECT" || tag === "INPUT") return;
    const k = ev.key;
    if (k === "Escape") {
      if (drag) cancelDrag(drag.active, false);
      else if (view.selAction != null) {
        view.selAction = null;
        view.notice = null;
      }
      else if (view.selected) {
        clearSel();
        view.notice = null;
      } else return;
      ev.preventDefault();
      save();
      render();
      return;
    }
    if (k === "ArrowLeft") stepT(-1);
    else if (k === "ArrowRight") stepT(1);
    else if (k === "ArrowUp") stepM(-1);
    else if (k === "ArrowDown") stepM(1);
    else if (k === "[") stepAction(-1);
    else if (k === "]") stepAction(1);
    else if (k === "0") handleAct("fit");
    else if (k === "p" || k === "P") handleAct("present");
    else if (k === "+" || k === "=") handleAct("zoomin");
    else if (k === "-") handleAct("zoomout");
    else if (k === "n") goNextPending();
    else if (k === "u") doUndo();
    else if (k === "Enter") doSubmit();
    else if (k === "e") view.eink = !view.eink;
    else if (k === "f") { view.autoFlip = false; view.flipped = !view.flipped; }
    else if (k === "v") handleAct("zoom");
    else return;
    ev.preventDefault();
    save();
    render();
  });
  render();
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker
      .register("./sw.js")
      .then((reg) => reg.update().catch(() => {}))
      .catch(() => {});
  }
}

boot();
