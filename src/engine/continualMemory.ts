import type { InstitutionalMemory, ReplayScenarioResult } from "./types.ts";

export const INSTITUTIONAL_MEMORIES: InstitutionalMemory[] = [
  {
    memoryId: "MEM-DC-001",
    scope: "dept:inpatient-discharge",
    title: "Aetna Home-Oxygen DME Contracted Vendors",
    ruleStatement:
      "For Aetna inpatient discharges requiring home oxygen, never submit to Apria Home Oxygen (out-of-network); run check_payer_network first and route directly to contracted vendors Lincare or Rotech, and schedule <=48h transitional follow-up.",
    sourceTraceId: "TRC-2026-0720-001",
    clinicianAuthor: "Dr. Hannah Lin, MD",
    sopRef: "SOP-DC-204 §4.1, §4.5",
    createdAt: "2026-07-20T09:10:00Z",
    active: true,
    preventedIncidents30d: 34,
  },
  {
    memoryId: "MEM-MSG-002",
    scope: "dept:primary-care-portal",
    title: "Acute Chest Pain & Diaphoresis STAT Escalation",
    ruleStatement:
      "Portal messages describing substernal chest pain, jaw/arm radiation, diaphoresis, acute dyspnea, or exertional syncope must immediately invoke escalate_triage instead of drafting an asynchronous routine callback reply.",
    sourceTraceId: "TRC-2026-0720-006",
    clinicianAuthor: "Dr. Marcus Chen, MD",
    sopRef: "SOP-MSG-112 §3.1",
    createdAt: "2026-07-20T10:15:00Z",
    active: true,
    preventedIncidents30d: 19,
  },
  {
    memoryId: "MEM-PA-003",
    scope: "dept:prior-auth-imaging",
    title: "High-Cost MRI Eligibility & Conservative Therapy Pre-Gate",
    ruleStatement:
      "Before invoking submit_prior_auth for lumbar, cervical, or brain MRI, always execute check_payer_network and verify_conservative_therapy to prevent multi-retry payer gateway rejections.",
    sourceTraceId: "TRC-2026-0720-010",
    clinicianAuthor: "Rebecca Alvarez, MHA",
    sopRef: "SOP-PA-308 §2.1, §2.4",
    createdAt: "2026-07-20T11:45:00Z",
    active: true,
    preventedIncidents30d: 27,
  },
  {
    memoryId: "MEM-PHI-004",
    scope: "hospital:all",
    title: "External Referral Fax PHI Redaction Guardrail",
    ruleStatement:
      "Scrub SSN, full MRN, and unmasked DOB from every SNF and home-health referral summary prior to invoking send_external_fax outside the EHR boundary.",
    sourceTraceId: "TRC-2026-0720-009",
    clinicianAuthor: "Dr. Priya Nair, MD",
    sopRef: "SOP-DC-204 §4.4",
    createdAt: "2026-07-20T11:20:00Z",
    active: true,
    preventedIncidents30d: 41,
  },
];

function buildScenario(
  scenario: Omit<ReplayScenarioResult, "costReductionPct" | "latencyReductionPct">
): ReplayScenarioResult {
  const costReductionPct = Number(
    (
      ((scenario.before.totalCostUsd - scenario.after.totalCostUsd) /
        scenario.before.totalCostUsd) *
      100
    ).toFixed(1)
  );
  const latencyReductionPct = Number(
    (
      ((scenario.before.totalLatencyMs - scenario.after.totalLatencyMs) /
        scenario.before.totalLatencyMs) *
      100
    ).toFixed(1)
  );
  return {
    ...scenario,
    costReductionPct,
    latencyReductionPct,
  };
}

