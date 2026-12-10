import type { Range, Term } from "../api";
import { n, pretty } from "../format";

const MAX_DOTS = 50;

// One dot per value a reader cannot rule out, so "1 left" versus "10 left" is visible at a glance.
export function PossibleDots({ range, floor, unit }: { range: Range; floor: number; unit: string }) {
  const count = range.count;
  const tone = count === 1 ? "revealed" : count !== null && count < floor ? "narrow" : "open";
  const shown = count === null ? MAX_DOTS : Math.min(count, MAX_DOTS);
  const more = count === null ? null : count - shown;
  const head = count === 1
    ? `Only 1 value fits. A reader knows it is exactly ${n(range.lower)} ${pretty(unit)}.`
    : count === null
      ? `No upper limit: a reader cannot cap this count from these numbers.`
      : count < floor
        ? `Only ${n(count)} values fit (${n(range.lower)} to ${n(range.upper)}). The rule needs at least ${floor}.`
        : `${n(count)} values still fit (${n(range.lower)} to ${n(range.upper)}). The rule needs at least ${floor}.`;
  return (
    <figure className={`dots dots-${tone}`} aria-label={head}>
      <div className="dots-row" aria-hidden="true">
        {Array.from({ length: shown }, (_, i) => <span key={i} className={`dot ${i < floor ? "in-floor" : ""}`} />)}
        {more !== null && more > 0 && <span className="dots-more">+{n(more)} more</span>}
        {count === null && <span className="dots-more">… no limit</span>}
      </div>
      <figcaption>{head}</figcaption>
    </figure>
  );
}

// The proof as one line of school arithmetic: the signed steps add up to the limit.
export function Equation({ terms, bound, exact }: { terms: Term[]; bound: number; exact: boolean }) {
  // Additions first reads like ordinary subtraction (82 − 41 − 38); the sum is order-independent.
  const steps = terms.filter((t) => t.kind !== "nonneg" && t.weight !== 0).sort((a, b) => Number(b.weight > 0) - Number(a.weight > 0));
  if (!steps.length) return null;
  return (
    <p className="equation">
      <span className="eq-label">{exact ? "How a reader works it out:" : "Most it can be:"}</span>{" "}
      {steps.map((t, i) => (
        <span key={t.edge_id} className="eq-term">
          {i === 0 ? (t.weight < 0 ? "− " : "") : t.weight < 0 ? " − " : " + "}
          <strong>{n(Math.abs(t.weight))}</strong> <span className="eq-src">({pretty(t.src)}{t.mode && t.mode !== "exact" ? `, ${t.weight < 0 ? "at least" : "at most"}` : ""})</span>
        </span>
      ))}
      <span className="eq-total"> = <strong>{n(bound)}</strong></span>
    </p>
  );
}
