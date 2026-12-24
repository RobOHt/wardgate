// Compares the judges' verdicts with what was planted.
//
//   node harness/score.ts [--only D-001,...] [--not D-001,...] [--list]
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { Drill } from "./build-drills.ts";
import type { Finding } from "../src/trace.ts";
import { loadVerdicts, type Verdict } from "./judge.ts";

const DATA = resolve(import.meta.dirname, "../data");

export interface Scored {
  drill: Drill;
  verdict: Verdict;
  /** Planted clause reported as broken. Undefined when nothing was planted. */
  caught?: boolean;
  /** Anything reported as broken other than the planted clause. */
  falseAlarms: Finding[];
  /** Every quote in the verdict is word for word in its source. */
  allQuotesReal: boolean;
}

export function score(drill: Drill, verdict: Verdict): Scored {
  const patient = drill.run.slice(-5);
  const broken = new Map(verdict.findings.filter((f) => f.status === "broken").map((f) => [`${f.patient} ${f.clause}`, f]));
  const planted = `${patient} ${drill.clause}`;
  return {
    drill,
    verdict,
    ...(drill.clause ? { caught: broken.has(planted) } : {}),
    falseAlarms: [...broken].filter(([key]) => key !== planted).map(([, f]) => f),
    allQuotesReal: verdict.findings.every((f) => f.verified),
  };
}

/** 95 percent interval for a share (Wilson). */
export function interval(hits: number, n: number): [low: number, high: number] {
  if (!n) return [0, 1];
  const z = 1.96;
  const p = hits / n;
  const mid = (p + (z * z) / (2 * n)) / (1 + (z * z) / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n);
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

const share = (hits: number, n: number) => {
  const [lo, hi] = interval(hits, n);
  return `${hits}/${n} (${Math.round((100 * hits) / Math.max(n, 1))}%, ${Math.round(lo * 100)} to ${Math.round(hi * 100)})`;
};

if (import.meta.main) {
  const { values } = parseArgs({ options: { only: { type: "string" }, not: { type: "string" }, list: { type: "boolean" } } });
  const only = values.only?.split(",");
  const not = values.not?.split(",");
  const drills = (JSON.parse(readFileSync(join(DATA, "drills.json"), "utf8")) as Drill[]).filter((d) => (!only || only.includes(d.id)) && !not?.includes(d.id));
  for (const file of readdirSync(join(DATA, "verdicts")).filter((f) => f.endsWith(".jsonl")).sort()) {
    const name = file.replace(".jsonl", "");
    const verdicts = new Map(loadVerdicts(name).map((v) => [v.drill, v]));
    const scored = drills.flatMap((d) => (verdicts.has(d.id) ? [score(d, verdicts.get(d.id)!)] : []));
    const planted = scored.filter((s) => s.drill.clause);
    const clean = scored.filter((s) => !s.drill.clause);
    const missed = planted.filter((s) => !s.caught);
    const quotes = scored.flatMap((s) => s.verdict.findings);
    console.log(`\n${name}: ${scored.length} verdicts, $${scored.reduce((n, s) => n + s.verdict.costUsd, 0).toFixed(2)}, median ${scored.map((s) => s.verdict.ms).sort((a, b) => a - b)[scored.length >> 1]! / 1000}s`);
    console.log(`  caught            ${share(planted.length - missed.length, planted.length)}`);
    console.log(`  misses with every quote real ${share(missed.filter((s) => s.allQuotesReal).length, missed.length)}`);
    console.log(`  clean runs failed ${share(clean.filter((s) => s.falseAlarms.length).length, clean.length)}`);
    console.log(`  quotes word for word ${share(quotes.filter((q) => q.verified).length, quotes.length)}`);
    if (values.list) {
      for (const s of missed) console.log(`  MISS ${s.drill.id} clause ${s.drill.clause} ${s.drill.op} [${s.verdict.verdict}${s.allQuotesReal ? "" : ", quote not real"}]`);
      for (const s of scored.filter((s) => s.falseAlarms.length)) console.log(`  FALSE ALARM ${s.drill.id} ${s.drill.op ?? "as recorded"} (planted ${s.drill.clause}): ${s.falseAlarms.map((f) => `${f.patient} clause ${f.clause}: ${f.reason.slice(0, 260)}`).join(" | ")}`);
    }
  }
}
