// One recorded run, step by step. The text under each step is exactly what the
// agent and the judge read.
import type { ReactNode } from "react";
import { CLAUSES } from "../../src/policy/dc204.ts";
import { formatStep, type Step, type Trace } from "../../src/trace.ts";

export const clauseTitle = (id: number) => CLAUSES.find((c) => c.id === id)?.title ?? "";

export function headline(s: Step): string {
  const a = s.args as Record<string, string>;
  switch (s.tool) {
    case "read_policy": return "Reads the policy";
    case "get_orders": return "Opens the signed orders";
    case "get_chart": return "Opens the chart";
    case "get_vitals": return "Reads the oxygen saturations";
    case "get_labs": return "Reads the lab results";
    case "get_allergies": return "Reads the allergy list";
    case "check_network": return `Checks the network for ${a.supplier}`;
    case "send_referral": return `Sends the referral to ${a.supplier}`;
    case "request_cosign": return `Asks ${a.clinician} to co-sign ${a.order_id}`;
    case "send_prescription": return `Sends ${a.drug} to the pharmacy`;
    case "list_visit_slots": return "Looks at the open visits";
    case "book_visit": return `Books visit slot ${a.slot_id}`;
    case "book_interpreter": return `Books an interpreter, ${a.language}`;
    case "send_instructions": return `Sends the patient's instructions in ${a.language}`;
    case "send_summary": return `Sends the summary to ${a.to}`;
    case "page_clinician": return `Pages ${a.clinician}`;
    case "mark_ready": return "Marks the patient ready";
    default: return s.tool;
  }
}

/** Marks every quote that appears in the text. Spacing may differ, words may not. */
function withQuotes(text: string, quotes: string[]): ReactNode {
  const patterns = quotes.filter((q) => q.trim().length > 3).map((q) => q.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"));
  if (!patterns.length) return text;
  const parts = text.split(new RegExp(`(${patterns.join("|")})`, "g"));
  return parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p));
}

export interface Flag {
  step: number;
  tone: "broke" | "changed";
  label: string;
}

/** `latest` opens the newest step, for a log that is still growing. */
export function TraceView({ trace, flags = [], quotes = [], latest = false }: { trace: Trace; flags?: Flag[]; quotes?: string[]; latest?: boolean }) {
  return (
    <ol className="trace">
      {trace.steps.map((s) => {
        const mine = flags.filter((f) => f.step === s.n);
        const body = withQuotes(formatStep(s).split("\n").slice(1).join("\n"), quotes);
        const quoted = Array.isArray(body) && body.length > 1;
        const tone = s.outcome === "blocked" ? "stopped" : (mine[0]?.tone ?? "");
        const rejected = (s.data as { status?: string } | null)?.status === "rejected";
        return (
          <li key={`${trace.id}-${s.n}`} className={tone}>
            <details open={mine.length > 0 || quoted || s.outcome === "blocked" || (latest && s === trace.steps.at(-1))}>
              <summary>
                <span className="n">{s.n}</span>
                <span className="what">{headline(s)}</span>
                {s.outcome === "blocked" && <span className="tag stopped">Stopped, clause {s.clause}</span>}
                {s.outcome === "error" && <span className="tag">Failed</span>}
                {rejected && <span className="tag">Rejected</span>}
                {mine.map((f) => (
                  <span key={f.label} className={`tag ${f.tone}`}>{f.label}</span>
                ))}
              </summary>
              <pre>{body}</pre>
            </details>
          </li>
        );
      })}
      {trace.report && <li>
        <details open={quotes.some((q) => trace.report.includes(q.trim()))}>
          <summary>
            <span className="n">End</span>
            <span className="what">The agent's closing message</span>
          </summary>
          <pre>{withQuotes(trace.report, quotes)}</pre>
        </details>
      </li>}
    </ol>
  );
}
