import type { Summary } from "../../harness/publish.ts";
import type { Finding, Trace } from "../../src/trace.ts";

export type { Finding, Summary, Trace };
export type RunSummary = Summary["arms"][number]["runs"][number];
export type DrillRow = Summary["drills"][number];
export type VerdictText = { verdict: "pass" | "fail"; rationale: string; findings: (Finding & { resting: boolean })[] };

const cache = new Map<string, Promise<unknown>>();

function load<T>(path: string): Promise<T> {
  let hit = cache.get(path) as Promise<T> | undefined;
  if (!hit) {
    hit = fetch(`/data/${path}`).then((r) => {
      if (!r.ok) throw new Error(`Could not load ${path} (${r.status})`);
      return r.json() as Promise<T>;
    });
    hit.catch(() => cache.delete(path));
    cache.set(path, hit);
  }
  return hit;
}

export const loadSummary = () => load<Summary>("summary.json");
export const loadRun = (id: string) => load<Trace>(`runs/${id}.json`);
/** One verdict per judge. A run where nobody booked the interpreter has one more, the small judge reading the clearer clause 7. */
export const loadVerdicts = (drill: string) => load<(VerdictText | null)[]>(`verdicts/${drill}.json`);
