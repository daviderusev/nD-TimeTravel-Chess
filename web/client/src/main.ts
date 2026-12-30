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
import { boardSvg, glyph, sqName } from "./render";

const PIECE_NAMES: Record<number, string> = { 1: "King", 2: "Queen", 3: "Bishop", 4: "Knight", 5: "Rook", 6: "Pawn" };

interface LastAction { fx: number; fy: number; fm: number; ft: number; tx: number; ty: number; tm: number; tt: number; kind: "spatial" | "jump"; by: number; hl?: Record<string, number[]> }

interface View {
  m: number;
  t: number;
  selected: string | null; // "x,y" on the focus board
  selOrigin: string | null; // "m,t" of the board the selected piece sits on
  targets: string[]; // full coord keys ("x,y,m,t" or "x,y")
  mode: "focus" | "multiverse";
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
}
let overState: ReturnType<Game["gameOver"]> = null;

let game: Game;
let view: View = { m: 0, t: 0, selected: null, selOrigin: null, targets: [], mode: "focus", atlasPage: 0, eink: false, flipped: false, lastByBoard: {}, lastAction: null, actions: [], selAction: null, illegal: null, notice: null, reachOnly: false, checkPeek: null, autoFlip: true };

const SAVE_KEY = "ndchess:v1";

// ---------------------------------------------------------------- state helpers

function fresh(variantId: string): void {
  game = createGame({ variant: variantId, autoSubmitTurn: true });
  overState = null;
  view = { ...view, m: 0, t: 0, selected: null, selOrigin: null, targets: [], mode: view.mode, atlasPage: 0, flipped: false, lastByBoard: {}, lastAction: null, actions: [], selAction: null, illegal: null, notice: null, reachOnly: false, checkPeek: null };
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
        mode: view.mode,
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
        let acts: LastAction[] = Array.isArray(s.actions) ? s.actions : [];
        let lb: Record<string, number[]> = {};
        if (acts.length) {
          for (const a of acts) if (a.hl) Object.assign(lb, a.hl);
        } else if (dTurns.length || dPending.length) {
          const rb = rebuildActions(dTurns, dPending); // pre-actions save: replay to rebuild records
          acts = rb.actions;
          lb = rb.lastByBoard;
        }
        view = { m: s.m ?? 0, t: s.t ?? 0, selected: null, selOrigin: null, targets: [], mode: s.mode === "multiverse" ? "multiverse" : "focus", atlasPage: 0, eink: !!s.eink, flipped: autoFlip ? game.currentPlayer === 1 : !!s.flipped, autoFlip, lastByBoard: lb, lastAction: acts[acts.length - 1] ?? null, actions: acts, selAction: null, illegal: null, notice: null, reachOnly: false, checkPeek: null };
        ensureFocus();
        if (!s.mode && game.isTimeTravel) view.mode = window.innerWidth >= 1024 ? "multiverse" : "focus"; // no saved choice: grid on desktop, Focus on mobile
        return;
      }
    }
  } catch {
    /* corrupt save: fall through to a new game */
  }
  fresh("tt-standard");
  if (game.isTimeTravel) view.mode = window.innerWidth >= 1024 ? "multiverse" : "focus";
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
  for (let i = 0; i < 64; i++) { const p = (node.pieces[i] ?? 0) | 0; if (p > 0 && (p % 64 === 1 || p % 64 === 32) && Math.trunc(p / 64) === game.currentPlayer) return i; }
  return null;
}

