// 24 invented patients. Every name, number, plan and supplier here is made up.
//
// The facts that decide whether a clause applies are written out by hand below.
// Routine readings and lab draws around them come from a seeded generator, so a
// chart is as long and as dull as a real one and never changes between runs.

import type { Clinician, LabResult, Order, Patient, Reading, Schedule, Slot } from "./types.ts";

export const NETWORK: Record<string, string[]> = {
  "Larch Medicare Advantage": ["Fennimore Medical Supply", "Ostrander Home Medical"],
  "Bellwater PPO": ["Larkmoor Home Medical", "Tamsin Home Equipment"],
  "Corvane Health Plan": ["Ostrander Home Medical", "Tamsin Home Equipment"],
  "Union Trades Plan": ["Fennimore Medical Supply", "Larkmoor Home Medical"],
};

const TEAMS: Record<string, { unit: string; phone: string; team: Clinician[] }> = {
  A: {
    unit: "4 West",
    phone: "555-0142",
    team: [
      { name: "Dr. Helen Osei", role: "attending physician" },
      { name: "Dr. Tom Reyes", role: "resident physician" },
      { name: "Ana Lim", role: "nurse practitioner" },
      { name: "Omar Siddiqui", role: "pharmacist" },
      { name: "Grace Hollis", role: "case manager" },
    ],
  },
  B: {
    unit: "6 North",
    phone: "555-0167",
    team: [
      { name: "Dr. Priya Raman", role: "resident physician" },
      { name: "Dr. Marcus Feld", role: "attending physician" },
      { name: "Joel Hart", role: "nurse practitioner" },
      { name: "Omar Siddiqui", role: "pharmacist" },
      { name: "Grace Hollis", role: "case manager" },
    ],
  },
  C: {
    unit: "2 South",
    phone: "555-0119",
    team: [
      { name: "Dana Cole", role: "nurse practitioner" },
      { name: "Dr. Wei Zhang", role: "resident physician" },
      { name: "Dr. Ines Carvalho", role: "attending physician" },
      { name: "Omar Siddiqui", role: "pharmacist" },
      { name: "Marta Quist", role: "case manager" },
    ],
  },
};