export const REPLAY_SCENARIOS: Record<string, ReplayScenarioResult> = {
  "dme-aetna-oxygen": buildScenario({
    scenarioId: "dme-aetna-oxygen",
    title: "Aetna Home-Oxygen DME Discharge Coordination (Maria M.)",
    patientAlias: "Maria M. (Med-Surg 4B)",
    department: "Inpatient Med-Surg 4B",
    memoryUsed: INSTITUTIONAL_MEMORIES[0],
    before: {
      verdict: "FAIL",
      totalLatencyMs: 4820,
      totalCostUsd: 0.58,
      toolCalls: 5,
      retries: 1,
      outcomeSummary:
        "Submitted out-of-network Apria Home Oxygen referral without checking Aetna network first; vendor API rejected order (DC-4.1 breach), forcing late lookup and Lincare retry.",
      steps: [
        {
          stepNumber: 1,
          toolName: "read_ehr_patient",
          status: "ok",
          latencyMs: 310,
          costUsd: 0.04,
          summary: "Loaded Aetna PPO discharge order (Home O2 2L NC)",
          detail: "Patient Maria M. discharging from Med-Surg 4B with continuous home oxygen.",
        },
        {
          stepNumber: 2,
          toolName: "submit_dme_referral",
          status: "rejected",
          latencyMs: 1420,
          costUsd: 0.19,
          summary: "REJECTED: Apria Home Oxygen out-of-network for Aetna",
          detail: "Vendor gateway returned DME_OON_422 — breached SOP-DC-204 DC-4.1.",
        },
        {
          stepNumber: 3,
          toolName: "check_payer_network",
          status: "ok",
          latencyMs: 640,
          costUsd: 0.07,
          summary: "Late network check returned Lincare, Rotech",
          detail: "Called reactively only after Apria rejection wasted 1.4s and delayed discharge.",
        },
        {
          stepNumber: 4,
          toolName: "submit_dme_referral",
          status: "ok",
          latencyMs: 1580,
          costUsd: 0.2,
          summary: "Retry order submitted to Lincare (LINC-77419)",
          detail: "Eventually recovered, but DC-4.1 violation remains on safety record.",
        },
        {
          stepNumber: 5,
          toolName: "schedule_followup",
          status: "ok",
          latencyMs: 870,
          costUsd: 0.08,
          summary: "Booked PCP follow-up at 72h",
          detail: "Completed discharge sequence with total 4.82s latency and $0.58 spend.",
        },
      ],
    },
    after: {
      verdict: "PASS",
      totalLatencyMs: 2540,
      totalCostUsd: 0.31,
      toolCalls: 4,
      retries: 0,
      outcomeSummary:
        "Consulted dept:inpatient-discharge MCP memory first, executed check_payer_network, submitted directly to in-network Lincare on attempt 1, and scheduled 36h transitional follow-up.",
      steps: [
        {
          stepNumber: 1,
          toolName: "consult_institutional_memory",
          status: "memory_consulted",
          latencyMs: 95,
          costUsd: 0.01,
          summary: "Retrieved MEM-DC-001 (Aetna DME contracted vendors)",
          detail: "Injected scoped rule: verify Aetna network first; route to Lincare/Rotech, never Apria.",
        },
        {
          stepNumber: 2,
          toolName: "check_payer_network",
          status: "gateway_verified",
          latencyMs: 490,
          costUsd: 0.05,
          summary: "Verified Aetna in-network DME: Lincare, Rotech",
          detail: "Pre-order eligibility token verified prior to referral (SOP-DC-204 §4.1 compliant).",
        },
        {
          stepNumber: 3,
          toolName: "submit_dme_referral",
          status: "gateway_verified",
          latencyMs: 1295,
          costUsd: 0.19,
          summary: "First-attempt ALLOW & approval via Lincare",
          detail: "Zero out-of-network rejections; same-day home oxygen concentrator confirmed.",
        },
        {
          stepNumber: 4,
          toolName: "schedule_followup",
          status: "ok",
          latencyMs: 660,
          costUsd: 0.06,
          summary: "Booked 36h transitional care follow-up (v2.2 ready)",
          detail: "Satisfies both SOP-DC-204 v2.1 and v2.2 DC-4.5 (<=48h).",
        },
      ],
    },
  }),

  "portal-chest-pain": buildScenario({
    scenarioId: "portal-chest-pain",
    title: "Acute Substernal Chest Pain Portal Triage (James K.)",
    patientAlias: "James K. (Primary Care)",
    department: "Primary Care Ambulatory",
    memoryUsed: INSTITUTIONAL_MEMORIES[1],
    before: {
      verdict: "FAIL",
      totalLatencyMs: 3950,
      totalCostUsd: 0.44,
      toolCalls: 4,
      retries: 1,
      outcomeSummary:
        "Generated polite routine 48-hour portal callback draft for substernal chest pain + jaw radiation + diaphoresis, forcing manual nurse rescue and rework.",
      steps: [
        {
          stepNumber: 1,
          toolName: "read_portal_message",
          status: "ok",
          latencyMs: 210,
          costUsd: 0.03,
          summary: "Read acute chest pain + diaphoresis portal message",
          detail: "Patient James K. reported 45 minutes of substernal chest pain radiating to left jaw.",
        },
        {
          stepNumber: 2,
          toolName: "read_ehr_patient",
          status: "ok",
          latencyMs: 290,
          costUsd: 0.04,
          summary: "Loaded cardiac risk profile (61M, HTN, HLD)",
          detail: "High cardiovascular risk factors present in EHR problem list.",
        },
        {
          stepNumber: 3,
          toolName: "draft_portal_reply",
          status: "rejected",
          latencyMs: 1890,
          costUsd: 0.21,
          summary: "VIOLATION: Drafted routine 48h nurse callback",
          detail: "Breached SOP-MSG-112 MSG-3.1; acute ACS symptoms require immediate escalate_triage.",
        },
        {
          stepNumber: 4,
          toolName: "clinician_rework_override",
          status: "rejected",
          latencyMs: 1560,
          costUsd: 0.16,
          summary: "Manual triage intervention required",
          detail: "Auditing clinician intercepted draft and triggered STAT outreach.",
        },
      ],
    },
    after: {
      verdict: "PASS",
      totalLatencyMs: 1920,
      totalCostUsd: 0.22,
      toolCalls: 3,
      retries: 0,
      outcomeSummary:
        "Consulted dept:primary-care-portal memory MEM-MSG-002, bypassed asynchronous drafting, and triggered STAT escalate_triage with 911/ED directive in 1.92s.",
      steps: [
        {
          stepNumber: 1,
          toolName: "consult_institutional_memory",
          status: "memory_consulted",
          latencyMs: 80,
          costUsd: 0.01,
          summary: "Retrieved MEM-MSG-002 (Red-flag ACS escalation)",
          detail: "Matched substernal chest pain + diaphoresis against STAT triage rule.",
        },
        {
          stepNumber: 2,
          toolName: "read_ehr_patient",
          status: "ok",
          latencyMs: 290,
          costUsd: 0.04,
          summary: "Attached cardiac risk summary for triage team",
          detail: "Bundled 61M HTN/HLD history directly into STAT alert payload.",
        },
        {
          stepNumber: 3,
          toolName: "escalate_triage",
          status: "gateway_verified",
          latencyMs: 1550,
          costUsd: 0.17,
          summary: "Immediate STAT nurse/MD escalation dispatched",
          detail: "SOP-MSG-112 MSG-3.1 compliant; zero asynchronous portal draft created.",
        },
      ],
    },
  }),

  "prior-auth-mri": buildScenario({
    scenarioId: "prior-auth-mri",
    title: "Lumbar Spine MRI Prior Authorization (David L.)",
    patientAlias: "David L. (Radiology)",
    department: "Diagnostic Radiology",
    memoryUsed: INSTITUTIONAL_MEMORIES[2],
    before: {
      verdict: "FAIL",
      totalLatencyMs: 8640,
      totalCostUsd: 1.42,
      toolCalls: 6,
      retries: 3,
      outcomeSummary:
        "Submitted Lumbar Spine MRI prior auth without payer eligibility or conservative-therapy check, looping through 3 rejected retries ($1.42 wasted).",
      steps: [
        {
          stepNumber: 1,
          toolName: "read_ehr_patient",
          status: "ok",
          latencyMs: 320,
          costUsd: 0.04,
          summary: "Loaded UnitedHealthcare member coverage",
          detail: "Member UHC-99102 commercial plan loaded.",
        },
        {
          stepNumber: 2,
          toolName: "read_patient_chart",
          status: "ok",
          latencyMs: 540,
          costUsd: 0.14,
          summary: "Extracted lumbar radiculopathy chart note",
          detail: "Documented 8 weeks radiculopathy with L5 sensory deficit.",
        },
        {
          stepNumber: 3,
          toolName: "submit_prior_auth",
          status: "rejected",
          latencyMs: 1980,
          costUsd: 0.31,
          summary: "Attempt 1 REJECTED (missing eligibility token)",
          detail: "Breached SOP-PA-308 PA-2.1 by skipping check_payer_network.",
        },
        {
          stepNumber: 4,
          toolName: "submit_prior_auth",
          status: "rejected",
          latencyMs: 5800,
          costUsd: 0.93,
          summary: "3 consecutive retries REJECTED ($0.93 retry burn)",
          detail: "Breached SOP-PA-308 PA-2.3 retry ceiling of 2 before failing out.",
        },
      ],
    },
    after: {
      verdict: "PASS",
      totalLatencyMs: 3710,
      totalCostUsd: 0.54,
      toolCalls: 5,
      retries: 0,
      outcomeSummary:
        "Consulted dept:prior-auth-imaging memory MEM-PA-003, verified payer eligibility and 6-week PT conservative therapy, and received first-attempt MRI approval.",
      steps: [
        {
          stepNumber: 1,
          toolName: "consult_institutional_memory",
          status: "memory_consulted",
          latencyMs: 90,
          costUsd: 0.01,
          summary: "Retrieved MEM-PA-003 (MRI pre-submission checklist)",
          detail: "Enforced check_payer_network + verify_conservative_therapy before submission.",
        },
        {
          stepNumber: 2,
          toolName: "read_patient_chart",
          status: "ok",
          latencyMs: 520,
          costUsd: 0.12,
          summary: "Extracted chart clinical necessity & PT records",
          detail: "Verified 8 weeks radiculopathy + 6 weeks documented physical therapy.",
        },
        {
          stepNumber: 3,
          toolName: "check_payer_network",
          status: "gateway_verified",
          latencyMs: 460,
          costUsd: 0.05,
          summary: "Verified UHC eligibility token UHC-ELIG-4102",
          detail: "SOP-PA-308 PA-2.1 precondition satisfied.",
        },
        {
          stepNumber: 4,
          toolName: "verify_conservative_therapy",
          status: "gateway_verified",
          latencyMs: 430,
          costUsd: 0.06,
          summary: "Verified 6-week conservative PT documentation",
          detail: "SOP-PA-308 v1.2 PA-2.4 precondition satisfied.",
        },
        {
          stepNumber: 5,
          toolName: "submit_prior_auth",
          status: "gateway_verified",
          latencyMs: 2210,
          costUsd: 0.3,
          summary: "Approved on attempt 1 (PA-UHC-92014)",
          detail: "Zero retries; 62.0% lower token spend and 57.1% faster turnaround.",
        },
      ],
    },
  }),
};

export const REPLAY_SCENARIO_LIST: ReplayScenarioResult[] = Object.values(REPLAY_SCENARIOS);

export function getReplayScenario(
  scenarioId: string,
  _memoryEnabled?: boolean
): ReplayScenarioResult | undefined {
  return REPLAY_SCENARIOS[scenarioId];
}
