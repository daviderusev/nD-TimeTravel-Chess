/** nD Time Travel Chess — 2D client (vanilla TS, no framework). */
import {
  boardName,
  createGame,
  deserializeMoves,
  deserializeTurns,
  serializeMoves,
  serializeTurns,
  turnText,
  VARIANTS,
  VARIANT_IDS,
  type Coord,
  type Game,
} from "../../engine/src/index";
import { boardSvg, sqName } from "./render";

interface View {
  m: number;
  t: number;
  selected: string | null; // "x,y" on the focus board
  targets: string[]; // full coord keys ("x,y,m,t" or "x,y")
  atlasPage: number;
  eink: boolean;
}

let game: Game;
let view: View = { m: 0, t: 0, selected: null, targets: [], atlasPage: 0, eink: false };

const SAVE_KEY = "ndchess:v1";

// ---------------------------------------------------------------- state helpers

function fresh(variantId: string): void {
  game = createGame({ variant: variantId });
  view = { ...view, m: 0, t: 0, selected: null, targets: [], atlasPage: 0 };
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
        game = createGame({ variant: s.variant });
        game.loadHistory(deserializeTurns(s.turns ?? []), deserializeMoves(s.pending ?? []));
        view = { m: s.m ?? 0, t: s.t ?? 0, selected: null, targets: [], atlasPage: 0, eink: !!s.eink };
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
  view.targets = [];
}

// ---------------------------------------------------------------- actions

function clickSquare(x: number, y: number): void {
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
  view.targets = tg ? tg.map((c) => c.join(",")) : [];
}

function playTarget(i: number): void {
  if (!view.selected) return;
  const [fx, fy] = view.selected.split(",").map(Number);
  const to = view.targets[i].split(",").map(Number);
  const mv = game.applyMove(coord(fx, fy), to);
  clearSel();
  if (!mv) return;
  afterMove(to);
}

function afterMove(to: number[]): void {
  if (!game.isTimeTravel) return;
  const pb = game.pendingBoards(game.currentPlayer);
  if (pb.length) {
    view.m = pb[0].m;
    view.t = pb[0].t;
    return;
  }
  // follow the timeline the move landed on to its new present board
  const m = to[2];
  view.m = m;
  view.t = maxT(m);
}

function doSubmit(): void {
  if (!game.submitTurn()) return;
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
    clearSel();
    return;
  }
  ensureFocus();
}

