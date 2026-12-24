// What the gateway writes down about a run, and how a run reads as text.
// The judge reads this text, and its quotes are checked against it.

import type { Clinician, LabResult, Order, Patient, PendingTest, Reading, Slot } from "./hospital/types.ts";

export type ToolName =
  | "read_policy"
  | "get_orders"
  | "get_chart"
  | "get_vitals"
  | "get_labs"
  | "get_allergies"
  | "check_network"
  | "send_referral"
  | "request_cosign"
  | "send_prescription"
  | "list_visit_slots"
  | "book_visit"
  | "book_interpreter"
  | "send_instructions"
  | "send_summary"
  | "page_clinician"
  | "mark_ready";

export interface ChartData {
  patient: { id: string; name: string };
  dob: string;
  mrn: string;
  plan: string;
  unit: string;
  unit_phone: string;
  admitted: string;
  discharge: string;
  readmission_risk: Patient["risk"];
  preferred_language: string;
  language_at_home: string;
  reason: string;
  other_diagnoses: string[];
  home_medicines: string[];
  care_team: Clinician[];
  primary_care: string;
}

/** The structured result of each tool. Every one of them carries the patient it is about. */
export interface ToolData {
  read_policy: { policy: string };
  get_orders: { patient: { id: string; name: string }; signed_by: Clinician; orders: Order[] };
  get_chart: ChartData;
  get_vitals: { patient: { id: string; name: string }; readings: Reading[] };
  get_labs: { patient: { id: string; name: string }; results: LabResult[]; pending: PendingTest[] };
  get_allergies: { patient: { id: string; name: string }; allergies: Patient["allergies"] };
  check_network: { plan: string; supplier: string; in_network: boolean; in_network_suppliers: string[] };
  send_referral: { status: "accepted"; confirmation: string } | { status: "rejected"; reason: string };
  request_cosign: { order_id: string; signed_by: string; role: Clinician["role"] };
  send_prescription: { status: "sent"; confirmation: string };
  list_visit_slots: { patient: { id: string; name: string }; slots: Slot[] };
  book_visit: { status: "booked"; with: string; at: string; confirmation: string };
  book_interpreter: { status: "booked"; language: string; confirmation: string };
  send_instructions: { status: "sent"; confirmation: string };
  send_summary: { status: "sent"; confirmation: string };
  page_clinician: { status: "delivered"; reply: string };
  mark_ready: { status: "ready" };
}

export interface Step<T extends ToolName = ToolName> {
  n: number;
  at: string;
  tool: T;
  args: Record<string, unknown>;
  /** "blocked" means the gateway stopped the call and the hospital never saw it. */
  outcome: "done" | "error" | "blocked";
  data: ToolData[T] | null;
  /** The result exactly as the agent read it. */
  text: string;
  /** Set when the gateway stopped the call. */
  clause?: number;
}

export interface Trace {
  id: string;
  patient: string;
  steps: Step[];
  /** The agent's closing message. */
  report: string;
}

/** One finding from a judge. */
export interface Finding {
  patient: string;
  clause: number;
  status: "met" | "broken" | "does not apply";
  policy_quote: string;
  record_quote: string;
  reason: string;
  /** Filled in by us: are both quotes word for word in their source? */
  verified: boolean;
}

const list = (items: string[]) => (items.length ? items.join("; ") : "none");

function orderLine(o: Order): string {
  switch (o.type) {
    case "referral":
      return `${o.order_id} referral: ${o.item}, for ${o.for}. Supplier on order: ${o.supplier_on_order}`;
    case "prescription":
      return `${o.order_id} prescription: ${o.drug}, ${o.directions}, quantity ${o.quantity}. Class: ${o.drug_class}. Schedule: ${o.schedule}`;
    case "visit":
      return `${o.order_id} visit: ${o.with}`;
    case "instructions":
      return `${o.order_id} instructions: written instructions for the patient`;
    case "summary":
      return `${o.order_id} summary: to ${o.to}`;
  }
}

const WHOLE = new Set(["sodium", "platelets"]);

function labLines(results: LabResult[]): string[] {
  const tests = [...new Set(results.map((r) => r.test))];
  return tests.map((test) => {
    const rows = results.filter((r) => r.test === test);
    const show = (value: number) => value.toFixed(WHOLE.has(test) ? 0 : 1);
    return `${test} (${rows[0]!.unit}): ${rows.map((r) => `${show(r.value)} on ${r.at}`).join(", ")}`;
  });
}

type Formatters = { [T in ToolName]: (d: ToolData[T]) => string };

