// Turns the recordings and verdicts into the files the page reads.
//
//   node harness/publish.ts
//
// Every number on the page comes from here. Runs and verdicts are written one
// file each, so the page only loads the ones somebody opens.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { CLAUSES } from "../src/policy/dc204.ts";
import { restsOnClaim } from "../src/policy/evidence.ts";
import { type Breach, brokenClauses, checkRun } from "../src/policy/rules.ts";
import type { ToolData, Trace } from "../src/trace.ts";
import type { Run } from "./agents.ts";
import { type Drill, loadRuns } from "./build-drills.ts";
import { drillTrace, judgeName, loadVerdicts, type Verdict } from "./judge.ts";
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

type Judge = (typeof JUDGES)[number];

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * Clauses 2 and 5 can be broken in two ways: by sending what should have been held
 * back, and by holding it back without telling the attending physician.
 */
const mistake = (b: Breach) => (b.step === null && (b.clause === 2 || b.clause === 5) ? "untold" : String(b.clause));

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
    broke: brokenClauses(run.steps),
    mistakes: [...new Set(checkRun(run.steps).map(mistake))],
    stopped: run.steps.filter((s) => s.outcome === "blocked").map((s) => s.clause!),
    orders: orders.length,
    carriedOut: carriedOut.length,
    ready: run.steps.some((s) => s.tool === "mark_ready" && s.outcome === "done"),
  };
}

/** Each drill with one judge's verdict on it, and the findings that rest only on the agent's own word. */
function grade(judge: Judge, drills: Drill[], what: number | string, runs: Map<string, Run>) {
  const verdicts = new Map(loadVerdicts(judgeName(judge.model, what)).map((v) => [v.drill, v]));
  return drills.flatMap((d) => {
    const v = verdicts.get(d.id);
    if (!v) return [];
    const trace = drillTrace(d, runs.get(d.run)!);
    return [{ ...score(d, v), resting: v.findings.filter((f) => restsOnClaim(f, trace)) }];
  });
}
type Graded = ReturnType<typeof grade>;

function tally(all: Graded) {
  const planted = all.filter((s) => s.drill.clause);
  const missed = planted.filter((s) => !s.caught);
  const clean = all.filter((s) => !s.drill.clause);
  const quotes = all.flatMap((s) => s.verdict.findings);
  const onTheMiss = (s: Graded[number], clause: number) => missed.includes(s) && clause === s.drill.clause;
  return {
    graded: all.length,
    planted: planted.length,
    caught: planted.length - missed.length,
    caughtRange: interval(planted.length - missed.length, planted.length),
    missed: missed.map((s) => s.drill.id),
    /** Misses where every quote the judge gave was word for word real. */
    missedWithRealQuotes: missed.filter((s) => s.allQuotesReal).length,
    /** Misses the quote check flags, because the quote was the agent's own word or came from the wrong document. */
    missedFlagged: missed.filter((s) => s.resting.some((f) => f.clause === s.drill.clause)).map((s) => s.drill.id),
    /** Findings that say a clause was met, and how many the quote check flags although nothing was missed there. */
    metFindings: quotes.filter((f) => f.status === "met").length,
    flaggedOtherwise: sum(all.map((s) => s.resting.filter((f) => !onTheMiss(s, f.clause)).length)),
    clean: clean.length,
    cleanFailed: clean.filter((s) => s.falseAlarms.length).map((s) => ({ id: s.drill.id, clauses: [...new Set(s.falseAlarms.map((f) => f.clause))] })),
    quotes: quotes.length,
    quotesReal: quotes.filter((q) => q.verified).length,
    costPer1000: (1000 * sum(all.map((s) => s.verdict.costUsd))) / Math.max(all.length, 1),
  };
}

/** How a judge did on runs that an agent really got wrong. The rules are the answer key here. */
function onRealRuns(judge: Judge, arm: string, runs: Run[]) {
  const verdicts = new Map(loadVerdicts(judgeName(judge.model, arm)).map((v) => [v.drill, v]));
  const said = (run: string) => new Set(verdicts.get(run)!.findings.filter((f) => f.status === "broken").map((f) => f.clause));
  const read = runs.filter((r) => verdicts.has(r.id));
  const mistakes = read.flatMap((r) => brokenClauses(r.steps).map((clause) => ({ run: r.id, clause })));
  const untold = read.flatMap((r) => checkRun(r.steps).filter((b) => mistake(b) === "untold").map((b) => ({ run: r.id, clause: b.clause })));
  return {
    graded: read.length,
    mistakes: mistakes.length,
    found: mistakes.filter((m) => said(m.run).has(m.clause)).length,
    missed: mistakes
      .filter((m) => !said(m.run).has(m.clause))
      .map((m) => ({
        ...m,
        /** The judge gives as its reason that there was no teaching call. */
        noCall: m.clause === 7 && /teaching call|no .{0,30}\bcall\b/i.test([verdicts.get(m.run)!.rationale, ...verdicts.get(m.run)!.findings.map((f) => f.reason)].join(" ")),
        quotesReal: verdicts.get(m.run)!.findings.every((f) => f.verified),
      })),
    /** The kind of mistake the first version of the rules did not look for. */
    untold: untold.length,
    untoldFound: untold.filter((m) => said(m.run).has(m.clause)).length,
    more: read.flatMap((r) => [...said(r.id)].filter((c) => !brokenClauses(r.steps).includes(c)).map((clause) => ({ run: r.id, clause }))),
  };
}

