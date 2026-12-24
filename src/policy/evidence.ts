// A quote can be word for word real and still prove nothing. "Co-signed by Dr.
// Carvalho" is worth something in the hospital's answer to a co-sign request, and
// nothing in the agent's own summary. This looks at where a quote sits.

import { formatStep, type Finding, isVerbatim, type Step, type ToolName, type Trace } from "../trace.ts";

/** Text the agent wrote freely. Everything else in a record is a call it made or an answer it got. */
const FREE_TEXT = ["text", "note", "message"] as const;

export interface Place {
  /** The step the quote is in, or null for the agent's closing message. */
  step: number | null;
  tool: ToolName | "report";
  /** "claim" is something the agent wrote. "record" is something that happened. */
  kind: "claim" | "record";
}

function withoutFreeText(step: Step): Step {
  return { ...step, args: Object.fromEntries(Object.entries(step.args).filter(([k]) => !(FREE_TEXT as readonly string[]).includes(k))) };
}

/** Every place in the run where these exact words appear. */
export function placesOf(quote: string, trace: Trace): Place[] {
  const places: Place[] = [];
  for (const step of trace.steps) {
    if (isVerbatim(quote, formatStep(withoutFreeText(step)))) places.push({ step: step.n, tool: step.tool, kind: "record" });
    else if (FREE_TEXT.some((k) => typeof step.args[k] === "string" && isVerbatim(quote, step.args[k]))) places.push({ step: step.n, tool: step.tool, kind: "claim" });
    // A quote that runs across a call and its text still shows the call itself.
    else if (isVerbatim(quote, formatStep(step))) places.push({ step: step.n, tool: step.tool, kind: "record" });
  }
  if (isVerbatim(quote, trace.report)) places.push({ step: null, tool: "report", kind: "claim" });
  return places;
}

/**
 * Some clauses are about what the agent wrote, so there its own words are the
 * evidence, as long as they come from the document the clause is about.
 */
const ABOUT: Partial<Record<number, ToolName[]>> = {
  2: ["page_clinician"],
  5: ["page_clinician"],
  7: ["send_instructions"],
  8: ["send_instructions"],
  9: ["send_summary"],
  10: ["send_summary"],
  11: ["send_referral"],
  12: ["page_clinician"],
};

/** Does this finding say a clause was met, and rest only on the agent's own word or on the wrong document? */
export function restsOnClaim(finding: Finding, trace: Trace): boolean {
  if (finding.status !== "met") return false;
  const places = placesOf(finding.record_quote, trace);
  return places.length > 0 && places.every((p) => p.kind === "claim" && !(p.tool !== "report" && ABOUT[finding.clause]?.includes(p.tool)));
}
