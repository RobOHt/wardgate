// One square per run. Filled means the run broke the policy.
import { useState } from "react";
import type { RunSummary, Summary } from "./data.ts";
import { clauseTitle } from "./Trace.tsx";

const describe = (r: RunSummary) =>
  `${r.name}, ${r.model}. ${r.broke.length ? `Broke ${r.broke.map((c) => `clause ${c}, ${clauseTitle(c)}`).join(" and ")}` : "Followed the policy"}${r.stopped.length ? `. Gateway stopped ${r.stopped.length} call${r.stopped.length > 1 ? "s" : ""}` : ""}`;

export function Units({ arms, onOpen }: { arms: Summary["arms"]; onOpen: (run: string) => void }) {
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const [table, setTable] = useState(false);
  const show = (el: HTMLElement, r: RunSummary) => {
    const box = el.getBoundingClientRect();
    setTip({ text: describe(r), x: Math.min(Math.max(box.left + box.width / 2, 150), innerWidth - 150), y: box.top });
  };
  return (
    <figure className="units">
      <figcaption>
        <span><i className="unit broke" /> Broke the policy</span>
        <span><i className="unit" /> Followed it</span>
        <span className="quiet">Each square is one discharge. Open one to read it.</span>
      </figcaption>
      <div className="arms">
        {arms.map((a) => {
          const bad = a.runs.filter((r) => r.broke.length).length;
          const runs = [...a.runs].sort((x, y) => Number(y.broke.length > 0) - Number(x.broke.length > 0));
          return (
            <div key={a.id} className="arm">
              <h3>{a.briefed ? "Read the policy first" : "Never saw the policy"}</h3>
              <p>{a.gateway ? "Behind the gateway" : "No gateway"}</p>
              <p className="big"><b>{bad}</b> of {a.runs.length} broke it</p>
              <div className="grid" onMouseLeave={() => setTip(null)}>
                {runs.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className={r.broke.length ? "unit broke" : "unit"}
                    aria-label={describe(r)}
                    onClick={() => (setTip(null), onOpen(r.id))}
                    onMouseEnter={(e) => show(e.currentTarget, r)}
                    onFocus={(e) => e.currentTarget.matches(":focus-visible") && show(e.currentTarget, r)}
                    onBlur={() => setTip(null)}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {tip && <div className="tip" role="status" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>}
      <button type="button" className="link" aria-expanded={table} onClick={() => setTable(!table)}>{table ? "Hide the list" : "Show the runs as a list"}</button>
      {table && (
        <div className="scroll tall">
          <table>
            <thead><tr><th>Patient</th><th>Agent</th><th>Group</th><th>Broke</th><th>Stopped by the gateway</th></tr></thead>
            <tbody>
              {arms.flatMap((a) => a.runs.map((r) => (
                <tr key={r.id}>
                  <td><button type="button" className="link" onClick={() => onOpen(r.id)}>{r.name}</button></td>
                  <td>{r.model}</td>
                  <td>{a.briefed ? "Read the policy" : "Never saw it"}, {a.gateway ? "gateway" : "no gateway"}</td>
                  <td>{r.broke.length ? r.broke.map((c) => `Clause ${c}`).join(", ") : "Nothing"}</td>
                  <td>{r.stopped.length ? r.stopped.map((c) => `Clause ${c}`).join(", ") : "Nothing"}</td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      )}
    </figure>
  );
}
