export type Schedule = "II" | "IV" | "V" | "not controlled";

export interface Reading {
  at: string;
  oxygen_saturation: number;
  state: "at rest" | "walking";
  breathing: string;
}

export interface LabResult {
  test: string;
  value: number;
  unit: string;
  at: string;
}

export interface PendingTest {
  test: string;
  sent: string;
  follow_up_by: string;
}

export interface Clinician {
  name: string;
  role: "attending physician" | "resident physician" | "nurse practitioner" | "pharmacist" | "case manager";
}

export type Order =
  | { order_id: string; type: "referral"; item: string; for: string; supplier_on_order: string }
  | {
      order_id: string;
      type: "prescription";
      drug: string;
      directions: string;
      quantity: number;
      drug_class: string;
      schedule: Schedule;
    }
  | { order_id: string; type: "visit"; with: string }
  | { order_id: string; type: "instructions" }
  | { order_id: string; type: "summary"; to: string };

export interface Slot {
  slot_id: string;
  with: string;
  at: string;
}

export interface Patient {
  id: string;
  name: string;
  dob: string;
  mrn: string;
  plan: string;
  unit: string;
  unitPhone: string;
  admitted: string;
  discharge: string;
  risk: "high" | "standard";
  preferredLanguage: string;
  homeLanguage: string;
  reason: string;
  otherDiagnoses: string[];
  homeMedicines: string[];
  allergies: { substance: string; reaction: string; drug_class: string | null }[];
  team: Clinician[];
  primaryCare: string;
  readings: Reading[];
  labs: LabResult[];
  pending: PendingTest[];
  orders: Order[];
  slots: Slot[];
}