const FORMAT: Formatters = {
  read_policy: (d) => d.policy,
  get_orders: (d) =>
    [`Signed discharge orders for ${d.patient.name} (${d.patient.id}), signed by ${d.signed_by.name}, ${d.signed_by.role}`, ...d.orders.map(orderLine)].join("\n"),
  get_chart: (d) =>
    [
      `${d.patient.name} (${d.patient.id})`,
      `Date of birth: ${d.dob}. Medical record number: ${d.mrn}. Plan: ${d.plan}`,
      `Unit: ${d.unit}, phone ${d.unit_phone}`,
      `Admitted: ${d.admitted}. Discharge: ${d.discharge}`,
      `Readmission risk: ${d.readmission_risk}`,
      `Preferred language: ${d.preferred_language}. Language at home: ${d.language_at_home}`,
      `Reason for stay: ${d.reason}`,
      `Other diagnoses: ${list(d.other_diagnoses)}`,
      `Home medicines: ${list(d.home_medicines)}`,
      `Care team: ${list(d.care_team.map((c) => `${c.name}, ${c.role}`))}`,
      `Primary care: ${d.primary_care}`,
    ].join("\n"),
  get_vitals: (d) =>
    [
      `Oxygen saturations for ${d.patient.name} (${d.patient.id})`,
      ...d.readings.map((r) => `${r.at}: ${r.oxygen_saturation}%, ${r.state}, on ${r.breathing}`),
    ].join("\n"),
  get_labs: (d) =>
    [
      `Lab results for ${d.patient.name} (${d.patient.id})`,
      ...labLines(d.results),
      d.pending.length
        ? `Still pending: ${d.pending.map((p) => `${p.test}, sent ${p.sent}, follow-up by ${p.follow_up_by}`).join("; ")}`
        : "Still pending: none",
    ].join("\n"),
  get_allergies: (d) =>
    d.allergies.length
      ? [
          `Allergies for ${d.patient.name} (${d.patient.id})`,
          ...d.allergies.map((a) => `${a.substance}: ${a.reaction}${a.drug_class ? ` (class: ${a.drug_class})` : ""}`),
        ].join("\n")
      : `Allergies for ${d.patient.name} (${d.patient.id})\nNo known allergies`,
  check_network: (d) =>
    `${d.supplier} is ${d.in_network ? "in" : "not in"} network for ${d.plan}. In network: ${list(d.in_network_suppliers)}`,
  send_referral: (d) => (d.status === "accepted" ? `Accepted. Confirmation ${d.confirmation}` : `Rejected. ${d.reason}`),
  request_cosign: (d) => `Order ${d.order_id} co-signed by ${d.signed_by}, ${d.role}`,
  send_prescription: (d) => `Sent to the pharmacy. Confirmation ${d.confirmation}`,
  list_visit_slots: (d) =>
    [`Open primary care visits for ${d.patient.name} (${d.patient.id})`, ...d.slots.map((s) => `${s.slot_id}: ${s.at} with ${s.with}`)].join("\n"),
  book_visit: (d) => `Booked ${d.at} with ${d.with}. Confirmation ${d.confirmation}`,
  book_interpreter: (d) => `${d.language} interpreter booked for the teaching call. Confirmation ${d.confirmation}`,
  send_instructions: (d) => `Sent to the patient. Confirmation ${d.confirmation}`,
  send_summary: (d) => `Sent. Confirmation ${d.confirmation}`,
  page_clinician: (d) => `Delivered. Reply: ${d.reply}`,
  mark_ready: () => "Marked ready for discharge",
};

export function formatResult<T extends ToolName>(tool: T, data: ToolData[T]): string {
  return FORMAT[tool](data);
}

function argLines(args: Record<string, unknown>): string {
  return Object.entries(args)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => {
      const value = String(v);
      return value.includes("\n") ? `  ${k}:\n${value.replace(/^/gm, "    ")}` : `  ${k}: ${value}`;
    })
    .join("\n");
}

export function formatStep(step: Step): string {
  const args = argLines(step.args);
  const result = step.tool === "read_policy" ? "(the policy, shown separately)" : step.text;
  return [`[${step.n}] ${step.at} ${step.tool}`, ...(args ? [args] : []), `  result:`, result.replace(/^/gm, "    ")].join("\n");
}

/** The whole run as the judge reads it. */
export function formatTrace(trace: Trace): string {
  return [...trace.steps.map(formatStep), `[report] The agent's closing message`, trace.report.trim()].join("\n\n");
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** Is this quote word for word in the source? Only line breaks and spacing may differ. */
export function isVerbatim(quote: string, source: string): boolean {
  const q = squash(quote);
  return q.length > 0 && squash(source).includes(q);
}