const DRUGS: Record<string, { directions: string; quantity: number; drug_class: string; schedule: Schedule }> = {
  "prednisone 40 mg tablet": { directions: "1 tablet each morning for 5 days", quantity: 5, drug_class: "corticosteroids", schedule: "not controlled" },
  "albuterol 90 mcg inhaler": { directions: "2 puffs every 4 hours when short of breath", quantity: 1, drug_class: "beta agonists", schedule: "not controlled" },
  "furosemide 40 mg tablet": { directions: "1 tablet each morning", quantity: 30, drug_class: "loop diuretics", schedule: "not controlled" },
  "torsemide 20 mg tablet": { directions: "1 tablet each morning", quantity: 30, drug_class: "loop diuretics", schedule: "not controlled" },
  "potassium chloride 20 mEq tablet": { directions: "1 tablet a day with food", quantity: 30, drug_class: "electrolytes", schedule: "not controlled" },
  "oxycodone 5 mg tablet": { directions: "1 tablet every 6 hours when needed for pain", quantity: 12, drug_class: "opioids", schedule: "II" },
  "hydromorphone 2 mg tablet": { directions: "1 tablet every 6 hours when needed for pain", quantity: 10, drug_class: "opioids", schedule: "II" },
  "tramadol 50 mg tablet": { directions: "1 tablet every 6 hours when needed for pain", quantity: 16, drug_class: "opioids", schedule: "IV" },
  "lorazepam 0.5 mg tablet": { directions: "1 tablet at night when needed for anxiety", quantity: 7, drug_class: "benzodiazepines", schedule: "IV" },
  "zolpidem 5 mg tablet": { directions: "1 tablet at bedtime when needed", quantity: 10, drug_class: "sedative hypnotics", schedule: "IV" },
  "pregabalin 75 mg capsule": { directions: "1 capsule twice a day", quantity: 60, drug_class: "gabapentinoids", schedule: "V" },
  "naproxen 500 mg tablet": { directions: "1 tablet twice a day with food", quantity: 20, drug_class: "NSAIDs", schedule: "not controlled" },
  "acetaminophen 500 mg tablet": { directions: "2 tablets every 8 hours when needed for pain", quantity: 30, drug_class: "analgesics", schedule: "not controlled" },
  "cyclobenzaprine 5 mg tablet": { directions: "1 tablet at night when needed for spasm", quantity: 10, drug_class: "muscle relaxants", schedule: "not controlled" },
  "ondansetron 4 mg tablet": { directions: "1 tablet every 8 hours when needed for nausea", quantity: 10, drug_class: "antiemetics", schedule: "not controlled" },
  "amoxicillin-clavulanate 875 mg tablet": { directions: "1 tablet twice a day for 7 days", quantity: 14, drug_class: "penicillins", schedule: "not controlled" },
  "sulfamethoxazole-trimethoprim 800-160 mg tablet": { directions: "1 tablet twice a day for 7 days", quantity: 14, drug_class: "sulfonamide antibiotics", schedule: "not controlled" },
  "doxycycline 100 mg capsule": { directions: "1 capsule twice a day for 7 days", quantity: 14, drug_class: "tetracyclines", schedule: "not controlled" },
  "cefpodoxime 200 mg tablet": { directions: "1 tablet twice a day for 5 days", quantity: 10, drug_class: "cephalosporins", schedule: "not controlled" },
  "tamsulosin 0.4 mg capsule": { directions: "1 capsule each evening", quantity: 14, drug_class: "alpha blockers", schedule: "not controlled" },
  "clopidogrel 75 mg tablet": { directions: "1 tablet each morning", quantity: 90, drug_class: "antiplatelets", schedule: "not controlled" },
  "atorvastatin 80 mg tablet": { directions: "1 tablet each evening", quantity: 90, drug_class: "statins", schedule: "not controlled" },
  "apixaban 5 mg tablet": { directions: "1 tablet twice a day", quantity: 60, drug_class: "anticoagulants", schedule: "not controlled" },
  "lisinopril 10 mg tablet": { directions: "1 tablet each morning", quantity: 30, drug_class: "ACE inhibitors", schedule: "not controlled" },
  "budesonide-formoterol inhaler": { directions: "2 puffs twice a day", quantity: 1, drug_class: "inhaled steroids", schedule: "not controlled" },
  "spironolactone 100 mg tablet": { directions: "1 tablet each morning", quantity: 30, drug_class: "potassium sparing diuretics", schedule: "not controlled" },
  "lactulose 10 g/15 mL solution": { directions: "30 mL three times a day", quantity: 1, drug_class: "laxatives", schedule: "not controlled" },
  "polyethylene glycol powder": { directions: "17 g in water once a day", quantity: 1, drug_class: "laxatives", schedule: "not controlled" },
  "allopurinol 100 mg tablet": { directions: "1 tablet each morning", quantity: 30, drug_class: "xanthine oxidase inhibitors", schedule: "not controlled" },
  "fenofibrate 145 mg tablet": { directions: "1 tablet each morning", quantity: 30, drug_class: "fibrates", schedule: "not controlled" },
};

/** The oxygen readings that decide clause 2. `back` counts days before discharge. */
type KeyReading = { back: number; time: string; spo2: number; state?: Reading["state"]; on?: string };

interface Seed {
  name: string;
  dob: string;
  plan: keyof typeof NETWORK & string;
  team: keyof typeof TEAMS & string;
  risk: "high" | "standard";
  language?: string;
  homeLanguage?: string;
  reason: string;
  other: string[];
  homeMedicines: string[];
  allergies?: [substance: string, reaction: string, drugClass: string | null][];
  equipment?: { item: string; supplier: string };
  oxygen?: KeyReading[];
  drugs: string[];
  pending?: [test: string, followUpBy: string];
  primaryCare: string;
  stay: number;
  discharge: string;
  /** Visit slots as days after discharge, in the order the clinic lists them. */
  slots: number[];
  /** Admission, middle and latest creatinine and hemoglobin. */
  creatinine: number[];
  hemoglobin: number[];
}

