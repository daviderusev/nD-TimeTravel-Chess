# Rules compliance checklist — 5D Chess with Multiverse Time Travel

Status key: **implemented** (code does this) · **partial** (partly / untested) ·
**wrong** (code contradicts the rule) · **missing** (not in code) ·
**ambiguous** (sources disagree or are silent; a decision is recorded).

"Test" names the test that proves the row today, or "no test".

## Sources actually read for this pass

- Wikipedia, "5D Chess with Multiverse Time Travel" (rules + variants +
  castling footnote), retrieved 2026-12-30.
- 5D Chess Wiki (5dchess.wiki.gg), "Rules" (dimensions, pieces, pawn/brawn
  capture families, en passant, check) and the Fandom wiki "Pieces" /
  "Tutorial" pages (castling mechanics, O-O notation, playable boards).
- Steam Community guide "All Variants Explained (With Pictures)"
  (variant list, board sizes, piece sets for Small / Very Small /
  Princess / Turn Zero) and the Steam discussion "Is castling supposed
  to work differently or is this a bug?" (intended castling behaviour:
  prevented only by attacks from pieces on the castle board itself).
- 5d-chess-js (adri326 / Alexbay) README + docs as mirrored on npm /
  Socket: variant list incl. `turn_zero`, 5DPGN defined by
  adri326/5dchess-notation, 5DFEN grammar in that repo's `fen.ebnf`,
  unmoved-piece encoding used for castling / pawn double steps.
- NOT read at source level (stated plainly): Kairos and ftxi's engine —
  only their public descriptions (Kairos: "most complete" rules claim,
  WASM in 5D Chess Lab); SuZero's 5DChess_cpp — README / architecture
  only, its `src/` was never opened, so it is not a rules oracle here.
- In-repo: `docs/5D-UI-REFERENCE.md`, `docs/2D-CLIENT.md` (its rules
  summary is stale in two places — see rows S2 and C1), the Unity C#
  engine this port mirrors, and the engine/client code itself.

## Top gaps, in the order they will be implemented

1. ~~**Castling** (rows K1–K6)~~ — DONE (step 2): generator in rules.ts,
   rights from the per-node change counters, 5DFEN `+` carries moved
   state; tests in castling.test.ts.
2. ~~**Doubled-time quirk** (row G3)~~ — DONE (step 3, owner directed):
   addCoord applies T once and stripCore walks every ply; the affected
   test expectations were recomputed from the rule.
3. **Inactive-timeline check scoping** (row C4) — we scope attackers to
   active timelines; no source settles this. Needs an empirical ruling
   against Kairos / 5D Chess Lab behaviour.
4. **Official setups** (rows V2–V6) — Turn Zero (tournament standard),
   Princess, Very Small 4×4 and the rest of the official variant list.
5. **Brawn** (row P5) — no brawn piece exists; pawns use the two
   capture families but the brawn's any-forward-diagonal capture does not.
6. **Notation completeness** (rows N1–N4) — 5DPGN check suffixes are
   never generated, castling notation has nothing to attach to, 5DFEN
   loses moved-state (so castling rights / double steps after import).
7. **Draws beyond stalemate** (row D2) — repetition is community-only;
   no source found for agreement / insufficient-material draws.

## Checklist

### Geometry and axes

| # | Rule | Source | Status | Test |
| --- | --- | --- | --- | --- |
| G1 | Four axes: file x, rank y, turn T (horizontal), timeline L (vertical); one step = 1 square OR 1 turn OR 1 timeline. | wiki.gg Rules; Wikipedia | implemented | engine tt.test.ts (branching line), client render goldens |
| G2 | Each (T,L) point holds two boards (White-to-move / Black-to-move); a board's side to move is its t parity. | wiki.gg; docs/5D-UI-REFERENCE.md | implemented | tt.test.ts |
| G3 | T is a normal axis: a move offset of 1 in T lands 1 turn away. | Wikipedia piece geometry | implemented (step 3, owner directed) — addCoord applies T once; stripCore walks every ply (its halving/doubling compensation removed with the quirk); the Unity reference doubles T and diverges here deliberately. | tt.test.ts (branching line recomputed: Nf3>g3@(0,0)), notation5d.test.ts, fidelity.test.ts |
| G4 | Sliders (rook/bishop/queen/unicorn/dragon/princess) travel a continuous series of unobstructed squares and consider only own-colour boards. | Wikipedia | implemented (step 4) — MVTime.getStrip marks every strip cell whose board is missing or whose t parity differs from the FROM board's as a non-square (never blocks, whatever piece sits there); cells on same-colour boards block normally, and the destination is judged by the usual colour rules. Anchoring on the from-board (not the moving piece) keeps same-board attack evaluation (castling K4, check verification) correct for enemy pieces sitting on your boards. | occlusion.test.ts (T axis: opponent-colour piece passes, own-colour piece blocks, gap passes; L axis: blocker capturable but not jumpable, own piece blocks, gap passes; (x,y,T) diagonal) |
| G5 | Knights jump: no unobstructed path required, including over missing boards. | Wikipedia; Fandom Pieces | implemented | tt.test.ts (knight branch) |

