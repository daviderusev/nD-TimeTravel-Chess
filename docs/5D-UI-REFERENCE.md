# 5D Chess UI reference — how the real game presents the state

Distilled from: Wikipedia (5D Chess with Multiverse Time Travel), TVTropes,
the 5D Chess Wiki tutorial, gameplay.tips / Steam guide, FirePlank's
5d-chess-lab board key, and lichess/chessground theming notes.

## Axes and boards

- Turn axis **T** horizontal (left → right); timeline axis **L** vertical
  (White's new timelines up, Black's down; convention 0 = main timeline,
  White +1 +2 … Black −1 −2 …).
- Every point (T, L) is a **separate board**; a distance of 1 = one square,
  one turn, or one timeline.
- Board **frame colour = the side to move on that board** (white frame =
  White to move there, dark frame = Black).
- **Thick frame = playable board** (latest on its timeline); **thin frame =
  past / unplayable**. A board is outlined **red** when a move is illegal
  because it would allow one of your kings to be captured.
- **The Present**: a vertical ribbon/line touching every board in the
  earliest playable column of the active timelines. Its colour shows whose
  turn it is. Boards on it must be played this turn; boards to the right are
  future (optional). Time-travelling into history moves the ribbon back.
- **Inactive timelines** (beyond the ±1 timeline lead) are faded — they can
  be moved into but never count for the present and never have to be played.
- Active timelines get a purple marker; the timeline arrows show who
  branched them.

## Colour language

- **Green** — hovered square, selected piece square, legal target squares.
- **Yellow** — departure + arrival squares of spatial moves (and the board
  outline they create).
- **Periwinkle (blue-violet)** — departure, arrival, travel arrows of
  time-travel / parallel moves.
- **Red arrows** — checks (attacker → king); check "!" markers in the
  attacker's colour.
- Movement arrows take the colour of the moving piece; they **curve** when a
  move jumps between boards.
- Yellow squares = pieces that moved recently on their board; blue = points of
  time-travel departure/entry.
- Colorblind mode replaces green with periwinkle, yellow/periwinkle with grey.

## Turn flow (rules that drive the UI)

- Players make a move or series of moves then press **Submit Moves**.
- You may move only from a playable board where it is your turn.
- A move from a playable board creates a new board to the right on the same
  timeline; the old board stays unchanged.
- A move onto a non-latest board branches a **new timeline** (downward from
  the mover's view) — the origin timeline advances without the piece.
- Only boards of the moving player's colour are considered when travelling.
- Check = if you passed, the opponent could capture one of your kings;
  you may not submit a turn that allows that. No legal way to complete the
  turn → checkmate (in check) or stalemate (not in check).
- Buttons: **cycle boards** (Tab) to find the boards you must still play;
  **flip perspective**; history / parallel-view filters hide the boards that
  cannot be reached.

## Labels used by the 5d-chess-lab board key

- Light / dark frame: White / Black to move on that board.
- Blue outline: board you can move on (dashed: optional).
- Shaded column: the present. Faded boards: inactive timeline.
- Labels: turns (T) along the top, timelines (L) down the left.
- Arrows: the last action; jumps between boards curve.

## lichess visual notes (for the polish pass)

- Board: brown theme light `#f0d9b5`, dark `#b58863` (chessground brown.css;
  dark square is an image overlay in lila), coordinates alternate colours.
- Pieces: cburnett style — white piece = white fill + dark outline, black
  piece = dark fill + light outline.
- Chrome: quiet grey background, green accent (`#629924`), tabular numerals
  for move lists, compact uppercase section labels.

## How other 5D chess implementations present the game

- **5D Chess Lab** (FirePlank) — `V` cycles views: **flat** (one board at a
  time), **Parallel** (timelines one behind another), **History** (a
  timeline's turns one behind another). `U` flip, `P` go to present, `0` fit
  all boards. Drag / wheel / pinch to pan and zoom; double-click a board to
  zoom. A **`!` beside a board** shows the check you would be in there.
  Click a piece then a square = move; play every board you must, then submit.
  Keyboard: ←→ previous/next action, Backspace undo, F submit, L load game.
- **5DC OL** (ForkKILLET) — record panel with cursor navigation, **minimap**,
  **XT / YT axis views** (2D projections: file×time, rank×time), custom side
  panels, clocks per timeline, "move-range previews on active boards".
- **Official game (Thunkspace)** — when a piece that can travel time is
  selected, **History View / Parallel View buttons** appear and hide the
  boards you cannot reach ("makes it a bit clearer"); clicking red **`!`**
  check markers shows which piece checks which king; yellow = spatial
  departure/arrival, periwinkle = time-travel departure/entry, blue = travel
  points; "every past move is visible at all times, with highlights and
  arrows"; you may **undo multiple moves while your turn is still open** and
  try moves just to see what they do; cycle boards (Tab) highlights boards you
  still must play.
- **5d-chess-js** (Alexbay / adri326) — engine library, not UI, but its terms
  match ours: full board = all timelines × turns × boards; action = a turn.

## Higher-dimensional representation analogies (5D Rubik's cube)

- **MagicCube4D / MagicCube5D** (Roice Nelson): central (Schlegel) projection
  — "a shadow of a shadow"; separate 4D and 5D projection distances; rotate
  the view in any plane (select 2 axes); zoom. Wikipedia calls turning
  cubies/stickers off or highlighting chosen ones "an essential feature".
- **Unfolded net**: MagicCube4D's browser port lays the hypercube out as a
  "solid cross" so all 8 cells are normal cubes visible at once, next to the
  projection — **multi-view**: same puzzle in up to 3 panes at once, twist in
  one and every pane turns, hover a sticker and it lights up in all of them.
- **Slicing**: spatial slicing (put slices next to each other) and time
  slicing (consecutive slices) are the standard way to flatten one dimension.
- Take-aways for 5D chess on a 2D screen:
  - the T×L grid of boards *is* the slice/net view — all boards, no
    foreshortening (what we call the Multiverse view);
  - the focus board is "zoom to a cell";
  - **linked views** (hover/select highlights in every pane — board, rails,
    minimap, move list);
  - **isolation/filters** (hide unreachable boards, dim the rest) beat
    shrinking everything;
  - **camera controls**: pan / zoom / fit-all, "go to present" button;
  - high-dimensional puzzles stay usable by a small set of orthogonal moves
    (here: step T, step L, next board) plus one overview.
