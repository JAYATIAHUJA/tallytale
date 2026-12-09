import { pretty } from "../format";

export interface Segment { l: number; r: number; label: string; full: string }

export function segments(bins: string[], cuts: number[], expand: boolean): Segment[] {
  const nb = bins.length;
  const set = new Set<number>([0, nb]);
  if (expand || nb <= 12) for (let i = 0; i <= nb; i++) set.add(i);
  else cuts.forEach((c) => set.add(c));
  const b = [...set].filter((x) => x >= 0 && x <= nb).sort((x, y) => x - y);
  const out: Segment[] = [];
  for (let k = 0; k + 1 < b.length; k++) {
    const l = b[k], r = b[k + 1];
    const names = bins.slice(l, r).map(pretty);
    const label = r - l === 1 ? names[0] : `${names[0]} … ${names[names.length - 1]} (${r - l})`;
    out.push({ l, r, label, full: names.join(", ") });
  }
  return out;
}

/** Signed coverage of one directed step u->v over bins: +1 on [u,v) going forward, -1 on [v,u) going back. */
export function stepCoverage(from: number, to: number, nb: number, flip = false): number[] {
  const c = new Array(nb).fill(0);
  const s = (from < to ? 1 : -1) * (flip ? -1 : 1);
  const [l, r] = from < to ? [from, to] : [to, from];
  for (let i = l; i < r; i++) c[i] = s;
  return c;
}

export function segIndex(segs: Segment[], boundary: number): number {
  if (boundary <= segs[0].l) return 0;
  for (let i = 0; i < segs.length; i++) if (segs[i].l === boundary) return i;
  return segs.length;
}