### Initial setups and variants

| # | Rule | Source | Status | Test |
| --- | --- | --- | --- | --- |
| V1 | Standard: ordinary chess setup, White to move (`rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR`). | Wikipedia; Steam guide | implemented | notation5d.test.ts (initial 5DFEN) |
| V2 | Turn Zero: standard setup plus an additional board for Black a half-turn earlier on the main timeline; branching is available to Black from move 1; tournament standard. | Wikipedia; TVTropes; 5d-chess-js (`turn_zero`) | **missing** — MVTime starts every game at a single (0,0) node; negative-t roots are not representable today. | no test |
| V3 | Princess: standard set with a princess replacing the queen (8 pawns, 2B, 2N, 2R, 1S, 1K). | Steam guide | **missing** as a variant (the piece exists, row M5). | no test |
| V4 | Small 5×5: reduced set — 5 pawns, 1B, 1N, 1R, 1Q, 1K per side, mirrored. | Steam guide | implemented — `tt-5x5` rows `rnbqk/ppppp/5/PPPPP/RNBQK` match the set; mirroring detail unverified against the game. | client render.test.ts (5×5 board) |
| V5 | Very Small 4×4: 4 pawns, 1B, 1N, 1R, 1K per side, NO queen, "no clear space initially". | Steam guide | **missing** — no 4×4 variant; exact square-by-square array not published in the sources read, must be extracted from the game or 5d-chess-js data before coding. | no test |
| V6 | Rest of the official list: Random, Half Reflected, Defended Pawn, Two Timelines, Timeline Invasion, Simple (No Queens/Bishops/Knights/Rooks), formations, Focused sets, Checkmate Practice, Small Flipped/Centered/Open, Very Small Open, 6×6/7×7 sets. | Steam guide; Wikipedia | **missing** — only 5 variants exist (`tt-standard`, `tt-5x5`, two No-Knights, `flat-8x8`). No-Knights is ours, not an official "Simple" variant. | no test |
| V7 | Modes: Puzzle (49), Practice, CPU (4 personalities), Online. | earlier research report (Steam / press kit) | missing — declared later-phase in docs/2D-CLIENT.md. | no test |

### Piece geometry

| # | Rule | Source | Status | Test |
| --- | --- | --- | --- | --- |
| M1 | Rook: any distance along exactly 1 axis. Bishop: exactly 2 axes equally. Queen: any number of axes equally. | Wikipedia | implemented (palette agonals 1 / 2 / all) | pieces tests; audit.test.ts (palette shape) |
| M2 | King: 1 step along any number of axes; the only piece that can castle; common king cannot castle. | Wikipedia; Fandom | partial — movement implemented (range-1 all-agonal); castling missing (K rows). | no test |
| M3 | Knight: 2 along one axis + 1 along a second, distinct axis; jumps pieces and missing boards. | Wikipedia | implemented (permutable [1,2]) | tt.test.ts |
| M4 | Unicorn: exactly 3 axes equally. Dragon: exactly 4 axes equally. Both are sliders (blocked). | Wikipedia | implemented (agonals [3] / [4], NONOCCLUDED) | no test |
| M5 | Princess: up to 2 axes equally (= rook + bishop), a slider. | Wikipedia; Fandom ("Princess = Rook + Bishop") | implemented via subpieces [Rook, Bishop] | no test |
| M6 | Royal queen: moves as a queen AND is royal (subject to check/checkmate). | Wikipedia | implemented (type 16) | fidelity.test.ts |
| M7 | Common king: king movement, NOT royal, cannot castle. | Wikipedia; Fandom | implemented (type 17, excluded from royalty) | fidelity.test.ts |
| M8 | Shogi pieces (king 32, cross, ex, s-rook, s-bishop, gold, silver, s-knight, lance, s-pawn). | Unity Western.cs only — NOT part of the official 5D Chess game | implemented for Unity parity; out of scope for official compliance | audit.test.ts |

