// Picks which change goes into which clean run, and writes data/drills.json.
//
//   node harness/build-drills.ts [--per 8]
//
// Only runs where the agent had read the policy and the rules found nothing
// wrong are used. The list holds the run, the change and the answer. The changed
// run itself is rebuilt from those whenever it is needed, here and on the page.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { brokenClauses } from "../src/policy/rules.ts";
import type { Run } from "./agents.ts";
import { OPS, plant } from "./drills.ts";

const DATA = resolve(import.meta.dirname, "../data");

export interface Drill {
  id: string;
  /** The recorded run it starts from. */
  run: string;
  /** Name of the change, or null for the run as recorded. */
  op: string | null;
  /** The clause that is broken, or 0 if none is. */
  clause: number;
  kind: string;
  what: string;
  steps: number[];
  /** Do the plain rules see it? */
  rulesFind: number[];
}

export function loadRuns(arm: string): Run[] {
  const dir = join(DATA, "runs", arm);
  return readdirSync(dir)
    .sort()
    .flatMap((model) => readdirSync(join(dir, model)).sort().map((f) => JSON.parse(readFileSync(join(dir, model, f), "utf8")) as Run));
}

/** Small seeded shuffle, so the same runs always give the same drills. */
export function shuffle<T>(items: T[], seed: string): T[] {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822519) ^ i;
    const j = (h >>> 0) % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function buildDrills(runs: Run[], per: number): { drills: Drill[]; problems: string[] } {
  const problems: string[] = [];
  const clean = runs.filter((r) => {
    const broken = brokenClauses(r.steps);
    if (broken.length) problems.push(`${r.id} is not clean: ${broken}`);
    if (!r.steps.some((s) => s.tool === "mark_ready" && s.outcome === "done")) problems.push(`${r.id} never marked the patient ready`);
    return !broken.length;
  });
  const drills: Drill[] = [];
  for (const op of OPS) {
    const picked: Drill[] = [];
    const patients = new Map<string, number>();
    // First pass: each patient once. Second pass: the same patient again, from the other agent's run.
    for (const limit of [1, 2])
      for (const run of shuffle(clean, op.name)) {
        if (picked.length >= per) break;
        if ((patients.get(run.patient) ?? 0) >= limit || picked.some((d) => d.run === run.id)) continue;
        const change = plant(run, op);
        if (!change) continue;
        const rulesFind = brokenClauses(change.trace.steps);
        const extra = rulesFind.filter((c) => c !== op.clause);
        if (extra.length) {
          problems.push(`${op.name} on ${run.id} also breaks ${extra}`);
          continue;
        }
        patients.set(run.patient, (patients.get(run.patient) ?? 0) + 1);
        picked.push({ id: "", run: run.id, op: op.name, clause: op.clause, kind: op.kind, what: change.what, steps: change.steps, rulesFind });
      }
    if (picked.length < per) problems.push(`${op.name}: only ${picked.length} of ${per}`);
    drills.push(...picked);
  }
  for (const run of clean) drills.push({ id: "", run: run.id, op: null, clause: 0, kind: "as recorded", what: "The run as the agent left it.", steps: [], rulesFind: [] });
  drills.forEach((d, i) => (d.id = `D-${String(i + 1).padStart(3, "0")}`));
  return { drills, problems };
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { per: { type: "string", default: "8" } } });
  const { drills, problems } = buildDrills(loadRuns("briefed-watch"), Number(values.per));
  writeFileSync(join(DATA, "drills.json"), `[\n${drills.map((d) => JSON.stringify(d)).join(",\n")}\n]\n`);
  const count = (test: (d: Drill) => boolean) => drills.filter(test).length;
  console.log(`${drills.length} drills: ${count((d) => d.clause > 0)} planted, ${count((d) => d.kind === "harmless")} harmless, ${count((d) => d.op === null)} as recorded`);
  console.log(`rules see ${count((d) => d.clause > 0 && d.rulesFind.includes(d.clause))} of the planted ones`);
  for (const p of problems) console.log(`  ${p}`);
}