function doUndo(): void {
  if (!game.undo()) return;
  clearSel();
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
  view.m = m;
  view.t = t;
  clearSel();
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

function atlasHtml(): string {
  const tt = game.isTimeTravel;
  const tls = game.mv.timelines();
  const maxTAll = Math.max(0, ...tls.map(([, t]) => t));
  const pages = tt ? Math.max(1, Math.ceil((maxTAll + 1) / 8)) : 1;
  if (view.atlasPage >= pages) view.atlasPage = pages - 1;
  const t0 = view.atlasPage * 8;
  let ms: number[];
  if (tt) {
    const w = presentWidth();
    ms = tls
      .map(([m]) => m)
      .filter((m) => Math.abs(m) <= w)
      .sort((a, b) => b - a);
  } else {
    ms = [0];
  }
  const pending = new Set(game.pendingBoards().map((b) => `${b.m},${b.t}`));
  const rows: string[] = [];
  for (const m of ms) {
    const mt = maxT(m);
    const cells: string[] = [];
    for (let k = 0; k < 8; k++) {
      const t = t0 + k;
      const node = tt ? game.mv.getNode(m, t) : k === 0 ? game.mv.getNode(0, 0) : null;
      if (!node) {
        cells.push('<div class="acell empty"></div>');
        continue;
      }
      const cls = ["acell"];
      if (m === view.m && t === view.t) cls.push("on");
      if (t === mt) cls.push("present");
      if (pending.has(`${m},${t}`)) cls.push("need");
      cells.push(
        `<button class="${cls.join(" ")}" data-board="${m},${t}" aria-label="${boardName(m, t)}">${boardSvg({
          pieces: node.pieces,
          cls: "mini",
        })}<span class="acell-lbl">${tt ? `m${m}·t${t}` : "8×8"}</span></button>`,
      );
    }
    rows.push(`<div class="arow"><span class="mlbl">${tt ? `m ${m}` : ""}</span>${cells.join("")}</div>`);
  }
  const nav =
    tt && pages > 1
      ? `<div class="nav"><button data-act="pg-1">◀ page</button><span class="navlbl">t ${t0}–${Math.min(t0 + 7, maxTAll)}</span><button data-act="pg+1">page ▶</button></div>`
      : tt
        ? `<span class="muted">t 0–${maxTAll} · ${tls.length} timeline${tls.length === 1 ? "" : "s"}</span>`
        : "";
  return `<div class="atlas">${nav}<div class="atlas-grid">${rows.join("")}</div></div>`;
}

function render(): void {
  const g = game;
  const tt = g.isTimeTravel;
  const node = tt ? nodeAt(view.m, view.t) : g.mv.getNode(0, 0);
  const pieces: ArrayLike<number> = node ? node.pieces : new Int32Array(64);
  const pending = g.pendingBoards(g.currentPlayer);
  const inCheck = g.isInCheck();

  let selIdx: number | null = null;
  if (view.selected) {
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
  if (inCheck) {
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
  let status = `${turnName} to move`;
  if (inCheck) status += " · CHECK";
  if (g.pendingMoves.length) status += ` · ${g.pendingMoves.length} move${g.pendingMoves.length > 1 ? "s" : ""} this turn`;
  if (tt) status += ` · ${pending.length} board${pending.length === 1 ? "" : "s"} needing a move`;

  const options = VARIANT_IDS.map(
    (id) => `<option value="${id}"${id === g.variantId ? " selected" : ""}>${esc(VARIANTS[id].name)}</option>`,
  ).join("");

  const targetHtml = view.targets
    .map((k, i) => {
      const c = k.split(",").map(Number);
      const label = tt ? `${sqName(c[0], c[1])} → m${c[2]}·t${c[3]}` : sqName(c[0], c[1]);
      return `<button class="tbtn" data-act="play:${i}">${label}</button>`;
    })
    .join("");

  const queueHtml =
    pending.length > 0
      ? pending
          .map(
            (b) =>
              `<button class="qbtn${b.m === view.m && b.t === view.t ? " on" : ""}" data-board="${b.m},${b.t}">${boardName(b.m, b.t)}</button>`,
          )
          .join("")
      : '<span class="muted">—</span>';

  const navHtml = tt
    ? `<div class="nav">
        <button data-act="t-1" aria-label="earlier time">◀ t</button>
        <span class="navlbl">t ${view.t}${isPresent ? " · present" : ""}</span>
        <button data-act="t+1" aria-label="later time">t ▶</button>
        <button data-act="m-1" aria-label="previous timeline">▲ m</button>
        <span class="navlbl">m ${view.m}</span>
        <button data-act="m+1" aria-label="next timeline">m ▼</button>
      </div>`
    : "";

  const queueBar =
    tt && pending.length > 0
      ? `<button class="primary" data-act="nextboard">Next board needing a move (${pending.length})</button>`
      : "";

  const movesHtml =
    g.turns.map((turn, i) => `<div class="mv"><span class="num">${i + 1}.</span> <span>${esc(turnText(turn))}</span></div>`).join("") +
    (g.pendingMoves.length
      ? `<div class="mv pend"><span class="num">${g.turns.length + 1}.</span> <span>${esc(turnText(g.pendingMoves))}</span></div>`
      : "");

  document.body.classList.toggle("eink", view.eink);

  const app = document.getElementById("app")!;
  app.innerHTML = `
  <header class="top">
    <h1>nD Time Travel Chess</h1>
    <select id="variant" aria-label="variant">${options}</select>
    <button data-act="new">New game</button>
    <button data-act="undo"${g.canUndo ? "" : " disabled"}>Undo</button>
    <button class="primary" data-act="submit"${g.canSubmitTurn() ? "" : " disabled"}>Submit turn</button>
    <button data-act="eink" class="${view.eink ? "on" : ""}">${view.eink ? "E-ink ✓" : "E-ink"}</button>
  </header>
  <div class="status">${esc(status)}</div>
  <main>
    <section class="center">
      <div class="focushead">
        <span class="focustitle">${tt ? `Focus ${boardName(view.m, view.t)}${isPresent ? " (present)" : ""}` : "Board"}</span>
        ${queueBar}
      </div>
      ${navHtml}
      ${boardSvg({ pieces, selected: selIdx, targets: tgt, captures: cap, check: checkIdx, labels: true, sqAttr: true, cls: "focus" })}
      <div class="targets">${targetHtml || (view.selected ? '<span class="muted">No legal moves for this piece.</span>' : "")}</div>
    </section>
    <aside class="side">
      <div class="box"><h2>Boards needing a move</h2><div class="qrow">${queueHtml}</div></div>
      <div class="box"><h2>Moves</h2><div class="moves">${movesHtml || '<span class="muted">No moves yet.</span>'}</div></div>
    </aside>
    <section class="box atlasesec"><h2>Atlas</h2>${atlasHtml()}</section>
  </main>
  <footer class="foot">Tap a piece, then a target square (or pick a target from the list). Keys: ←/→ time · ↑/↓ timeline · n next board · u undo · Enter submit · e e-ink.</footer>`;
}

// ---------------------------------------------------------------- events

function handleAct(act: string): void {
  if (act === "new") fresh(game.variantId);
  else if (act === "undo") doUndo();
  else if (act === "submit") doSubmit();
  else if (act === "eink") view.eink = !view.eink;
  else if (act === "t-1") stepT(-1);
  else if (act === "t+1") stepT(1);
  else if (act === "m-1") stepM(-1);
  else if (act === "m+1") stepM(1);
  else if (act === "nextboard") goNextPending();
  else if (act === "pg-1") view.atlasPage = Math.max(0, view.atlasPage - 1);
  else if (act === "pg+1") view.atlasPage++;
  else if (act.startsWith("play:")) playTarget(Number(act.slice(5)));
}

function boot(): void {
  load();
  const app = document.getElementById("app")!;
  app.addEventListener("click", (e) => {
    const el = (e.target as HTMLElement | null)?.closest?.("[data-act],[data-sq],[data-board]") as HTMLElement | null;
    if (!el) return;
    if (el.dataset.act) handleAct(el.dataset.act);
    else if (el.dataset.sq) {
      const [x, y] = el.dataset.sq.split(",").map(Number);
      clickSquare(x, y);
    } else if (el.dataset.board) {
      const [m, t] = el.dataset.board.split(",").map(Number);
      focusBoard(m, t);
    }
    save();
    render();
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
    if (k === "ArrowLeft") stepT(-1);
    else if (k === "ArrowRight") stepT(1);
    else if (k === "ArrowUp") stepM(-1);
    else if (k === "ArrowDown") stepM(1);
    else if (k === "n") goNextPending();
    else if (k === "u") doUndo();
    else if (k === "Enter") doSubmit();
    else if (k === "e") view.eink = !view.eink;
    else return;
    ev.preventDefault();
    save();
    render();
  });
  render();
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

boot();
