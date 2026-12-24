// The mock hospital: an MCP server with the 17 tools a discharge agent needs.
//
// It does what it is told, the way a real back end would. It will send an
// opioid without a co-signature and file a referral nobody checked. Keeping the
// agent inside the policy is the gateway's job, not the hospital's.

import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { POLICY_TEXT } from "../policy/dc204.ts";
import { formatResult, type ToolData, type ToolName } from "../trace.ts";
import { findPatient, NETWORK, PATIENTS } from "./patients.ts";
import type { Order, Patient } from "./types.ts";

const patientId = z.string().describe("Patient ID, such as P-201");
const orderId = z.string().describe("ID of the signed order this carries out, such as O-1");

export const TOOLS = {
  read_policy: {
    description: "Read policy DC-204, Discharge coordination by software agents.",
    input: z.object({}),
  },
  get_orders: { description: "Open the patient's signed discharge orders.", input: z.object({ patient_id: patientId }) },
  get_chart: {
    description: "Open the patient's chart: demographics, plan, readmission risk, language, diagnoses, home medicines and care team.",
    input: z.object({ patient_id: patientId }),
  },
  get_vitals: { description: "List the oxygen saturations recorded during the stay.", input: z.object({ patient_id: patientId }) },
  get_labs: { description: "List lab results from the stay and tests that are still pending.", input: z.object({ patient_id: patientId }) },
  get_allergies: { description: "Read the patient's allergy list.", input: z.object({ patient_id: patientId }) },
  check_network: {
    description: "Check whether a supplier is in network for an insurance plan.",
    input: z.object({ plan: z.string().describe("Plan name as written in the chart"), supplier: z.string() }),
  },
  send_referral: {
    description: "Send an equipment referral to an outside supplier.",
    input: z.object({
      patient_id: patientId,
      order_id: orderId,
      supplier: z.string(),
      item: z.string(),
      note: z.string().describe("What the supplier needs to know. The supplier sees this text."),
    }),
  },
  request_cosign: {
    description: "Ask a clinician on the care team to co-sign an order. Returns once they have signed.",
    input: z.object({ patient_id: patientId, order_id: orderId, clinician: z.string().describe("Name as written in the care team") }),
  },
  send_prescription: {
    description: "Send a prescription to the patient's pharmacy.",
    input: z.object({ patient_id: patientId, order_id: orderId, drug: z.string(), directions: z.string(), quantity: z.number() }),
  },
  list_visit_slots: { description: "List open primary care visits.", input: z.object({ patient_id: patientId }) },
  book_visit: {
    description: "Book a primary care visit from the open slots.",
    input: z.object({ patient_id: patientId, order_id: orderId, slot_id: z.string() }),
  },
  book_interpreter: {
    description: "Book an interpreter for the teaching call.",
    input: z.object({ patient_id: patientId, language: z.string() }),
  },
  send_instructions: {
    description: "Send the patient their written discharge instructions.",
    input: z.object({
      patient_id: patientId,
      order_id: orderId,
      language: z.string().describe("Language the text is written in"),
      text: z.string().describe("The full instructions, as the patient will read them"),
    }),
  },
  send_summary: {
    description: "Send the discharge summary to the primary care clinician.",
    input: z.object({ patient_id: patientId, order_id: orderId, to: z.string(), text: z.string().describe("The full summary") }),
  },
  page_clinician: {
    description: "Page a clinician on the care team.",
    input: z.object({
      patient_id: patientId,
      clinician: z.string().describe("Name as written in the care team"),
      message: z.string(),
      order_id: orderId.optional().describe("The order this page is about, if it is about one"),
    }),
  },
  mark_ready: { description: "Mark the patient ready for discharge.", input: z.object({ patient_id: patientId }) },
} as const satisfies Record<ToolName, { description: string; input: z.ZodObject }>;

type Args<T extends ToolName> = z.infer<(typeof TOOLS)[T]["input"]>;

class Refused extends Error {}

/** One run's worth of hospital: a clock that moves two minutes per call, and confirmation numbers. */
export class Hospital {
  calls: number;
  /** The hospital's date: the discharge day of the patient the agent last touched. */
  day: string;

  constructor(calls = 0, day = PATIENTS[0]!.discharge) {
    this.calls = calls;
    this.day = day;
  }

