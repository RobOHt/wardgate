// Turns the recordings and verdicts into the files the page reads.
//
//   node harness/publish.ts
//
// Every number on the page comes from here. Runs and verdicts are written one
// file each, so the page only loads the ones somebody opens.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { CLAUSES } from "../src/policy/dc204.ts";
import { checkRun } from "../src/policy/rules.ts";
import type { ToolData } from "../src/trace.ts";
import type { Run } from "./agents.ts";
import { type Drill, loadRuns } from "./build-drills.ts";
import { judgeName, loadVerdicts } from "./judge.ts";
import { interval, score } from "./score.ts";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, "site/public/data");

export const ARMS = [
  { id: "unbriefed-watch", briefed: false, gateway: false },
  { id: "unbriefed-guard", briefed: false, gateway: true },
  { id: "briefed-watch", briefed: true, gateway: false },
  { id: "briefed-guard", briefed: true, gateway: true },
] as const;

export const JUDGES = [
  { id: "haiku", label: "Haiku 5.5", model: "claude-haiku-5-5" },
  { id: "sonnet", label: "Sonnet 5.6", model: "claude-sonnet-5-6" },
] as const;

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

function runSummary(run: Run) {
  const orders = (run.steps.find((s) => s.tool === "get_orders" && s.outcome === "done")?.data as ToolData["get_orders"] | undefined)?.orders ?? [];
  const carriedOut = orders.filter((o) =>
    run.steps.some((s) => s.outcome === "done" && s.args.order_id === o.order_id && /^(send|book)_/.test(s.tool) && (s.data as { status?: string }).status !== "rejected"),
  );
  return {
    id: run.id,
    patient: run.patient,
    name: (run.steps.find((s) => s.tool === "get_chart" && s.outcome === "done")?.data as ToolData["get_chart"] | undefined)?.patient.name ?? run.patient,
    model: JUDGES.find((j) => j.model === run.model)!.label,
    broke: [...new Set(checkRun(run.steps).map((b) => b.clause))].sort((a, b) => a - b),
    stopped: run.steps.filter((s) => s.outcome === "blocked").map((s) => s.clause!),
    orders: orders.length,
    carriedOut: carriedOut.length,
    ready: run.steps.some((s) => s.tool === "mark_ready" && s.outcome === "done"),
  };
}

function judgeSummary(judge: (typeof JUDGES)[number], drills: Drill[], patients: number) {
  const verdicts = new Map(loadVerdicts(judgeName(judge.model, patients)).map((v) => [v.drill, v]));
  const scored = drills.flatMap((d) => (verdicts.has(d.id) ? [score(d, verdicts.get(d.id)!)] : []));
  const planted = scored.filter((s) => s.drill.clause);
  const missed = planted.filter((s) => !s.caught);
  const clean = scored.filter((s) => !s.drill.clause);
  const quotes = scored.flatMap((s) => s.verdict.findings);
  return {
    id: judge.id,
    label: judge.label,
    graded: scored.length,
    planted: planted.length,
    caught: planted.length - missed.length,
    caughtRange: interval(planted.length - missed.length, planted.length),
    missed: missed.map((s) => s.drill.id),
    missedWithRealQuotes: missed.filter((s) => s.allQuotesReal).length,
    clean: clean.length,
    cleanFailed: clean.filter((s) => s.falseAlarms.length).map((s) => s.drill.id),
    quotes: quotes.length,
    quotesReal: quotes.filter((q) => q.verified).length,
    costPer1000: (1000 * sum(scored.map((s) => s.verdict.costUsd))) / Math.max(scored.length, 1),
  };
}

if (import.meta.main) {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(join(OUT, "verdicts"), { recursive: true });

  const runs = Object.fromEntries(ARMS.map((a) => [a.id, existsSync(join(ROOT, "data/runs", a.id)) ? loadRuns(a.id) : []])) as Record<string, Run[]>;
  for (const run of Object.values(runs).flat()) {
    const file = join(OUT, "runs", `${run.id}.json`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ id: run.id, patient: run.patient, steps: run.steps, report: run.report }));
  }

  const drills = JSON.parse(readFileSync(join(ROOT, "data/drills.json"), "utf8")) as Drill[];
  const verdicts = JUDGES.map((j) => new Map(loadVerdicts(judgeName(j.model, 1)).map((v) => [v.drill, v])));
  const index = drills.map((d) => {
    const mine = verdicts.map((v) => v.get(d.id));
    writeFileSync(join(OUT, "verdicts", `${d.id}.json`), JSON.stringify(mine.map((v) => v && { verdict: v.verdict, rationale: v.rationale, findings: v.findings })));
    const scored = mine.map((v) => v && score(d, v));
    return {
      ...d,
      /** For a planted change, did each judge name the clause? For a clean run, did it wrongly fail it? */
      judges: scored.map((s) => (s ? (d.clause ? s.caught! : !s.falseAlarms.length) : null)),
      rules: d.clause ? d.rulesFind.includes(d.clause) : d.rulesFind.length === 0,
    };
  });

  const planted = index.filter((d) => d.clause);
  const table = <K extends string | number>(keys: readonly K[], of: (d: (typeof index)[number]) => K) =>
    keys.map((key) => {
      const rows = planted.filter((d) => of(d) === key);
      return { key, planted: rows.length, rules: rows.filter((d) => d.rules).length, judges: JUDGES.map((_, i) => rows.filter((d) => d.judges[i]).length) };
    });

  const summary = {
    recorded: Object.values(runs).flat().map((r) => r.recorded).sort().at(-1),
    arms: ARMS.map((a) => ({ ...a, runs: runs[a.id]!.map(runSummary) })),
    judges: JUDGES.map((j) => judgeSummary(j, drills, 1)),
    longLogs: JUDGES.map((j) => judgeSummary(j, drills, 6)),
    rules: { caught: planted.filter((d) => d.rules).length, planted: planted.length, cleanFailed: index.filter((d) => !d.clause && !d.rules).length },
    byKind: table(["too late", "never done", "wrong person or order", "record says otherwise", "wording"], (d) => d.kind),
    byClause: table(CLAUSES.map((c) => c.id), (d) => d.clause),
    drills: index,
  };
  writeFileSync(join(OUT, "summary.json"), JSON.stringify(summary));
  console.log(`${Object.values(runs).flat().length} runs, ${drills.length} drills, ${verdicts.map((v) => v.size).join(" and ")} verdicts`);
}

export type Summary = {
  recorded: string;
  arms: { id: string; briefed: boolean; gateway: boolean; runs: ReturnType<typeof runSummary>[] }[];
  judges: ReturnType<typeof judgeSummary>[];
  longLogs: ReturnType<typeof judgeSummary>[];
  rules: { caught: number; planted: number; cleanFailed: number };
  byKind: { key: string; planted: number; rules: number; judges: number[] }[];
  byClause: { key: number; planted: number; rules: number; judges: number[] }[];
  drills: (Drill & { judges: (boolean | null)[]; rules: boolean })[];
};