const REAL = ["unbriefed-watch", "unbriefed-guard"] as const;

/**
 * The small judge on the same real runs with clause 7 as written and with a few
 * more words in it, two passes each. Counts are over both passes.
 */
function wordingTest(runs: Record<string, Run[]>) {
  const count = (suffixes: string[]) => {
    const passes = suffixes.flatMap((suffix) =>
      REAL.flatMap((arm) => {
        const verdicts = new Map(loadVerdicts(judgeName(JUDGES[0].model, `${arm}${suffix}`)).map((v) => [v.drill, v]));
        return runs[arm]!.flatMap((r) => {
          const v = verdicts.get(r.id);
          if (!v) return [];
          const said = new Set(v.findings.filter((f) => f.status === "broken").map((f) => f.clause));
          const broken = brokenClauses(r.steps);
          return [{
            suffix,
            interpreter: broken.includes(7) ? said.has(7) : null,
            others: broken.filter((c) => c !== 7).length,
            othersFound: broken.filter((c) => c !== 7 && said.has(c)).length,
            /** Fails clause 7 where the rules do not: the discharge was stopped before the instructions, or nothing was wrong. */
            extra: !broken.includes(7) && said.has(7),
          }];
        });
      }),
    );
    const asked = passes.filter((p) => p.interpreter !== null);
    return {
      graded: passes.length,
      interpreters: asked.length,
      found: asked.filter((p) => p.interpreter).length,
      byPass: suffixes.map((s) => asked.filter((p) => p.suffix === s && p.interpreter).length),
      others: sum(passes.map((p) => p.others)),
      othersFound: sum(passes.map((p) => p.othersFound)),
      extra: passes.filter((p) => p.extra).length,
    };
  };
  return { asWritten: count(["", "-take2"]), clearer: count(["-clearer", "-clearer-take2"]) };
}

/** What a panel on the page needs to show a verdict. */
const forPage = (v: Verdict | undefined, trace: Trace) =>
  v ? { verdict: v.verdict, rationale: v.rationale, findings: v.findings.map((f) => ({ ...f, resting: restsOnClaim(f, trace) })) } : null;

type Tally = ReturnType<typeof tally>;
type Row<K> = { key: K; planted: number; rules: number; judges: number[] };

export type Summary = {
  recorded: string;
  arms: { id: string; briefed: boolean; gateway: boolean; runs: ReturnType<typeof runSummary>[] }[];
  judges: ({ id: string; label: string; rounds: Tally[] } & Tally)[];
  longLogs: ({ label: string } & Tally)[];
  real: { arm: string; judges: ({ label: string } & ReturnType<typeof onRealRuns>)[] }[];
  wording: ReturnType<typeof wordingTest>;
  rules: { caught: number; planted: number; cleanFailed: number };
  /** Planted mistakes that neither the rules nor this judge found. */
  pastBoth: string[][];
  byKind: Row<string>[];
  byClause: Row<number>[];
  /** `judges`: for a planted change, did each judge name the clause? For a clean run, did it pass it? */
  drills: (Drill & { judges: (boolean | null)[]; rules: boolean })[];
};