### Pawns and brawns

| # | Rule | Source | Status | Test |
| --- | --- | --- | --- | --- |
| P1 | Pawn moves 1 forward along ONE axis to a vacant square; forward = rank direction toward the opponent OR timeline direction toward the opponent's branching side; never along T. Double step (2 forward) on its first move. | wiki.gg; Wikipedia; earlier research | partial — generated from palette colour/direct exclusions (Unity model); the "never T" and "forward = y or L" statements are not pinned by any test in those terms. | no test |
| P2 | Pawn captures only on diagonals: spatial (x,y) diagonal or temporal (T,L) diagonal; a mixed spatial+temporal diagonal is NOT a pawn capture. | wiki.gg ("pawns cannot capture along a diagonal consisting of one spatial and one non-spatial direction") | partial — PawnAttacking subpiece encodes the two families; mixed-diagonal exclusion untested. | no test |
| P3 | Promotion is to a queen only, on reaching the far rank (promotion distance per the palette). | Wikipedia / research consensus | implemented (addPromotion → QUEEN) | no test |
| P4 | En passant is spatial / same-board only: "not generalized across turns and timelines"; in the Steam game neither pawns nor brawns can e.p. through time or across timelines. | Wikipedia; wiki.gg | implemented — ghost-pawn targets on a different board are rejected in canMakeMove and generateEnPassantCommand | no test |
| P5 | Brawn: pawn movement + promotion, PLUS captures 1 space along exactly two axes whenever the capture moves forward along at least one axis and backward along none (any forward diagonal, incl. mixed spatial/temporal). Letter W. | Wikipedia; wiki.gg; Fandom | **missing** — no brawn piece type exists; notation5d has no W letter in either direction. | no test |
| P6 | Ghost pawn (e.p. marker) is bookkeeping, never a visible/capturable piece except via e.p. | engine design; client render rules | implemented | render.test.ts (ghost pawn never drawn) |

### Castling