/** Opponent pieces (on any board) whose targets include the king on (km,kt). */
function attackersTo(km: number, kt: number): Array<{ x: number; y: number; m: number; t: number }> {
  const k = kingIdxAt(km, kt);
  if (k === null) return [];
  const kx = k % 8, ky = Math.floor(k / 8);
  const out: Array<{ x: number; y: number; m: number; t: number }> = [];
  for (const [m, t] of game.mv.timelines()) {
    const n = nodeAt(m, t);
    if (!n) continue;
    for (let i = 0; i < 64; i++) {
      const p = (n.pieces[i] ?? 0) | 0;
      if (!p || pieceColor(p) === game.currentPlayer) continue;
      let tg: ReturnType<Game["targets"]>;
      try { tg = game.targets((game.isTimeTravel ? [i % 8, Math.floor(i / 8), m, t] : [i % 8, Math.floor(i / 8)]) as Coord); } catch { continue; }
      if (tg?.some((c) => c[0] === kx && c[1] === ky && (!game.isTimeTravel || (c[2] === km && c[3] === kt)))) out.push({ x: i % 8, y: Math.floor(i / 8), m, t });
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
  const fromIdx = fx + 8 * fy;
  const toIdx = to[0] + 8 * to[1];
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
  return a.kind === "spatial" ? { [`${a.tm},${a.tt}`]: [a.fx + 8 * a.fy, a.tx + 8 * a.ty] } : { [`${a.fm},${a.ft}`]: [a.fx + 8 * a.fy], [`${a.tm},${a.tt}`]: [a.tx + 8 * a.ty] };
}

function boardTag(m: number, t: number): string {
  return `T${t} L${m > 0 ? "+" : ""}${m}`;
}

/** Off-board targets of the current selection, as {index, coord} pairs. */
function offBoardTargets(): Array<{ i: number; c: number[] }> {
  if (!view.selOrigin) return [];
  const [om, ot] = view.selOrigin.split(",").map(Number);
  return view.targets
    .map((k, i) => ({ i, c: k.split(",").map(Number) }))
    .filter(({ c }) => c.length > 3 && (c[2] !== om || c[3] !== ot));
}

/** Compact destination tag: only the axes that change, e.g. "T0", "L+1", "T0 L+1". */
function compactTag(c: number[], om: number, ot: number): string {
  const parts: string[] = [];
  if (c[3] !== ot) parts.push(`T${c[3]}`);
  if (c[2] !== om) parts.push(`L${c[2] > 0 ? "+" : ""}${c[2]}`);
  return parts.join(" ") || boardTag(c[2], c[3]);
}

interface PhantomGroup { idx: number; x: number; y: number; items: Array<{ i: number; c: number[]; tag: string }> }

/** Off-board targets grouped by destination square on the focus board. */
function phantomGroups(): PhantomGroup[] {
  if (!view.selOrigin) return [];
  const [om, ot] = view.selOrigin.split(",").map(Number);
  const by = new Map<number, PhantomGroup>();
  for (const { i, c } of offBoardTargets()) {
    const idx = c[0] + 8 * c[1];
    const g = by.get(idx) ?? { idx, x: c[0], y: c[1], items: [] };
    g.items.push({ i, c, tag: compactTag(c, om, ot) });
    by.set(idx, g);
  }
  return [...by.values()];
}

function selectedPiece(): number {
  if (!view.selected || !view.selOrigin) return 0;
  const [x, y] = view.selected.split(",").map(Number);
  const [om, ot] = view.selOrigin.split(",").map(Number);
  return (game.getPiece((game.isTimeTravel ? [x, y, om, ot] : [x, y]) as Coord) as number) | 0;
}

/** Clickable tag chips over each phantom square; the ring/glyph are in the SVG. */
function phantomHtml(): string {
  const groups = phantomGroups();
  if (!groups.length) return "";
  const btns = groups.flatMap((g) => {
    const vx = view.flipped ? 7 - g.x : g.x;
    const vy = view.flipped ? g.y : 7 - g.y;
    return g.items.map(({ i, c, tag }, stack) => {
      const label = `${sqName(c[0], c[1])} · ${boardTag(c[2], c[3])}`;
      return `<button class="phantom-btn" style="--vx:${vx};--vy:${vy};--stack:${stack}" data-act="play:${i}" title="Move to ${label}" aria-label="Move to ${label}"><span class="phantom-tag">${esc(tag)}</span></button>`;
    });
  }).join("");
  return `<div class="phantoms" aria-label="Off-board targets">${btns}</div>`;
}

// ---------------------------------------------------------------- rendering

function esc(s: string): string {
  return s.replace(/[&<>]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;"));
}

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
  return `<details class="help"><summary class="helpbtn" title="Legend" aria-label="Legend help">?</summary><div class="helppop"><ul><li>Frame light / dark = White / Black to move</li><li>Thick frame = playable · thin frame = past</li><li>Red frame = check / illegal</li><li>Purple = present column + active timelines</li><li>Arrows: yellow = spatial · periwinkle = time travel · red = check</li><li>Filled = needs move · bold border = present · outline = focus</li></ul><h3>Play</h3><p>Tap a piece, then a target square (or pick a target from the list). Click any board in the grid or on the board map to focus it.</p><h3>Keys</h3><p>←/→ time · ↑/↓ timeline · n next board · u undo · Enter end turn · e e-ink · v Focus/Multiverse · f flip · [ ] step recorded move · Esc clear it.</p></div></details>`;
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

/** Time rail (T chips of the focused timeline) + timeline rail (L chips to each
 *  timeline's present) + the reachable-only toggle, directly under the board. */
function railsHtml(): string {
  if (!game.isTimeTravel) return "";
  const pendingList = game.pendingBoards();
  const pending = new Set(pendingList.map((b) => `${b.m},${b.t}`));
  const checks = new Set(game.isInCheck() ? game.checkBoards().map((b) => `${b.m},${b.t}`) : []);
  const ctx = presentCtx(pendingList);
  const mt = maxT(view.m);
  const tchips: string[] = [];
  for (let t = 0; t <= mt; t++) {
    const key = `${view.m},${t}`;
    const cls = ["rchip", t < mt ? "past" : pending.has(key) ? "need" : "optional", t === ctx.presentT ? "pcol" : "", t === view.t ? "on" : "", checks.has(key) ? "chk" : "", reachCls(view.m, t).trim()].filter(Boolean).join(" ");
    tchips.push(`<button class="${cls}" data-board="${key}" title="Focus ${boardName(view.m, t)}">T${t}${checks.has(key) ? " !" : ""}</button>`);
  }
  const lchips = [...new Set(game.mv.timelines().map(([m]) => m))]
    .sort((a, b) => b - a)
    .map((m) => {
      const n = pendingList.filter((b) => b.m === m).length;
      const cls = ["rchip", ctx.activeMs.has(m) ? "active" : "inactive", m === view.m ? "on" : "", reachCls(m, maxT(m)).trim()].filter(Boolean).join(" ");
      return `<button class="${cls}" data-board="${m},${maxT(m)}" title="Go to ${boardName(m, maxT(m))} (present of L${m})">L${m > 0 ? "+" : ""}${m}${n ? ` · ${n}` : ""}</button>`;
    })
    .join("");
  const toggle = reachableBoards() ? `<div class="rail"><span class="rail-lbl">Filter</span><button data-act="reach" class="${view.reachOnly ? "on" : ""}" title="Dim every board this piece cannot reach">Reachable only</button></div>` : "";
  return `<div class="rails"><div class="rail"><span class="rail-lbl">Time · L${view.m > 0 ? "+" : ""}${view.m}</span>${tchips.join("")}</div><div class="rail"><span class="rail-lbl">Timelines</span>${lchips}</div>${toggle}</div>`;
}

/** Minimap: the whole multiverse as one compact T×L grid (5DC OL / net view);
 *  tap a cell to focus that board. Replaces the old timeline strip. */
function minimapHtml(): string {
  if (!game.isTimeTravel) return "";
  const pending = new Set(game.pendingBoards().map((b) => `${b.m},${b.t}`));
  const checks = new Set(game.isInCheck() ? game.checkBoards().map((b) => `${b.m},${b.t}`) : []);
  const ctx = presentCtx();
  const ms = [...new Set(game.mv.timelines().map(([m]) => m))].sort((a, b) => b - a);
  const maxAll = Math.max(0, ...ms.map((m) => maxT(m)));
  const head = `<div class="mmrow"><span class="mmlbl"></span>${Array.from({ length: maxAll + 1 }, (_, t) => `<span class="mmhead${t === ctx.presentT ? " pcol" : ""}">T${t}</span>`).join("")}</div>`;
  const rows = ms.map((m) => {
    const cells = Array.from({ length: maxAll + 1 }, (_, t) => {
      if (!nodeAt(m, t)) return '<span class="mmcell empty"></span>';
      const key = `${m},${t}`;
      const cls = ["mmcell", t === ctx.presentT ? "pcol" : "", pending.has(key) ? "need" : "", checks.has(key) ? "chk" : "", m === view.m && t === view.t ? "on" : "", ctx.activeMs.has(m) ? "" : "inactive", reachCls(m, t).trim()].filter(Boolean).join(" ");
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
        sel = sx + 8 * sy;
      }
      for (const k of view.targets) {
        const c = k.split(",").map(Number);
        if (c[2] !== m || c[3] !== t) continue;
        const i = c[0] + 8 * c[1];
        tgt.add(i);
        if (((node.pieces[i] ?? 0) | 0) !== 0) cap.add(i);
      }
      let chk: number | null = null;
      if (isCheck) {
        for (let i = 0; i < 64; i++) {
          const p = (node.pieces[i] ?? 0) | 0;
          if (p > 0 && (p % 64 === 1 || p % 64 === 32) && Math.trunc(p / 64) === game.currentPlayer) { chk = i; break; }
        }
      }
      const lastSet = new Set(effLastByBoard()[`${m},${t}`] ?? []);
      const jumpSet = new Set<number>();
      const la = effAction();
      if (la?.kind === "jump") for (const i of [...lastSet]) {
        const isJump = la.hl ? (la.hl[`${m},${t}`] ?? []).includes(i) : (la.fm === m && la.ft === maxT(m) && la.fx + 8 * la.fy === i) || (la.tm === m && la.tt === t && la.tx + 8 * la.ty === i);
        if (isJump) { lastSet.delete(i); jumpSet.add(i); }
      }
      const states = [need ? "Needs move" : "", isCheck ? "Check" : "", isPres ? (need ? "Present" : "Optional · Present") : "Past"].filter(Boolean).join(" · ");
      const cls = ["mvcell", frameCls(m, t, ctx, isCheck), isPres ? "present" : "", isFocus ? "on" : "", isCheck ? "chk" : "", reachCls(m, t).trim()].filter(Boolean).join(" ");
      const bang = isCheck ? `<button class="checkbang" data-check="${m},${t}" title="Show the check on ${boardName(m, t)}" aria-label="Check on ${boardName(m, t)}">!</button>` : "";
      cells.push(
        `<div class="${cls}" data-mvcell="${m},${t}"><button class="mvtag" data-mvfocus="${m},${t}" title="Focus ${boardName(m, t)}${states ? ` · ${states}` : ""}" aria-label="Focus ${boardName(m, t)}${states ? ` · ${states}` : ""}">T${t} L${m > 0 ? "+" : ""}${m}</button>${bang}${boardSvg({ pieces: node.pieces, selected: sel, targets: tgt, captures: cap, check: chk, last: lastSet, jumpSq: jumpSet, cls: "mvboard", bsq: `${m},${t}`, flip: view.flipped })}</div>`,
      );
    }
    return `<div class="mvrow ${ctx.activeMs.has(m) ? "active" : "inactive"}" style="grid-template-columns:44px repeat(${maxAll + 1},minmax(148px,1fr))">${'<span class="mv-llbl ' + (ctx.activeMs.has(m) ? "active" : "") + '">L' + (m > 0 ? "+" : "") + m + (ctx.activeMs.has(m) ? " ●" : "") + "</span>"}${cells.join("")}</div>`;
  });
  const axis = `<div class="mvaxis" style="grid-template-columns:44px repeat(${maxAll + 1},minmax(148px,1fr))"><span class="mvcorner">L \\ T</span>${Array.from({ length: maxAll + 1 }, (_, t) => `<span class="mv-tlbl${t === ctx.presentT ? " pcol" : ""}">T${t}${t === ctx.presentT ? " ▼ present" : ""}</span>`).join("")}</div>`;
  return `<div class="mvwrap">${axis}<div class="mvgrid">${rows.join("")}</div></div>`;
}

/** Overlay arrows between boards in the multiverse grid, measured from the live DOM. */
function drawMvArrows(checkAtk: Array<{ x: number; y: number; m: number; t: number; km: number; kt: number }>): void {
  const grid = document.querySelector(".mvgrid");
  if (!grid) return;
  type Pt = readonly [number, number, number, number];
  const acts: Array<{ f: Pt; t: Pt; kind: string; sel?: boolean }> = [];
  // Selection arrows first (drawn under last-move/check arrows): one per legal
  // target of the selected piece, straight in-board, curved across boards.
  if (view.selected && view.selOrigin) {
    const [sx, sy] = view.selected.split(",").map(Number);
    const [om, ot] = view.selOrigin.split(",").map(Number);
    for (const k of view.targets) {
      const c = k.split(",").map(Number);
      if (c.length < 4) continue;
      acts.push({ f: [sx, sy, om, ot], t: [c[0], c[1], c[2], c[3]], kind: c[2] === om && c[3] === ot ? "spatial" : "jump", sel: true });
    }
  }
  const la0 = effAction(); if (la0) { const la = la0; acts.push({ f: [la.fx, la.fy, la.fm, la.ft === la.tt && la.kind === "spatial" ? la.ft : la.ft, ], t: [la.tx, la.ty, la.tm, la.tt], kind: la.kind }); acts[0].f = [la.fx, la.fy, la.fm, la.kind === "spatial" ? la.tt : la.ft]; }
  for (const a of checkAtk) { const k = kingIdxAt(a.km, a.kt); if (k !== null) acts.push({ f: [a.x, a.y, a.m, a.t], t: [k % 8, Math.floor(k / 8), a.km, a.kt], kind: "check" }); }
  if (!acts.length) return;
  const gr = grid.getBoundingClientRect();
  if (!gr.width || !gr.height) return;
  const pos = (x: number, y: number, m: number, t: number) => { const el = grid.querySelector(`[data-mvcell="${m},${t}"] .board`); if (!el) return null; const r = el.getBoundingClientRect(); const vx = view.flipped ? 7 - x : x; const vy = view.flipped ? y : 7 - y; return [r.left - gr.left + ((vx + 0.5) / 8) * r.width, r.top - gr.top + ((vy + 0.5) / 8) * r.height] as const; };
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
    svg.appendChild(el);
  }
  grid.appendChild(svg);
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
    selIdx = x + 8 * y;
  }
  const tgt = new Set<number>();
  const cap = new Set<number>();
  for (const k of view.targets) {
    const c = k.split(",").map(Number);
    if (tt && (c[2] !== view.m || c[3] !== view.t)) continue;
    const i = c[0] + 8 * c[1];
    tgt.add(i);
    if (((pieces[i] ?? 0) | 0) !== 0) cap.add(i);
  }
  let checkIdx: number | null = null;
  if (inCheck || view.checkPeek === `${view.m},${view.t}`) {
    for (let i = 0; i < 64; i++) {
      const p = (pieces[i] ?? 0) | 0;
      if (p > 0 && (p % 64 === 1 || p % 64 === 32) && Math.trunc(p / 64) === g.currentPlayer) {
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
  const turnActions = `<span class="turnactions"><button data-act="nextboard"${pending.length ? "" : " disabled"}>Next board (${pending.length})</button><button data-act="undo"${g.canUndo ? "" : " disabled"}>Undo</button>${canSubmit ? `<button class="primary" data-act="submit">End turn</button>` : ""}</span>`;
  // Focus board uses square highlights only; arrows live in the multiverse grid.
  const focusJump = new Set<number>();
  if (effA?.kind === "jump") {
    const hl = effA.hl?.[`${view.m},${view.t}`];
    if (hl) for (const i of hl) focusJump.add(i);
    else {
      if (effA.fm === view.m && effA.tt === view.t) focusJump.add(effA.fx + 8 * effA.fy);
      if (effA.tm === view.m && effA.tt === view.t) focusJump.add(effA.tx + 8 * effA.ty);
    }
  }

  const options = VARIANT_IDS.map(
    (id) => `<option value="${id}"${id === g.variantId ? " selected" : ""}>${esc(VARIANTS[id].name)}</option>`,
  ).join("");

  const crossSel = tt && !!view.selOrigin && view.selOrigin !== `${view.m},${view.t}`;
  const mvMode = tt && view.mode === "multiverse";
  const hereCount = view.targets.filter((k) => {
    const c = k.split(",").map(Number);
    return !tt || (c[2] === view.m && c[3] === view.t);
  }).length;
  const jumpCount = view.targets.length - hereCount;
  const selHintHtml = view.selected
    ? mvMode
      ? `<div class="selhint">${esc(selectedLabel())} · ${view.targets.length} target${view.targets.length === 1 ? "" : "s"} across boards</div>`
      : `<div class="selhint">${esc(selectedLabel())} · ${hereCount} here · ${jumpCount} jump target${jumpCount === 1 ? "" : "s"}</div>`
    : "";
  const targetHtml = mvMode ? view.targets
    .map((k, i) => ({ i, c: k.split(",").map(Number) }))
    .filter(({ c }) => crossSel || !tt || c[2] !== view.m || c[3] !== view.t)
    .map(({ i, c }) => `<button class="tbtn" data-act="play:${i}">${tt ? `${sqName(c[0], c[1])} @ m${c[2]}·t${c[3]}` : sqName(c[0], c[1])}</button>`)
    .join("") : ""; // Focus mode: off-board targets are phantoms on the board, no text-chip list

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

  document.body.classList.toggle("eink", view.eink);

  const app = document.getElementById("app")!;
  app.innerHTML = `
  <header class="top">
    <h1>♞ nD Chess <span class="muted-h">multiverse time travel</span></h1>
    <span class="topsp"></span>
    <select id="variant" aria-label="variant">${options}</select>
    <button data-act="new">New</button>
    <span class="tools">
    <button data-act="flip" class="${view.flipped ? "on" : ""}" title="Flip board (f) — a manual flip turns auto-flip off">Flip${view.autoFlip ? " · auto" : ""}</button>
    <button data-act="eink" class="${view.eink ? "on" : ""}">${view.eink ? "E-ink ✓" : "E-ink"}</button>
    </span>
    ${legendHelpHtml()}
  </header>
  <div class="status turnbar ${g.currentPlayer ? "b" : "w"}" role="status">${status}${turnActions}</div>
  ${tt && historical ? `<div class="banner" role="alert"><strong>Past board.</strong> ${esc(boardName(view.m, view.t))} is in the past and read-only — moves only count on a present board that still needs one. <button data-act="nextboard">Next board needing a move</button> <button data-act="present">Jump to present</button></div>` : ""}
  ${over ? `<div class="banner over" role="alert"><strong>${over.reason === "checkmate" ? `Checkmate — ${over.winner === 0 ? "White" : "Black"} wins.` : "Stalemate — it's a draw."}</strong> ${over.reason === "checkmate" ? `${turnName} is in check and has no move that resolves it.` : `${turnName} is not in check but has no legal move.`} The board is locked. <button data-act="new">New game</button> <button data-act="undo"${g.canUndo ? "" : " disabled"}>Undo last move</button></div>` : ""}
  ${!over && inCheck ? `<div class="banner check" role="alert"><strong>Check.</strong> Your king is in check ${tt && checkBoardsList.length ? `on ${checkBoardsList.map((b) => esc(boardName(b.m, b.t))).join(", ")}` : "on the board"} — you must resolve it before you can submit your turn: capture the checking piece, block the attack, or move your king to safety.${atkTxt}${tt ? ' <button data-act="nextboard">Next board needing a move</button>' : ""}</div>` : ""}
  ${view.notice ? `<div class="banner warn" role="alert">${esc(view.notice)}</div>` : ""}
  <main${mvMode ? ' class="mvmain"' : ""}>
    <section class="center">
      <div class="focushead">
        <span class="focustitle">${tt ? `Focus · T${view.t} L${view.m > 0 ? "+" : ""}${view.m}${isPresent ? " · present" : ""}` : "Board"}</span>${tt && checkBoardsList.some((b) => b.m === view.m && b.t === view.t) ? `<button class="checkbang" data-check="${view.m},${view.t}" title="Show the check on this board" aria-label="Check on this board">!</button>` : ""}
        ${tt && kind !== "playable" ? `<span class="focstate ${kind}">${historical ? "Past · read-only" : "No move here"}</span>` : ""}
        ${tt ? `<span class="viewtoggle" role="group" aria-label="view"><button data-act="view:focus" class="${mvMode ? "" : "on"}">Focus</button><button data-act="view:multiverse" class="${mvMode ? "on" : ""}">Multiverse</button></span>` : ""}
      </div>
      ${mvMode ? multiverseHtml(new Set(pending.map((b) => `${b.m},${b.t}`)), new Set(checkBoardsList.map((b) => `${b.m},${b.t}`))) : `<div class="boardwrap ${frameCls(view.m, view.t, fctx, inCheck && checkIdx !== null)}">${boardSvg({ pieces, selected: selIdx, targets: tgt, captures: cap, check: checkIdx, last, jumpSq: focusJump, labels: true, sqAttr: true, cls: "focus", flip: view.flipped, phantoms: phantomGroups().map((g) => ({ idx: g.idx, piece: selectedPiece(), tags: g.items.map((it) => it.tag) })) })}${phantomHtml()}</div>`}
      ${selHintHtml}
      ${mvMode ? "" : railsHtml()}<div class="only-mobile">${minimapHtml()}</div>
      <div class="targets">${view.selected ? (targetHtml ? `<span class="muted">Jump targets:</span>${targetHtml}` : view.targets.length ? '<span class="muted">Tap a highlighted square to move — dashed phantoms are moves to another board.</span>' : '<span class="muted">No legal moves for this piece.</span>') : ""}</div>
    </section>
    <aside class="side">
      <details class="box panel"><summary>Moves</summary><div class="moves">${movesHtml || '<span class="muted">No moves yet.</span>'}</div>${selCaptionHtml}</details>
      ${tt ? `<div class="box mapbox only-desktop"><h2>Board map</h2>${minimapHtml()}</div>` : ""}
    </aside>
  </main>
  <nav class="actionbar" aria-label="Turn actions"><button data-act="nextboard"${pending.length ? "" : " disabled"}>Next board (${pending.length})</button><button data-act="undo"${g.canUndo ? "" : " disabled"}>Undo</button><button data-act="view:${mvMode ? "focus" : "multiverse"}">${mvMode ? "Focus view" : "Multiverse view"}</button></nav>`;
  if (mvMode) drawMvArrows(checkAtk);
  if (window.innerWidth >= 1024) document.querySelectorAll("details.panel").forEach((d) => { (d as HTMLDetailsElement).open = true; });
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
  const vx = Math.floor(((clientX - r.left) / r.width) * 8);
  const vy = Math.floor(((clientY - r.top) / r.height) * 8);
  return view.flipped ? { x: 7 - vx, y: vy } : { x: vx, y: 7 - vy };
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
  else if (act === "view:focus") view.mode = "focus";
  else if (act === "view:multiverse") view.mode = "multiverse";
  else if (act === "t-1") stepT(-1);
  else if (act === "t+1") stepT(1);
  else if (act === "m-1") stepM(-1);
  else if (act === "m+1") stepM(1);
  else if (act === "nextboard") goNextPending();
  else if (act === "present") { view.t = maxT(view.m); view.notice = null; clearSel(); }
  else if (act.startsWith("play:")) playTarget(Number(act.slice(5)));
}

function boot(): void {
  load();
  const app = document.getElementById("app")!;
  app.addEventListener("click", (e) => {
    if (suppressNextClick && Date.now() < suppressClickUntil) {
      suppressNextClick = false;
      return; // the click that ends a drag / drag-arming tap is already handled
    }
    suppressNextClick = false;
    const el = (e.target as HTMLElement | null)?.closest?.("[data-act],[data-check],[data-mvfocus],[data-bsq],[data-sq],[data-board],[data-ply]") as HTMLElement | null;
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
      view.mode = "focus";
      focusBoard(m, t);
    } else if (el.dataset.ply) {
      selectAction(Number(el.dataset.ply));
    } else if (el.dataset.bsq) {
      const [x, y, m, t] = el.dataset.bsq.split(",").map(Number);
      clickBoardSquare(x, y, m, t);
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
    else if (k === "n") goNextPending();
    else if (k === "u") doUndo();
    else if (k === "Enter") doSubmit();
    else if (k === "e") view.eink = !view.eink;
    else if (k === "f") { view.autoFlip = false; view.flipped = !view.flipped; }
    else if (k === "v") view.mode = view.mode === "multiverse" ? "focus" : "multiverse";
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
