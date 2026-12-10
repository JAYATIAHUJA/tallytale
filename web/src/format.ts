import type { Mode, Range } from "./api";

export const n = (x: number | null | undefined) => (x === null || x === undefined ? "—" : x.toLocaleString("en-US"));
export const modeText = (m: Mode) => ({ exact: "exact", nearest5: "nearest 5", nearest10: "nearest 10", below: "fewer than" }[m]);
export function rangeText(r: Range): string {
  if (r.state === "unbounded") return `${n(r.lower)} or more · No upper limit from these reports`;
  if (r.state === "exact") return `exactly ${n(r.lower)}`;
  return `${n(r.lower)} – ${n(r.upper)}`;
}
export function countText(r: Range): string {
  if (r.count === null) return "unlimited possible values";
  return r.count === 1 ? "1 possible value" : `${n(r.count)} possible values`;
}
export const DECISION_LABEL: Record<string, string> = {
  ELIGIBLE: "Eligible under this demo rule",
  EXACT: "Hold: a reader can work out the exact value",
  ALREADY_EXPOSED: "Already revealed by earlier releases",
  BASELINE_NARROW: "Hold: already too narrow before this release",
  NARROW: "Hold: a reader can narrow it to too few values",
  UNBOUNDED: "Hold: no upper limit from these reports",
  INCOMPLETE: "Hold: history not declared complete",
  INCONSISTENT_HISTORY: "Contradiction in recorded history",
  INCONSISTENT_DRAFT: "Private draft contradicts history",
  INTERNAL_ERROR: "Proof could not be verified",
  INVALID: "Input does not match the contract",
  OUT_OF_SCOPE: "Row outside this case's scope",
};
export const isHold = (d: string) => d !== "ELIGIBLE";
export function binSpan(bins: string[], l: number, r: number): string {
  if (r - l === 1) return bins[l].replace(/_/g, " ");
  if (r - l === bins.length) return `all ${bins.length} bins`;
  return `${bins[l].replace(/_/g, " ")} → ${bins[r - 1].replace(/_/g, " ")}`;
}
export const pretty = (s: string) => s.replace(/_/g, " ");
export function newRequestId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && "randomUUID" in c) return "ui-" + c.randomUUID();
  return "ui-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
}
export function download(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
}
