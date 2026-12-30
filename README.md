Project depends on paid unity asset store assets. Will develop dev menu in future so contributors can eventually make builds without utilizing it

Unity Asset store dependencies

New UI Widgets - https://assetstore.unity.com/packages/tools/gui/new-ui-widgets-27226

PUN 2 Free - https://assetstore.unity.com/packages/tools/network/pun-2-free-119922


Unity Dependencies

Text Mesh Pro Essentials

Instructions and documentation coming once New UI Widgets dependency is removed and open source development is viable

## 2D web client

A 2D browser client for the 5D Chess with Multiverse Time Travel rules lives
in `web/` and does not need Unity to run:

```
cd web/engine && bun test                 # rules engine tests
cd web/client && bun test && bun run build.ts
python3 -m http.server -d web/client/dist 4317
```

- `web/engine` — pure TypeScript port of the Unity rules engine
  (piece tables, targets, check, time travel/multiverse, turns, notation,
  save format).
- `web/client` — vanilla TS client: focus board, board queue, time/timeline
  steppers, atlas, move list, variants, e-ink mode, PWA shell.
- Design and architecture notes: `docs/2D-CLIENT.md`.

The Unity project above remains the reference implementation of the rules;
the TypeScript engine is a 1:1 port of it.