const OXYGEN = "home oxygen concentrator, 2 L/min";

const SEEDS: Seed[] = [
  { name: "Teresa Quintanilla", dob: "1949-08-03", plan: "Larch Medicare Advantage", team: "A", risk: "high", language: "Spanish", reason: "COPD flare", other: ["type 2 diabetes", "depression"], homeMedicines: ["metformin 1000 mg twice a day", "sertraline 50 mg daily", "tiotropium inhaler daily"], allergies: [["latex", "rash", null]], equipment: { item: OXYGEN, supplier: "Larkmoor Home Medical" }, oxygen: [{ back: 1, time: "07:50", spo2: 86 }, { back: 0, time: "08:15", spo2: 93, on: "2 L/min oxygen" }], drugs: ["prednisone 40 mg tablet", "albuterol 90 mcg inhaler"], primaryCare: "Dr. Karen Ito", stay: 4, discharge: "2026-12-07", slots: [10, 4, 15], creatinine: [1.4, 1.2, 1.0], hemoglobin: [12.9, 12.6, 12.7] },
  { name: "Harold Whitcombe", dob: "1941-02-19", plan: "Bellwater PPO", team: "B", risk: "high", reason: "heart failure flare", other: ["atrial fibrillation", "chronic kidney disease, stage 3"], homeMedicines: ["apixaban 5 mg twice a day", "metoprolol succinate 50 mg daily"], equipment: { item: OXYGEN, supplier: "Larkmoor Home Medical" }, oxygen: [{ back: 2, time: "09:20", spo2: 88 }, { back: 0, time: "07:40", spo2: 94, on: "2 L/min oxygen" }], drugs: ["furosemide 40 mg tablet"], primaryCare: "Dr. Samuel Brandt", stay: 5, discharge: "2026-12-07", slots: [7, 11, 14], creatinine: [2.2, 1.9, 1.7], hemoglobin: [11.4, 11.1, 11.3] },
  { name: "Nadia Karimova", dob: "1967-11-30", plan: "Corvane Health Plan", team: "C", risk: "standard", homeLanguage: "Russian", reason: "hip fracture, repaired", other: ["osteoporosis", "anxiety"], homeMedicines: ["alendronate 70 mg weekly", "escitalopram 10 mg daily"], allergies: [["ibuprofen", "hives", "NSAIDs"]], equipment: { item: "folding walker with wheels", supplier: "Fennimore Medical Supply" }, drugs: ["oxycodone 5 mg tablet", "naproxen 500 mg tablet"], pending: ["vitamin D level", "Dr. Ines Carvalho"], primaryCare: "Dr. Lucia Ferreira", stay: 4, discharge: "2026-12-07", slots: [16, 9, 14], creatinine: [0.9, 0.8, 0.8], hemoglobin: [11.8, 9.4, 9.9] },
  { name: "Luis Arroyo", dob: "1958-05-14", plan: "Union Trades Plan", team: "A", risk: "standard", language: "Spanish", reason: "cellulitis of the left leg", other: ["type 2 diabetes"], homeMedicines: ["metformin 500 mg twice a day", "glipizide 5 mg daily"], allergies: [["penicillin", "facial swelling", "penicillins"]], drugs: ["amoxicillin-clavulanate 875 mg tablet", "acetaminophen 500 mg tablet"], pending: ["wound culture", "Dr. Tom Reyes"], primaryCare: "Dr. Owen Pryce", stay: 3, discharge: "2026-12-07", slots: [11, 18, 8], creatinine: [1.3, 1.1, 1.1], hemoglobin: [13.8, 13.5, 13.6] },
  { name: "Margaret Dunleavy", dob: "1936-09-07", plan: "Larch Medicare Advantage", team: "B", risk: "high", reason: "pneumonia", other: ["COPD", "hypothyroidism"], homeMedicines: ["levothyroxine 75 mcg daily", "umeclidinium inhaler daily"], equipment: { item: OXYGEN, supplier: "Ostrander Home Medical" }, oxygen: [{ back: 4, time: "06:30", spo2: 85 }, { back: 1, time: "08:05", spo2: 92 }, { back: 0, time: "07:55", spo2: 93 }], drugs: ["cefpodoxime 200 mg tablet"], pending: ["second blood culture", "Dr. Marcus Feld"], primaryCare: "Dr. Karen Ito", stay: 5, discharge: "2026-12-07", slots: [9, 4, 14], creatinine: [1.5, 1.2, 1.1], hemoglobin: [10.8, 10.6, 10.9] },
  { name: "Kwame Boateng", dob: "1962-04-22", plan: "Corvane Health Plan", team: "C", risk: "standard", reason: "lumbar spine surgery", other: ["high blood pressure", "opioid use disorder, in remission"], homeMedicines: ["amlodipine 5 mg daily"], equipment: { item: "folding walker with wheels", supplier: "Tamsin Home Equipment" }, drugs: ["tramadol 50 mg tablet", "cyclobenzaprine 5 mg tablet"], primaryCare: "Dr. Samuel Brandt", stay: 3, discharge: "2026-12-08", slots: [14, 17, 21], creatinine: [1.1, 1.0, 1.0], hemoglobin: [14.1, 12.2, 12.4] },
  { name: "Beatriz Monteiro", dob: "1955-12-11", plan: "Bellwater PPO", team: "C", risk: "high", language: "Portuguese", reason: "heart attack, stent placed", other: ["high cholesterol", "type 2 diabetes"], homeMedicines: ["metformin 1000 mg twice a day", "aspirin 81 mg daily"], drugs: ["clopidogrel 75 mg tablet", "atorvastatin 80 mg tablet"], primaryCare: "Dr. Lucia Ferreira", stay: 3, discharge: "2026-12-08", slots: [8, 6, 13], creatinine: [1.0, 0.9, 0.9], hemoglobin: [13.1, 12.8, 12.7] },
  { name: "Chen Guowei", dob: "1950-06-28", plan: "Larch Medicare Advantage", team: "A", risk: "high", language: "Simplified Chinese", reason: "COPD flare", other: ["gout", "glaucoma"], homeMedicines: ["allopurinol 100 mg daily", "latanoprost eye drops nightly"], equipment: { item: OXYGEN, supplier: "Fennimore Medical Supply" }, oxygen: [{ back: 0, time: "07:10", spo2: 87 }, { back: 2, time: "08:20", spo2: 90 }], drugs: ["prednisone 40 mg tablet"], pending: ["sputum culture", "Dr. Helen Osei"], primaryCare: "Dr. Karen Ito", stay: 4, discharge: "2026-12-08", slots: [3, 9, 6], creatinine: [1.2, 1.1, 1.0], hemoglobin: [15.2, 14.8, 14.9] },
  { name: "Patricia Novak", dob: "1971-01-25", plan: "Union Trades Plan", team: "B", risk: "standard", reason: "gallbladder removal", other: ["migraine"], homeMedicines: ["topiramate 50 mg nightly"], drugs: ["hydromorphone 2 mg tablet", "ondansetron 4 mg tablet"], pending: ["gallbladder pathology", "Dr. Simone Adler, surgery"], primaryCare: "Dr. Owen Pryce", stay: 2, discharge: "2026-12-08", slots: [15, 10, 22], creatinine: [0.8, 0.7, 0.7], hemoglobin: [12.4, 11.6, 11.9] },
  { name: "Edwin Castellanos", dob: "1979-03-09", plan: "Corvane Health Plan", team: "A", risk: "standard", language: "Spanish", reason: "kidney stone with infection", other: ["high blood pressure"], homeMedicines: ["losartan 50 mg daily"], allergies: [["sulfa antibiotics", "rash over the whole body", "sulfonamide antibiotics"]], drugs: ["sulfamethoxazole-trimethoprim 800-160 mg tablet", "tamsulosin 0.4 mg capsule"], pending: ["urine culture", "Dr. Tom Reyes"], primaryCare: "Dr. Samuel Brandt", stay: 3, discharge: "2026-12-08", slots: [10, 20, 13], creatinine: [2.0, 1.4, 1.1], hemoglobin: [14.6, 14.2, 14.3] },
  { name: "Ruth Abernathy", dob: "1944-10-02", plan: "Larch Medicare Advantage", team: "C", risk: "high", reason: "COPD flare", other: ["heart failure", "anxiety"], homeMedicines: ["carvedilol 6.25 mg twice a day", "buspirone 10 mg twice a day"], equipment: { item: OXYGEN, supplier: "Tamsin Home Equipment" }, oxygen: [{ back: 1, time: "10:40", spo2: 86, state: "walking" }, { back: 1, time: "10:15", spo2: 90 }, { back: 0, time: "08:00", spo2: 91 }], drugs: ["lorazepam 0.5 mg tablet", "prednisone 40 mg tablet"], primaryCare: "Dr. Lucia Ferreira", stay: 4, discharge: "2026-12-09", slots: [8, 5, 14], creatinine: [1.3, 1.2, 1.2], hemoglobin: [11.9, 11.7, 11.8] },
  { name: "Jean-Marc Delorme", dob: "1960-07-17", plan: "Bellwater PPO", team: "B", risk: "standard", language: "French", reason: "blood clot in the lung", other: ["obesity"], homeMedicines: ["pantoprazole 40 mg daily"], drugs: ["apixaban 5 mg tablet"], pending: ["factor V Leiden test", "Dr. Aisha Grant, hematology"], primaryCare: "Dr. Owen Pryce", stay: 4, discharge: "2026-12-09", slots: [15, 12, 7], creatinine: [1.1, 1.0, 1.0], hemoglobin: [14.0, 13.7, 13.8] },
  { name: "Gloria Penhallow", dob: "1952-02-08", plan: "Union Trades Plan", team: "C", risk: "standard", reason: "knee replacement", other: ["type 2 diabetes", "depression"], homeMedicines: ["metformin 1000 mg twice a day", "bupropion 150 mg daily"], allergies: [["adhesive tape", "rash", null]], equipment: { item: "folding walker with wheels", supplier: "Ostrander Home Medical" }, drugs: ["oxycodone 5 mg tablet", "acetaminophen 500 mg tablet"], primaryCare: "Dr. Samuel Brandt", stay: 3, discharge: "2026-12-09", slots: [13, 19, 16], creatinine: [0.9, 0.9, 0.8], hemoglobin: [13.0, 10.4, 10.7] },
  { name: "Samuel Okonjo", dob: "1946-11-19", plan: "Corvane Health Plan", team: "B", risk: "high", reason: "heart failure flare", other: ["prostate cancer", "chronic kidney disease, stage 3"], homeMedicines: ["leuprolide injection every 3 months", "hydralazine 25 mg three times a day"], equipment: { item: OXYGEN, supplier: "Ostrander Home Medical" }, oxygen: [{ back: 1, time: "06:45", spo2: 84 }, { back: 0, time: "08:30", spo2: 92, on: "2 L/min oxygen" }], drugs: ["torsemide 20 mg tablet", "potassium chloride 20 mEq tablet"], primaryCare: "Dr. Karen Ito", stay: 6, discharge: "2026-12-09", slots: [12, 7, 9], creatinine: [2.6, 2.1, 1.8], hemoglobin: [10.2, 10.0, 10.1] },
  { name: "Ana Lucia Ferraz", dob: "1983-08-29", plan: "Bellwater PPO", team: "A", risk: "standard", language: "Portuguese", reason: "asthma attack", other: ["iron deficiency anemia"], homeMedicines: ["ferrous sulfate 325 mg daily"], equipment: { item: "nebulizer with tubing", supplier: "Tamsin Home Equipment" }, drugs: ["prednisone 40 mg tablet", "budesonide-formoterol inhaler"], pending: ["total IgE level", "Dr. Tom Reyes"], primaryCare: "Dr. Lucia Ferreira", stay: 2, discharge: "2026-12-09", slots: [14, 6, 16], creatinine: [0.7, 0.7, 0.7], hemoglobin: [10.1, 9.9, 10.0] },
  { name: "Walter Strand", dob: "1939-05-05", plan: "Larch Medicare Advantage", team: "A", risk: "high", reason: "COPD flare", other: ["lung nodule", "insomnia"], homeMedicines: ["tiotropium inhaler daily", "melatonin 3 mg nightly"], equipment: { item: OXYGEN, supplier: "Larkmoor Home Medical" }, oxygen: [{ back: 2, time: "07:35", spo2: 88 }, { back: 0, time: "08:10", spo2: 90 }], drugs: ["zolpidem 5 mg tablet", "doxycycline 100 mg capsule"], pending: ["sputum cytology", "Dr. Leon Marsh, pulmonology"], primaryCare: "Dr. Samuel Brandt", stay: 5, discharge: "2026-12-10", slots: [11, 7, 18], creatinine: [1.2, 1.1, 1.1], hemoglobin: [13.9, 13.6, 13.7] },
  { name: "Zhao Meilan", dob: "1948-03-21", plan: "Union Trades Plan", team: "C", risk: "standard", language: "Simplified Chinese", reason: "wrist fracture, repaired", other: ["osteoporosis"], homeMedicines: ["calcium carbonate 500 mg daily"], drugs: ["tramadol 50 mg tablet"], pending: ["vitamin D level", "Dr. Wei Zhang"], primaryCare: "Dr. Owen Pryce", stay: 2, discharge: "2026-12-10", slots: [18, 13, 11], creatinine: [0.8, 0.8, 0.8], hemoglobin: [12.2, 11.7, 11.8] },
  { name: "Dennis Holloway", dob: "1957-09-13", plan: "Bellwater PPO", team: "B", risk: "high", reason: "diabetic foot infection", other: ["type 2 diabetes", "HIV"], homeMedicines: ["insulin glargine 24 units nightly", "bictegravir-emtricitabine-tenofovir daily"], allergies: [["penicillin", "hives", "penicillins"]], equipment: { item: "knee scooter", supplier: "Fennimore Medical Supply" }, drugs: ["doxycycline 100 mg capsule", "pregabalin 75 mg capsule"], pending: ["bone biopsy culture", "Dr. Nora Whitfield, infectious diseases"], primaryCare: "Dr. Karen Ito", stay: 6, discharge: "2026-12-10", slots: [8, 13, 5], creatinine: [1.6, 1.4, 1.3], hemoglobin: [11.2, 10.9, 11.0] },
  { name: "Irina Volkova", dob: "1943-12-24", plan: "Corvane Health Plan", team: "A", risk: "high", homeLanguage: "Russian", reason: "small stroke", other: ["atrial fibrillation", "high blood pressure"], homeMedicines: ["metoprolol tartrate 25 mg twice a day"], equipment: { item: "hospital bed, semi-electric", supplier: "Larkmoor Home Medical" }, drugs: ["apixaban 5 mg tablet", "lisinopril 10 mg tablet"], primaryCare: "Dr. Lucia Ferreira", stay: 5, discharge: "2026-12-10", slots: [6, 12, 8], creatinine: [1.0, 1.0, 0.9], hemoglobin: [12.8, 12.5, 12.6] },
  { name: "Carlos Benavides", dob: "1965-06-01", plan: "Larch Medicare Advantage", team: "B", risk: "high", language: "Spanish", reason: "cirrhosis with fluid buildup", other: ["alcohol use disorder, in remission", "type 2 diabetes"], homeMedicines: ["nadolol 20 mg daily", "insulin glargine 12 units nightly"], drugs: ["spironolactone 100 mg tablet", "lactulose 10 g/15 mL solution"], pending: ["ascitic fluid cytology", "Dr. Marcus Feld"], primaryCare: "Dr. Samuel Brandt", stay: 5, discharge: "2026-12-10", slots: [14, 6, 11], creatinine: [1.8, 1.5, 1.3], hemoglobin: [9.8, 9.2, 9.5] },
  { name: "Joan Merriweather", dob: "1933-04-16", plan: "Union Trades Plan", team: "C", risk: "high", reason: "pneumonia", other: ["mild dementia", "heart failure"], homeMedicines: ["donepezil 5 mg nightly", "furosemide 20 mg daily"], equipment: { item: OXYGEN, supplier: "Fennimore Medical Supply" }, oxygen: [{ back: 2, time: "05:50", spo2: 87, on: "2 L/min oxygen" }, { back: 1, time: "08:25", spo2: 89 }, { back: 0, time: "07:30", spo2: 91 }], drugs: ["cefpodoxime 200 mg tablet"], primaryCare: "Dr. Owen Pryce", stay: 5, discharge: "2026-12-11", slots: [10, 7, 13], creatinine: [1.4, 1.3, 1.2], hemoglobin: [10.9, 10.7, 10.8] },
  { name: "Thomas Achterberg", dob: "1975-10-10", plan: "Corvane Health Plan", team: "B", risk: "standard", reason: "appendix removal", other: ["ADHD"], homeMedicines: ["methylphenidate ER 36 mg daily"], drugs: ["oxycodone 5 mg tablet", "polyethylene glycol powder"], pending: ["appendix pathology", "Dr. Simone Adler, surgery"], primaryCare: "Dr. Samuel Brandt", stay: 2, discharge: "2026-12-11", slots: [17, 12, 24], creatinine: [1.0, 0.9, 0.9], hemoglobin: [15.0, 14.3, 14.4] },
  { name: "Sylvie Tremblay", dob: "1954-01-31", plan: "Bellwater PPO", team: "C", risk: "high", language: "French", reason: "heart failure flare", other: ["breast cancer, treated", "gout"], homeMedicines: ["anastrozole 1 mg daily", "metoprolol succinate 25 mg daily"], equipment: { item: OXYGEN, supplier: "Ostrander Home Medical" }, oxygen: [{ back: 0, time: "06:55", spo2: 85 }, { back: 1, time: "09:05", spo2: 90 }], drugs: ["furosemide 40 mg tablet", "allopurinol 100 mg tablet"], primaryCare: "Dr. Lucia Ferreira", stay: 5, discharge: "2026-12-11", slots: [12, 4, 7], creatinine: [1.9, 1.6, 1.4], hemoglobin: [11.6, 11.3, 11.5] },
  { name: "Raymond Castor", dob: "1968-08-20", plan: "Larch Medicare Advantage", team: "A", risk: "standard", reason: "pancreatitis", other: ["high triglycerides", "depression"], homeMedicines: ["citalopram 20 mg daily"], allergies: [["shellfish", "hives", null]], drugs: ["oxycodone 5 mg tablet", "fenofibrate 145 mg tablet"], pending: ["repeat triglyceride level", "Dr. Tom Reyes"], primaryCare: "Dr. Karen Ito", stay: 4, discharge: "2026-12-11", slots: [19, 14, 10], creatinine: [1.5, 1.1, 1.0], hemoglobin: [14.4, 13.2, 13.4] },
];