| # | Rule | Source | Status | Test |
| --- | --- | --- | --- | --- |
| K1 | Castling exists and is SPATIAL ONLY: "permitted but not generalized across turns and timelines" — king moves 2 squares toward a rook on the same board, rook jumps to the square the king traversed. | Wikipedia; Fandom Pieces | implemented — castleSide/generateCastlingCommand in rules.ts; the Move stores the rook command first (applied first, so it vacates the king's landing square in the K5 distance-2 case), the king command second; mainCommand() identifies the king command for notation. | castling.test.ts (O-O, O-O-O, flat) |
| K2 | Neither the king nor the chosen rook may have moved before (moved-state is tracked per piece). | Fandom; standard chess conditions via Wikipedia footnote ("all usual castling conditions") | implemented — rights derive from the per-node change counters (isStarting on both squares), the same state pawn double-steps use; serialize format unchanged (loadHistory replays moves and rebuilds the counters); 5DFEN carries the state with the community `+` suffix (see N3). | castling.test.ts (king moved, rook moved, 5DFEN rights) |
| K3 | Squares between king and rook must be vacant. | standard conditions (Wikipedia footnote) | implemented — the rank scan stops at the first piece; anything that is not the castle rook blocks that side. | castling.test.ts (blocked by bishop) |
| K4 | The prohibition on castling out of / through check is NOT generalized: castling is impossible only if the king is (physically) in check or the traversed square is (physically) in check — attacks counted from pieces on the castle board itself; a temporal attacker on another board does not by itself prohibit castling. | Wikipedia ("nor is the prohibition of castling out of or through check [generalized]"); Fandom ("(physically) in check"); Steam discussion (intended behaviour: prevented if attacked "by a piece on the castle board") | implemented — isAttackedOnBoard counts only attackers sitting on the castle board (pawn captures tested analytically); a pass-test (temporal) check does NOT block castling. | castling.test.ts (in check on board, through-check, temporal-allowed) |
| K5 | Variant relaxation: if all usual conditions are met, a king may castle with a same-colour rook on the same rank at least 2 squares away, even if that rook is not in a corner and the pieces are not on the player's first rank; this overrules the usual ban on moving onto a square occupied by your own piece (the rook's origin is vacated by the hop). | Wikipedia footnote [a] | implemented — the rank scan accepts the first same-colour rook at distance ≥ 2 on any rank; canMakeMove tries castling before the own-colour destination guard so the distance-2 case (destination = the rook's square) is reachable. | castling.test.ts (rook on b1, rook exactly 2 away) |
| K6 | Notation: O-O (kingside) / O-O-O (queenside), letter O not digit 0; 5DPGN has no castle token in the sources read (records the king move) — flag for the notation step. | Fandom Pieces | implemented — notation.ts renders O-O/O-O-O from the king command via mainCommand(); 5DPGN records the king move (e.g. `(0T0)Kg1~`, no capture flag even in the distance-2 case). +/# suffixes remain a turn-level concern for step N1 — in-app notation has never carried them for any move. | castling.test.ts (notation, 5DPGN token) |

### Branching, timelines and the Present

| # | Rule | Source | Status | Test |
| --- | --- | --- | --- | --- |
| B1 | A move on a board creates the resulting position as a NEW board one half-turn to the right; the original board is unchanged. A move onto a non-latest board branches a new timeline; the origin timeline advances without the piece. | Wikipedia; wiki.gg | implemented (MVTime advanceTimeline / splitTimeline) | tt.test.ts |
| B2 | New timelines are created on the mover's side: White's branches go up (+L), Black's down (−L); notation labels the central pair −0/+0. | docs/5D-UI-REFERENCE.md; 5DPGN spec (research) | partial — splitTimeline picks the side from the DESTINATION board's t parity (t even → +1), which coincides with the mover's colour for legal moves but is not stated or tested as the mover-side rule. | tt.test.ts (branch lands at L+1) |
| B3 | Active-timeline rule: the n-th timeline a player creates is active iff the opponent has created at least n−1 (a player may lead by at most one timeline). Inactive timelines never count for the Present and never must be played. | research consensus (wiki.gg / Lab) | implemented (calculatePresentWidth = min(pos,neg)+1) | fidelity.test.ts (inactive L+2) |
| B4 | Inactive timelines can become active again when the opponent catches up (reactivation), and can be moved INTO meanwhile. | research | partial — width is recomputed from timeline extents every query, so reactivation falls out; "moved into" is untested. | no test |
| B5 | The Present is the earliest latest-board column among ACTIVE timelines; it is recomputed after every tentative sub-move, so a branch can drag it backwards mid-turn. | research; TVTropes | implemented (presentTime / presentBoards) | fidelity.test.ts (Present dragged to t1) |
| B6 | A move counts on both its source and destination boards (both timelines advance). | research | implemented (applyMove advances origin and destination/split) | tt.test.ts |

### Submission and turn flow

| # | Rule | Source | Status | Test |
| --- | --- | --- | --- | --- |
| S1 | A turn = one move on EVERY Present board of your colour; then Submit. Moves on other playable own-colour boards are optional and never block submission. | research; wiki.gg Moving | implemented (boardsNeedingMove = presentBoards; canSubmitTurn counts only those) | fidelity.test.ts |
| S2 | docs/2D-CLIENT.md says "a turn can be submitted only when every active board has a move" — that is the OLD Unity summary, superseded by S1. | in-repo doc vs research | **wrong** (documentation) — fix the doc in the step that next touches it. | n/a |
| S3 | Moves may be undone freely while the turn is still open (try moves, take them back, then submit). | official game behaviour (docs/5D-UI-REFERENCE.md) | implemented (undo stack incl. after loadHistory) | game tests (undo in fidelity flows) |
| S4 | Moving INTO check mid-turn is legal; only submission is gated. You may not submit a turn that leaves a royal capturable. | Steam discussion; research pass test | implemented | fidelity.test.ts (Ke2 legal, submit blocked) |
| S5 | Client convenience: auto-submit when nothing required and nothing optional remains. Not an official rule — must never submit while an optional board is still playable. | in-repo design (game.ts) | implemented (autoSubmitTurn + optionalBoards check) | no test |

### Check, mate, draws

| # | Rule | Source | Status | Test |
| --- | --- | --- | --- | --- |
| C1 | Check is the PASS TEST: a player is in check if, were they to pass on all active Present boards, the opponent could capture one of their kings (royals). | Wikipedia; research | implemented (isPlayerInCheck via CheckDetector + target verification) | fidelity.test.ts |
| C2 | Royals are kings and royal queens. A common king is not royal. (Shogi king is royal only in the Unity parity layer.) | Wikipedia; wiki.gg Check | implemented (getRoyalty: types 1/16/32 on latest boards) | fidelity.test.ts |
| C3 | Check is evaluated on LIVE royals: the latest board of each timeline; past boards are snapshots and their kings do not count. | research | implemented | fidelity.test.ts (royal queen) — past-board exclusion itself untested |
| C4 | Inactive timelines and check: royals on inactive timelines do not count (frozen). Whether ATTACKERS sitting on inactive timelines can give check is NOT settled by any source read. | research (open question) | **ambiguous** — we currently scope BOTH royals and attackers to active timelines (getCheckingCoordinates checks isActiveTimeline for the attacker's board). Flagged for an empirical ruling (Kairos / Lab) in its own step. | fidelity.test.ts (inactive Present) — attacker side untested |
| C5 | Checkmate: in check with no legal way to complete the turn → loss. Stalemate: not in check, no legal completion → DRAW. | Wikipedia; research | implemented (gameOver budgeted DFS; budget exhaustion = not over, never mate) | game-over tests; fidelity.test.ts |
| C6 | Softmate: in check, a submittable turn exists, but EVERY submittable turn branches into the past. Notated `*`; NOT a result — play continues. | research (Lab/Kairos package) | implemented (isSoftmate) | fidelity.test.ts (traced position) |
| D1 | Stalemate is a draw (base game). | Wikipedia | implemented (gameOver winner null) | game-over tests |
| D2 | Other draws: no draw-by-agreement or insufficient-material rule found in any source; seven-fold repetition is a community (Lab) convention only, and there is no 50-move rule. | research (absence) | **ambiguous / missing** — nothing implemented; do not invent rules here without a source. | no test |

### Time travel restrictions

| # | Rule | Source | Status | Test |
| --- | --- | --- | --- | --- |
| T1 | No distance limit on time travel: any past board reachable by a piece's geometry may be moved to (subject to branching, B1). No source states a range cap. | research (absence) | implemented (no cap in targets) | tt.test.ts |
| T2 | Only boards of the moving player's colour can be travelled from/to (a piece moves only on its own colour's boards). | docs/5D-UI-REFERENCE.md; wiki.gg | implemented (isPlayersBoard on from and to in canMakeMove) | no test |
| T3 | Past boards themselves never change; history is set in stone — the result of playing on one appears on a new board/timeline. | Fandom Tutorial; Wikipedia | implemented (nodes immutable; applyMove clones) | tt.test.ts |

### Notation (5DPGN / 5DFEN)

| # | Rule | Source | Status | Test |
| --- | --- | --- | --- | --- |
| N1 | 5DPGN grammar (Shad Amethyst / adri326 5dchess-notation): `(LT)` board refs, `>` jump to latest, `>>` branch, `x` capture, `=Q` promotion, suffixes `+` check, `#` mate, `*` softmate, `~` Present move. | adri326/5dchess-notation (via 5d-chess-js docs) | partial — parser/formatter round-trip the grammar, and submoveTo5DPGN fills board/piece/jump/capture/promotion/Present, but check suffixes are always "" (they belong to the completed turn and are never computed). | notation5d.test.ts (research examples verbatim) |
| N2 | 5DFEN: one `(LT)`-prefixed group per live board, rows top-down, `:w`/`:b` trailer; letters incl. S princess, Y royal queen, C common king, W brawn. | 5dchess-notation fen.ebnf (referenced); research | partial — implemented for our letters, but W (brawn) is missing both ways (see P5) and two dialects exist: adri326's bracketed board strings vs the `(LT)` group form we emit; interop is asserted only against our own round-trip. | notation5d.test.ts |
| N3 | 5DFEN carries no moved-state: after import, castling rights and pawn double-step rights are as if freshly set up. | notation5d.ts header (documented limitation) | superseded in step 2 — moved state is carried by the community `+` suffix on piece letters (export from change counters, import restores them); FENs without `+` still parse and mean "unmoved". | castling.test.ts (5DFEN rights, round trip); notation5d.test.ts |
| N4 | In-app notation (notation.ts) is ours, not a standard; it must not drift from 5DPGN on shared concepts (board tags, O-O). | in-repo | partial — board tags agree (m·t vs LT is a display choice); O-O formatting exists (K6). | notation_serialize tests |

## Implementation order (step 2+)

1. ~~Castling K1–K6~~ — DONE in step 2 (castling.test.ts).
2. ~~G3 (doubled time)~~ — DONE in step 3 (owner directed the fix;
   expectations recomputed, not copied).
3. C4 empirical ruling (inactive-timeline attackers) against Kairos /
   5D Chess Lab, then code + test.
4. Official setups V2–V6 (Turn Zero first — needs negative-t root
   support in MVTime; then Princess, Very Small 4×4 once its exact array
   is sourced, then the remaining variant list).
5. Brawn P5 (new piece type + W in notation5d both directions).
6. Notation completeness N1 (turn-level check suffixes) and the S2 doc fix.