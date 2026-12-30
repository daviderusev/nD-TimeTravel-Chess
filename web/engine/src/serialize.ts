/**
 * Save format: the Unity History.Serialized() int[] layout (length-prefixed
 * command records: [len, turn, moveIndex, pfrom, pto, fromLen, ...from, toLen, ...to]).
 */
import type { Command, Move } from "./rules";

export function serializeTurns(turns: Move[][]): number[] {
  const out: number[] = [];
  let moveIndex = 0;
  for (let ti = 0; ti < turns.length; ti++) {
    for (const move of turns[ti]) {
      for (const cmd of move.commands) {
        const rec = [
          ti,
          moveIndex,
          cmd.pfrom,
          cmd.pto,
          cmd.from.length,
          ...cmd.from,
          cmd.to.length,
          ...cmd.to,
        ];
        out.push(rec.length + 1, ...rec);
      }
      moveIndex++;
    }
  }
  return out;
}

export function deserializeTurns(ints: number[]): Move[][] {
  const turns: Move[][] = [];
  let curIndex = -1;
  let curMove: Move | null = null;
  let i = 0;
  while (i < ints.length) {
    const len = ints[i];
    if (!len) break;
    const rec = ints.slice(i + 1, i + len);
    i += len;
    if (rec.length < 6) continue;
    const ti = rec[0];
    const mi = rec[1];
    const pfrom = rec[2];
    const pto = rec[3];
    const flen = rec[4];
    const from = rec.slice(5, 5 + flen);
    const tlen = rec[5 + flen];
    const to = rec.slice(6 + flen, 6 + flen + tlen);
    const cmd: Command = { pfrom, pto, from, to };
    if (mi !== curIndex) {
      curIndex = mi;
      curMove = { commands: [] };
      while (turns.length <= ti) turns.push([]);
      turns[ti].push(curMove);
    }
    curMove!.commands.push(cmd);
  }
  return turns;
}

/** Serialize a single move list (pending moves) with the same record format. */
export function serializeMoves(moves: Move[]): number[] {
  return serializeTurns([moves]);
}

export function deserializeMoves(ints: number[]): Move[] {
  const turns = deserializeTurns(ints);
  return turns[0] ?? [];
}