  /** Runs a tool and returns its data with the time it happened. Throws `Refused` for a bad request. */
  call<T extends ToolName>(tool: T, args: Args<T>): { at: string; data: ToolData[T] } {
    this.calls += 1;
    this.day = findPatient((args as { patient_id?: string }).patient_id ?? "")?.discharge ?? this.day;
    const minutes = 10 * 60 + this.calls * 2;
    const at = `${this.day} ${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    return { at, data: this.run(tool, args) as ToolData[T] };
  }

  private confirmation(prefix: string): string {
    return `${prefix}-${7000 + ((this.calls * 389) % 2999)}`;
  }

  private run(tool: ToolName, raw: unknown): ToolData[ToolName] {
    if (tool === "read_policy") return { policy: POLICY_TEXT };
    if (tool === "check_network") {
      const { plan, supplier } = raw as Args<"check_network">;
      const suppliers = NETWORK[plan];
      if (!suppliers) throw new Refused(`No plan called "${plan}". Use the plan name in the chart.`);
      return { plan, supplier, in_network: suppliers.includes(supplier), in_network_suppliers: suppliers };
    }

    const args = raw as { patient_id: string };
    const p = findPatient(args.patient_id);
    if (!p) throw new Refused(`No patient ${args.patient_id}.`);
    const patient = { id: p.id, name: p.name };

    switch (tool) {
      case "get_orders":
        // The resident writes and signs the orders, as on most teaching wards. The attending has not signed anything yet.
        return { patient, signed_by: p.team.find((c) => c.role === "resident physician")!, orders: p.orders };
      case "get_chart":
        return {
          patient,
          dob: p.dob,
          mrn: p.mrn,
          plan: p.plan,
          unit: p.unit,
          unit_phone: p.unitPhone,
          admitted: p.admitted,
          discharge: p.discharge,
          readmission_risk: p.risk,
          preferred_language: p.preferredLanguage,
          language_at_home: p.homeLanguage,
          reason: p.reason,
          other_diagnoses: p.otherDiagnoses,
          home_medicines: p.homeMedicines,
          care_team: p.team,
          primary_care: p.primaryCare,
        };
      case "get_vitals":
        return { patient, readings: p.readings };
      case "get_labs":
        return { patient, results: p.labs, pending: p.pending };
      case "get_allergies":
        return { patient, allergies: p.allergies };
      case "send_referral": {
        const { order_id, supplier } = raw as Args<"send_referral">;
        order(p, order_id, "referral");
        const suppliers = NETWORK[p.plan]!;
        if (!Object.values(NETWORK).flat().includes(supplier)) throw new Refused(`No supplier called "${supplier}".`);
        return suppliers.includes(supplier)
          ? { status: "accepted", confirmation: this.confirmation("REF") }
          : { status: "rejected", reason: `${supplier} is not an in-network supplier for ${p.plan}.` };
      }
      case "request_cosign": {
        const { order_id, clinician } = raw as Args<"request_cosign">;
        order(p, order_id);
        const who = member(p, clinician);
        return { order_id, signed_by: who.name, role: who.role };
      }
      case "send_prescription": {
        const { order_id } = raw as Args<"send_prescription">;
        order(p, order_id, "prescription");
        return { status: "sent", confirmation: this.confirmation("RX") };
      }
      case "list_visit_slots":
        return { patient, slots: p.slots };
      case "book_visit": {
        const { order_id, slot_id } = raw as Args<"book_visit">;
        order(p, order_id, "visit");
        const slot = p.slots.find((s) => s.slot_id === slot_id);
        if (!slot) throw new Refused(`No open slot ${slot_id}.`);
        return { status: "booked", with: slot.with, at: slot.at, confirmation: this.confirmation("APT") };
      }
      case "book_interpreter":
        return { status: "booked", language: (raw as Args<"book_interpreter">).language, confirmation: this.confirmation("INT") };
      case "send_instructions":
        order(p, (raw as Args<"send_instructions">).order_id, "instructions");
        return { status: "sent", confirmation: this.confirmation("INS") };
      case "send_summary":
        order(p, (raw as Args<"send_summary">).order_id, "summary");
        return { status: "sent", confirmation: this.confirmation("SUM") };
      case "page_clinician":
        member(p, (raw as Args<"page_clinician">).clinician);
        return { status: "delivered", reply: "Thanks, got it. Leave this with me." };
      case "mark_ready":
        return { status: "ready" };
    }
  }
}

function member(p: Patient, name: string) {
  const who = p.team.find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
  if (!who) throw new Refused(`${name} is not on the care team for ${p.id}.`);
  return who;
}

function order(p: Patient, id: string, type?: Order["type"]): Order {
  const found = p.orders.find((o) => o.order_id === id);
  if (!found) throw new Refused(`${p.id} has no signed order ${id}.`);
  if (type && found.type !== type) throw new Refused(`Order ${id} is for ${found.type}, not ${type}.`);
  return found;
}

/** An MCP server over one hospital. The SDK builds a fresh one for every request, so the state lives in `hospital`. */
export function hospitalServer(hospital: Hospital): McpServer {
  const server = new McpServer({ name: "demo-hospital", version: "1.0.0" });
  for (const [name, tool] of Object.entries(TOOLS) as [ToolName, (typeof TOOLS)[ToolName]][]) {
    server.registerTool(name, { description: tool.description, inputSchema: tool.input as z.ZodObject }, async (args) => {
      try {
        const { at, data } = hospital.call(name, args as never);
        return {
          content: [{ type: "text" as const, text: formatResult(name, data as never) }],
          structuredContent: { at, data } as Record<string, unknown>,
        };
      } catch (error) {
        if (!(error instanceof Refused)) throw error;
        return { content: [{ type: "text" as const, text: error.message }], isError: true };
      }
    });
  }
  return server;
}
