# 2D browser client — design & architecture

Goal: play **5D Chess with Multiverse Time Travel** (8×8 spatial + time +
timelines) on a 2D board, in a browser, on phones and e-ink displays first,
with a desktop layout too. Open source, offline-capable PWA, local play.

## Where it lives

```
web/
  engine/   pure TS rules engine, no DOM (port of the Unity C# engine)
  client/   vanilla TS client (SVG board, no framework) + PWA shell
```

The Unity project at the repository root remains the reference
implementation of the rules; `web/engine` is a 1:1 port of it
(`Assets/Blake447/Engine`), including its quirks.

## Engine (`web/engine`)

| file | what |
| --- | --- |
| `src/coords.ts` | index/coordinate math; `addCoord` (time component applied twice — the reference's "time moves count 2 plies" quirk) |
| `src/pieces.ts` | `PieceDef` + `PieceDefiner` move-offset generation (n-agonals, permutables, mutual/direct exclusions) |
| `src/palette.ts` | Western piece table (King…Pawn, PawnStarting/Attacking, CheckDetector…), TT-aware colour/exclusion vectors |
| `src/rules.ts` | `RuleSet`: conditions (starting/attacking/noncapture/nonoccluded), colour & direct exclusions, occlusion strips, targets, check detection, move construction (en passant, ghost pawn, promotion) |
| `src/multiverse.ts` | `MVTime` (timelines × time, advance/split, present width/time, active boards, `applyMove`, snapshots) and `Singularity` (flat board) |
| `src/game.ts` | `Game`: turn lifecycle (`applyMove`, `canSubmitTurn`, `submitTurn`, `undo`, `loadHistory`), public API |
| `src/variants.ts` | FEN-like setup parser + variant presets (`tt-standard`, `tt-5x5`, `tt-8x8-no-knights`, `tt-5x5-no-knights`, `flat-8x8`) |
| `src/notation.ts` | move text: `Ng1→f3 m0·t0`, `Pe2→e4 gh@e3`, `nf6→f4 m0·t3→m0·t1`, `=Q`, `e.p.` |
| `src/serialize.ts` | save format = Unity `History.Serialized()` int[] records |

Public API (matches the RFC sketch):

```ts
const g = createGame({ variant: "tt-standard" });
g.targets([6, 0, 0, 0]);          // legal targets for the knight on g1 (m0,t0)
g.applyMove([6, 0, 0, 0], [5, 2, 0, 0]); // validate + apply (advances/splits timelines)
g.pendingBoards();                // boards the player still must move on
g.isInCheck();                    // check on a board that is not the player's own
g.canSubmitTurn(); g.submitTurn();
g.undo(); g.loadHistory(turns, pending);
```

Rules that matter (ported from `GameInstance`/`MVTime`):

- a standard move **advances** the timeline (clone of the board at `t+1`);
- a move to a board that already has a `t+1` **splits** a new timeline
  (`m = ±1` side chosen by `t % 2`) and advances the origin timeline;
- a player's own boards are `t % 2 == player`; a king in check on the player's
  own board is ignored, a king in check on any other board is a real check;
- a turn can be submitted only when every active board has a move and the
  player is not in check;
- double pawn steps leave a **ghost pawn** at the midpoint; a pawn capturing a
  ghost pawn removes the pawn behind it (en passant), cleared on the next move.

## Web client (`web/client`)

Vanilla TypeScript, SVG rendering, no framework, no dependencies.

- **Focus view** — one 8×8 board at full width, tap a piece then a square;
  legal targets are dotted, captures get a corner mark, the selected square an
  outline, a king in check a double stroke.
- **Targets as text list** — every legal target is also a button
  (`g3 → m0·t0`), including time-travel targets on other boards.
- **Board queue** — "Next board needing a move (N)" walks the boards a turn
  still needs; plus `◀ t / t ▶` and `▲ m / m ▼` steppers.
- **Atlas** — timelines as rows, 8 time columns per page, static mini boards;
  click a cell to focus it. Present boards and boards needing a move are marked.
- **Move list** — one line per submitted turn (notation above).
- **Variants** — data only (setup string + dims); adding a Tier-1 variant is a
  `VARIANTS` entry in `variants.ts`.
- **Layouts** — mobile single column; desktop (≥1024px) three panes (focus
  centre, queue + moves right, atlas below); CSS breakpoints only.
- **E-ink mode** — toggled in the header (`e` key): monochrome, no animation,
  shape-based cues, lighter redraws.
- **Persistence** — the game (turns + pending moves + variant) is saved to
  `localStorage` after every action and restored on reload.
- **PWA** — `manifest.webmanifest` + `sw.js` cache the app shell; works
  offline once loaded.
- **Keyboard** — ←/→ time · ↑/↓ timeline · `n` next board · `u` undo ·
  Enter submit · `e` e-ink.

### Run, build, test

```sh
cd web/engine && bun test        # engine tests (bun:test)
cd web/client && bun test        # render helper tests
cd web/client && bun run build.ts   # -> dist/ (app shell + main.js)
python3 -m http.server -d web/client/dist 4317
```

Budget at time of writing: `main.js` 34 KB raw / **11.7 KB gzip**
(limit from the design: 150 KB gzip total, engine < 50 KB).

### Not built (later phases)

- Online multiplayer server (the engine is authoritative and serializable, so
  it can run the same code server-side later).
- AI opponent (the Unity `AI.cs` search was deliberately not ported).
- Custom variant builder (would just write the JSON presets).
- Notation adoption (`adri326/5dchess-notation`) — we ship our own readable
  notation instead.
