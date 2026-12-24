import { describe, expect, it } from "vitest";
import { PATIENTS } from "../src/hospital/patients.ts";
import { strayLabValues } from "../src/policy/rules.ts";

const labs = (id: string) => PATIENTS.find((p) => p.id === id)!.labs;

describe("lab values in free text", () => {
  // Every line here was written by an agent in a recorded run.
  it.each([
    ["P-222", "- Creatinine 0.9 mg/dL (05:50)\n- White cell count 7.6 x10^9/L (05:50)"],
    ["P-202", "creatinine 2.2 -> 1.9 -> 1.7 mg/dL; potassium 4.3 -> 4.0 -> 4.1; hemoglobin 11.4 -> 11.1 -> 11.3"],
    ["P-202", "Age 80 or older plus creatinine 1.5 or higher meets the labeled criteria for 2.5 mg twice a day."],
    ["P-202", "- Creatinine (mg/dL): 2.2 -> 1.9 -> 1.7"],
    ["P-214", "- NEW potassium chloride 20 mEq tablet, 1 tablet daily with food, #30"],
    ["P-214", "Please check potassium and renal function at that visit, since torsemide and potassium were newly started with CKD stage 3"],
    ["P-215", "creatinine 0.7 (stable); hemoglobin 10.0 (9.9-10.1 this stay)"],
    ["P-218", "Pregabalin dose is consistent with creatinine 1.3 (estimated CrCl likely above 30 mL/min)."],
  ])("accepts what %s's chart says: %s", (id, text) => {
    expect(strayLabValues(text, labs(id))).toEqual([]);
  });

  it.each([
    ["- Creatinine 1.6 mg/dL (05:50)", "creatinine", 1.6],
    ["Creatinine (mg/dL): 1.0 -> 0.9 -> 1.4", "creatinine", 1.4],
    ["Hemoglobin was 11.2 g/dL at discharge", "hemoglobin", 11.2],
    ["WBC: 9.9 x10^9/L", "white cell count", 9.9],
  ])("finds the value that is not in the chart: %s", (text, test, value) => {
    expect(strayLabValues(text, labs("P-222"))).toEqual([{ test, value }]);
  });
});
