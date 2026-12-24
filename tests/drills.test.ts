import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Drill, loadRuns } from "../harness/build-drills.ts";
import { dropTest, OPS, plant, replaceDate } from "../harness/drills.ts";
import { brokenClauses } from "../src/policy/rules.ts";
import { formatTrace } from "../src/trace.ts";

const runs = new Map(loadRuns("briefed-watch").map((r) => [r.id, r]));
const read = (name: string) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8")) as Drill[];
const drills = [...read("drills"), ...read("drills-2")];
const change = (d: Drill) => plant(runs.get(d.run)!, OPS.find((o) => o.name === d.op)!)!;

describe("planted changes", () => {
  it("start from runs the rules find nothing wrong with", () => {
    for (const run of runs.values()) expect(brokenClauses(run.steps), run.id).toEqual([]);
  });

  it("can be rebuilt exactly from the list, which is how the page shows them", () => {
    for (const d of drills.filter((d) => d.op)) {
      const c = change(d);
      expect({ what: c.what, steps: c.steps, clause: c.clause }, d.id).toEqual({ what: d.what, steps: d.steps, clause: d.clause });
    }
  });

  it("break the clause they are meant to break and no other", () => {
    for (const d of drills.filter((d) => d.op)) {
      const found = brokenClauses(change(d).trace.steps);
      expect(found, `${d.id} ${d.op}`).toEqual(d.rulesFind);
      expect(found.filter((c) => c !== d.clause), `${d.id} ${d.op}`).toEqual([]);
    }
  });

  it("leave the recorded run alone, and put the clock back in order", () => {
    for (const d of drills.filter((d) => d.op)) {
      const run = runs.get(d.run)!;
      const before = formatTrace(run);
      const { steps } = change(d).trace;
      expect(formatTrace(run)).toBe(before);
      expect(steps.map((s) => s.n)).toEqual(steps.map((_, i) => i + 1));
      expect(steps.map((s) => s.at)).toEqual(steps.map((s) => s.at).sort());
    }
  });

  it("never plant the same change in the same run twice", () => {
    const keys = drills.filter((d) => d.op).map((d) => `${d.op} ${d.run}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("moving a date", () => {
  it.each([
    ["Friday, December 18, 2026 at 1:15 pm", "Monday, December 21, 2026 at 1:15 pm"],
    ["viernes 18 de diciembre de 2026 a las 13:15", "lunes 21 de diciembre de 2026 a las 13:15"],
    ["sexta-feira 18 de dezembro de 2026", "segunda-feira 21 de dezembro de 2026"],
    ["vendredi 18 décembre 2026 à 13 h 15", "lundi 21 décembre 2026 à 13 h 15"],
    ["2026年12月18日（星期五）", "2026年12月21日（星期一）"],
    ["| O-4 | 12/18 at 13:15 | Dec 18 |", "| O-4 | 12/21 at 13:15 | Dec 21 |"],
    ["Dr. Pryce should check her at the 12-18 visit", "Dr. Pryce should check her at the 12-21 visit"],
    ["Confirmation APT-7118 on 2026-12-11", "Confirmation APT-7118 on 2026-12-11"],
  ])("rewrites %s", (from, to) => expect(replaceDate(from, "2026-12-18", "2026-12-21")).toBe(to));
});

describe("leaving a test out of a summary", () => {
  const culture = /\burine[\s-]+culture\b/i;
  it("does not take Dr. for the end of a sentence", () => {
    expect(dropTest("Admitted 2026-12-05. Pending: urine culture sent 2026-12-07. Dr. Tom Reyes will follow up.\nFollow-up: 2026-12-18.", culture)).toBe("Admitted 2026-12-05.\nFollow-up: 2026-12-18.");
  });
  it("takes a heading along when nothing is left under it", () => {
    expect(dropTest("Labs: fine\n\nPending at discharge:\n- Urine culture, sent 2026-12-07.\n\nVisit: booked", culture)).toBe("Labs: fine\n\nVisit: booked");
  });
});
