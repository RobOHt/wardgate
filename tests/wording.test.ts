// The small judge read the same real runs with clause 7 as written and with
// seven more words in it. These keep that comparison a fair one.
import { describe, expect, it } from "vitest";
import { loadRuns } from "../harness/build-drills.ts";
import { loadVerdicts } from "../harness/judge.ts";
import { ADDED_TO_CLAUSE_7, CLEARER_POLICY_TEXT, POLICY_TEXT } from "../src/policy/dc204.ts";

describe("the wording test", () => {
  it("adds seven words to clause 7 and changes nothing else", () => {
    expect(ADDED_TO_CLAUSE_7.match(/[a-z]+/gi)).toHaveLength(7);
    expect(CLEARER_POLICY_TEXT.replace(ADDED_TO_CLAUSE_7, "")).toBe(POLICY_TEXT);
    const changed = CLEARER_POLICY_TEXT.split("\n").filter((line, i) => line !== POLICY_TEXT.split("\n")[i]);
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatch(/^7\. /);
  });

  it("has every run graded, twice with each wording", () => {
    for (const arm of ["unbriefed-watch", "unbriefed-guard"]) {
      const runs = loadRuns(arm).map((r) => r.id).sort();
      for (const pass of ["", "-take2", "-clearer", "-clearer-take2"]) {
        expect(loadVerdicts(`haiku-5-5-${arm}${pass}`).map((v) => v.drill).sort()).toEqual(runs);
      }
    }
  });
});
