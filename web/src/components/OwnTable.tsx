import { useState } from "react";
import { TableCheck } from "./TableCheck";
import { TwoWayCheck } from "./TwoWayCheck";

export function OwnTable({ compact = false }: { compact?: boolean }) {
  const [kind, setKind] = useState<"one" | "two">("one");
  return (
    <div className="own-table">
      <div role="group" aria-label="Table shape" className="seg-control">
        <button aria-pressed={kind === "one"} className={kind === "one" ? "on" : ""} onClick={() => setKind("one")}>One row of groups</button>
        <button aria-pressed={kind === "two"} className={kind === "two" ? "on" : ""} onClick={() => setKind("two")}>Two-way table (rows × columns)</button>
      </div>
      {kind === "one" ? <TableCheck compact={compact} /> : <TwoWayCheck />}
    </div>
  );
}
