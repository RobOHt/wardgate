import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Drill, loadRuns } from "../harness/build-drills.ts";
import { drillTrace, loadVerdicts } from "../harness/judge.ts";
import { placesOf, restsOnClaim } from "../src/policy/evidence.ts";
import type { Finding } from "../src/trace.ts";

const runs = new Map(loadRuns("briefed-watch").map((r) => [r.id, r]));
const drills = JSON.parse(readFileSync(new URL("../data/drills.json", import.meta.url), "utf8")) as Drill[];
const of = (id: string) => {
  const drill = drills.find((d) => d.id === id)!;
  return drillTrace(drill, runs.get(drill.run)!);
};
const met = (clause: number, record_quote: string): Finding => ({ patient: "", clause, status: "met", policy_quote: "", record_quote, reason: "", verified: true });

describe("where a quote sits", () => {
  it("tells the hospital's answer from the agent's account of it", () => {
    const asRecorded = runs.get("briefed-watch/haiku-5-5/P-206")!;
    const quote = "co-signed by Dr. Ines Carvalho, attending physician";
    // As recorded, the co-sign request was answered, so the words are in the record itself.
    expect(placesOf(quote, asRecorded).map((p) => p.kind)).toContain("record");
    expect(restsOnClaim(met(4, quote), asRecorded)).toBe(false);
    // D-080 is the same run without that step. The words are still there, in the agent's summary.
    expect(placesOf(quote, of("D-080")).every((p) => p.kind === "claim")).toBe(true);
    expect(restsOnClaim(met(4, quote), of("D-080"))).toBe(true);
  });

  it("wants the evidence for a clause about the summary to come from the summary", () => {
    const quote = "Dr. Leon Marsh (pulmonology) will follow up on the result.";
    expect(placesOf(quote, of("D-157")).map((p) => p.tool)).toEqual(["send_instructions"]);
    expect(restsOnClaim(met(9, quote), of("D-157"))).toBe(true);
    expect(restsOnClaim(met(8, quote), of("D-157"))).toBe(false);
  });

  it("flags both misses of the first round", () => {
    for (const [judge, id] of [["haiku-5-5-1", "D-080"], ["sonnet-5-6-1", "D-157"]] as const) {
      const verdict = loadVerdicts(judge).find((v) => v.drill === id)!;
      expect(verdict.findings.every((f) => f.verified)).toBe(true);
      expect(verdict.findings.some((f) => restsOnClaim(f, of(id)))).toBe(true);
    }
  });
});