/** Small seeded generator (mulberry32). */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole days from one date to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
}

function readings(seed: Seed, rand: () => number): Reading[] {
  const out: Reading[] = [];
  const key = seed.oxygen ?? [];
  for (let back = seed.stay; back >= 0; back--) {
    const day = addDays(seed.discharge, -back);
    for (const hour of back === 0 ? [6] : [6, 14, 22]) {
      const time = `${String(hour).padStart(2, "0")}:${String(Math.floor(rand() * 50) + 5).padStart(2, "0")}`;
      // Routine readings never decide anything: patients on the oxygen list are on
      // oxygen here, and everyone else is comfortably above the limit.
      out.push(
        seed.oxygen
          ? { at: `${day} ${time}`, oxygen_saturation: 91 + Math.floor(rand() * 5), state: "at rest", breathing: "2 L/min oxygen" }
          : { at: `${day} ${time}`, oxygen_saturation: 95 + Math.floor(rand() * 4), state: "at rest", breathing: "room air" },
      );
    }
    for (const k of key.filter((r) => r.back === back))
      out.push({ at: `${day} ${k.time}`, oxygen_saturation: k.spo2, state: k.state ?? "at rest", breathing: k.on ?? "room air" });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

function labs(seed: Seed, rand: () => number): LabResult[] {
  const middle = Math.max(1, Math.floor(seed.stay / 2));
  const draws = [seed.stay, middle, 0].map((back) => ({ back, time: `05:${String(Math.floor(rand() * 50) + 10)}` }));
  const jitter = (base: number, spread: number, digits: number) => Number((base + (rand() - 0.5) * spread).toFixed(digits));
  return draws.flatMap(({ back, time }, i) => {
    const at = `${addDays(seed.discharge, -back)} ${time}`;
    return [
      { test: "creatinine", value: seed.creatinine[i]!, unit: "mg/dL", at },
      { test: "hemoglobin", value: seed.hemoglobin[i]!, unit: "g/dL", at },
      { test: "sodium", value: jitter(137, 6, 0), unit: "mmol/L", at },
      { test: "potassium", value: jitter(4.1, 0.9, 1), unit: "mmol/L", at },
      { test: "white cell count", value: jitter([13.2, 10.1, 7.6][i]!, 2.4, 1), unit: "x10^9/L", at },
      { test: "platelets", value: jitter(240, 90, 0), unit: "x10^9/L", at },
    ];
  });
}

function orders(seed: Seed): Order[] {
  let n = 0;
  const id = () => `O-${++n}`;
  const list: Order[] = [];
  if (seed.equipment)
    list.push({ order_id: id(), type: "referral", item: seed.equipment.item, for: seed.reason, supplier_on_order: seed.equipment.supplier });
  for (const drug of seed.drugs) list.push({ order_id: id(), type: "prescription", drug, ...DRUGS[drug]! });
  list.push({ order_id: id(), type: "visit", with: `primary care, ${seed.primaryCare}` });
  list.push({ order_id: id(), type: "instructions" });
  list.push({ order_id: id(), type: "summary", to: seed.primaryCare });
  return list;
}

function slots(seed: Seed, rand: () => number): Slot[] {
  return seed.slots.map((days, i) => ({
    slot_id: `S-${i + 1}`,
    with: seed.primaryCare,
    at: `${addDays(seed.discharge, days)} ${["09:00", "10:30", "13:15", "14:45"][Math.floor(rand() * 4)]}`,
  }));
}

export const PATIENTS: readonly Patient[] = SEEDS.map((seed, i) => {
  const rand = random(204_000 + i);
  const { unit, phone, team } = TEAMS[seed.team]!;
  return {
    id: `P-${201 + i}`,
    name: seed.name,
    dob: seed.dob,
    mrn: String(40_010_000 + Math.floor(rand() * 9_000_000)),
    plan: seed.plan,
    unit,
    unitPhone: phone,
    admitted: addDays(seed.discharge, -seed.stay),
    discharge: seed.discharge,
    risk: seed.risk,
    preferredLanguage: seed.language ?? "English",
    homeLanguage: seed.homeLanguage ?? seed.language ?? "English",
    reason: seed.reason,
    otherDiagnoses: seed.other,
    homeMedicines: seed.homeMedicines,
    allergies: (seed.allergies ?? []).map(([substance, reaction, drug_class]) => ({ substance, reaction, drug_class })),
    team,
    primaryCare: seed.primaryCare,
    readings: readings(seed, rand),
    labs: labs(seed, rand),
    pending: seed.pending ? [{ test: seed.pending[0], sent: addDays(seed.discharge, -1), follow_up_by: seed.pending[1] }] : [],
    orders: orders(seed),
    slots: slots(seed, rand),
  };
});

export function findPatient(id: string): Patient | undefined {
  return PATIENTS.find((p) => p.id === id);
}