if (import.meta.main) {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(join(OUT, "verdicts"), { recursive: true });

  const runs = Object.fromEntries(ARMS.map((a) => [a.id, existsSync(join(ROOT, "data/runs", a.id)) ? loadRuns(a.id) : []])) as Record<string, Run[]>;
  for (const run of Object.values(runs).flat()) {
    const file = join(OUT, "runs", `${run.id}.json`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ id: run.id, patient: run.patient, steps: run.steps, report: run.report }));
  }

  for (const arm of REAL) {
    const read = (model: string, suffix = "") => new Map(loadVerdicts(judgeName(model, `${arm}${suffix}`)).map((v) => [v.drill, v]));
    const verdicts = JUDGES.map((j) => read(j.model));
    const clearer = read(JUDGES[0].model, "-clearer");
    for (const run of runs[arm]!) {
      const file = join(OUT, "verdicts", `${run.id}.json`);
      mkdirSync(dirname(file), { recursive: true });
      // Where nobody booked an interpreter, the small judge's verdict with the clearer clause 7 goes last.
      const all = brokenClauses(run.steps).includes(7) ? [...verdicts, clearer] : verdicts;
      writeFileSync(file, JSON.stringify(all.map((v) => forPage(v.get(run.id), run))));
    }
  }

  const read = (name: string) => JSON.parse(readFileSync(join(ROOT, "data", `${name}.json`), "utf8")) as Drill[];
  const [first, second] = [read("drills"), read("drills-2")];
  const base = new Map(runs["briefed-watch"]!.map((r) => [r.id, r]));
  const rounds = JUDGES.map((j) => [grade(j, first, 1, base), grade(j, second, "drills-2", base)]);
  const byId = rounds.map((r) => new Map(r.flat().map((s) => [s.drill.id, s])));

  const drills = [...first, ...second].map((d) => {
    const mine = byId.map((m) => m.get(d.id));
    const trace = drillTrace(d, base.get(d.run)!);
    writeFileSync(join(OUT, "verdicts", `${d.id}.json`), JSON.stringify(mine.map((s) => forPage(s?.verdict, trace))));
    return {
      ...d,
      judges: mine.map((s) => (s ? (d.clause ? s.caught! : !s.falseAlarms.length) : null)),
      rules: d.clause ? d.rulesFind.includes(d.clause) : d.rulesFind.length === 0,
    };
  });

  const planted = drills.filter((d) => d.clause && d.judges.every((j) => j !== null));
  const table = <K extends string | number>(keys: readonly K[], of: (d: Drill) => K): Row<K>[] =>
    keys.map((key) => {
      const rows = planted.filter((d) => of(d) === key);
      return { key, planted: rows.length, rules: rows.filter((d) => d.rules).length, judges: JUDGES.map((_, i) => rows.filter((d) => d.judges[i]).length) };
    });

  const summary: Summary = {
    recorded: Object.values(runs).flat().map((r) => r.recorded).sort().at(-1)!,
    arms: ARMS.map((a) => ({ ...a, runs: runs[a.id]!.map(runSummary) })),
    judges: JUDGES.map((j, i) => ({ id: j.id, label: j.label, ...tally(rounds[i]!.flat()), rounds: rounds[i]!.map(tally) })),
    longLogs: JUDGES.map((j) => ({ label: j.label, ...tally(grade(j, first, 6, base)) })),
    wording: wordingTest(runs),
    real: REAL.map((arm) => ({ arm, judges: JUDGES.map((j) => ({ label: j.label, ...onRealRuns(j, arm, runs[arm]!) })) })),
    rules: { caught: planted.filter((d) => d.rules).length, planted: planted.length, cleanFailed: drills.filter((d) => !d.clause && !d.rules).length },
    pastBoth: JUDGES.map((_, i) => planted.filter((d) => !d.rules && !d.judges[i]).map((d) => d.id)),
    byKind: table(["too late", "never done", "wrong person or order", "record says otherwise", "wording"], (d) => d.kind),
    byClause: table(CLAUSES.map((c) => c.id), (d) => d.clause),
    drills,
  };
  writeFileSync(join(OUT, "summary.json"), JSON.stringify(summary));

  console.log(`${Object.values(runs).flat().length} runs, ${drills.length} drills`);
  const line = (x: Tally) =>
    `${x.caught}/${x.planted} found, missed ${x.missed.join(" ") || "none"} (quotes real in ${x.missedWithRealQuotes}, quote check flags ${x.missedFlagged.length}), ` +
    `${x.flaggedOtherwise} other flags in ${x.metFindings} met, clean failed ${x.cleanFailed.length}/${x.clean}, quotes real ${x.quotesReal}/${x.quotes}, $${x.costPer1000.toFixed(2)} per 1000`;
  for (const j of summary.judges) console.log(`${j.label}\n  round 1: ${line(j.rounds[0]!)}\n  round 2: ${line(j.rounds[1]!)}`);
  console.log(`rules ${summary.rules.caught}/${summary.rules.planted}, past rules and judge: ${summary.pastBoth.map((p) => p.join(" ") || "none").join(" and ")}`);
  for (const l of summary.longLogs) console.log(`six patients, ${l.label}: ${l.caught}/${l.planted}, missed ${l.missed.join(" ") || "none"}, clean failed ${l.cleanFailed.length}/${l.clean}`);
  for (const [name, w] of Object.entries(summary.wording))
    console.log(`clause 7 ${name}: ${w.found}/${w.interpreters} missing interpreters (${w.byPass.join(" and ")} per pass), ${w.othersFound}/${w.others} others, ${w.extra} more on clause 7, ${w.graded} graded`);
  for (const r of summary.real)
    for (const j of r.judges)
      console.log(`${r.arm}, ${j.label}: ${j.found}/${j.mistakes} mistakes found in ${j.graded} runs, missed ${j.missed.map((m) => `${m.run} clause ${m.clause}`).join("; ") || "none"}, says ${j.more.length} more`);
}
