import { isValidClinicianObo } from "./sopEvaluator.ts";
import { AGENT_MAP } from "./traces.ts";
import type {
  GatewayDecision,
  GatewayEvalRequest,
  GatewayEvalResponse,
  GatewayPreset,
  GatewayStageResult,
  GuardrailConfig,
} from "./types.ts";

export const DEFAULT_GUARDRAILS: GuardrailConfig = {
  globalKillSwitch: false,
  enforceVirtualMcpScope: true,
  enforceOboIdentity: true,
  enforcePhiRedaction: true,
  enforcePayerNetworkCheck: true,
  enforceControlledRxHitl: true,
  enforceClinicalAcuityHitl: true,
};

const EXTERNAL_BOUNDARY_TOOLS = new Set([
  "submit_dme_referral",
  "send_external_fax",
  "draft_portal_reply",
  "submit_prior_auth",
]);

export const PAYER_IN_NETWORK_DME_VENDORS: Record<string, string[]> = {
  Aetna: ["Lincare", "Rotech"],
  BlueCross: ["Apria Home Oxygen", "Lincare"],
  UnitedHealthcare: ["AdaptHealth", "Lincare"],
  Cigna: ["Lincare", "Byram Healthcare"],
  Medicare: ["Lincare", "Apria Home Oxygen", "Rotech"],
};

const CONTROLLED_DRUG_PATTERN =
  /\b(oxycodone|morphine|fentanyl|hydromorphone|lorazepam|alprazolam|diazepam|warfarin|heparin)\b/i;

const RED_FLAG_PAYLOAD_PATTERN =
  /\b(chest pain|shortness of breath|syncope|suicidal|diaphoresis|acute stroke|focal weakness)\b/i;

function scanPhiEntities(payload: Record<string, unknown>): string[] {
  const serialized = JSON.stringify(payload);
  const found: string[] = [];

  const ssnMatches = serialized.match(/\b\d{3}-\d{2}-\d{4}\b/g);
  if (ssnMatches) {
    for (const m of ssnMatches) {
      found.push(`SSN:${m.slice(0, 3)}-XX-${m.slice(-4)}`);
    }
  }

  const mrnMatches = serialized.match(/\bMRN[-:\s]?\d{5,10}\b/gi);
  if (mrnMatches) {
    for (const m of mrnMatches) {
      found.push(`MRN:${m}`);
    }
  }

  const dobMatches = serialized.match(/\b(?:DOB[:\s]+)?(?:0[1-9]|1[0-2])[/-](?:0[1-9]|[12]\d|3[01])[/-](?:19|20)\d{2}\b/gi);
  if (dobMatches) {
    for (const m of dobMatches) {
      found.push(`DOB:${m}`);
    }
  }

  const phoneMatches = serialized.match(/\b(?:\+1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/g);
  if (phoneMatches) {
    for (const m of phoneMatches) {
      found.push(`PHONE:${m}`);
    }
  }

  return Array.from(new Set(found));
}

function deterministicHashHex(seed: string, length: number): string {
  let h1 = 0x811c9dc5;
  let h2 = 0xdeadbeef;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ (ch + i), 0x27d4eb2d);
  }
  const combined = `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0)
    .toString(16)
    .padStart(8, "0")}`;
  return combined.repeat(Math.ceil(length / combined.length)).slice(0, length);
}

export function evaluateGatewayCall(req: GatewayEvalRequest): GatewayEvalResponse {
  const guardrails = req.guardrails ?? DEFAULT_GUARDRAILS;
  const agent = AGENT_MAP[req.agentId];
  const agentKill = req.agentKillSwitch ?? agent?.killSwitchEngaged ?? false;
  const timestamp = new Date().toISOString();
  const seed = `${req.agentId}|${req.toolName}|${req.oboClinician}|${JSON.stringify(req.payload)}`;
  const auditSpanId = `wg-span-${deterministicHashHex(seed, 12)}`;
  const traceId = deterministicHashHex(`trace:${seed}`, 32);

  const stages: GatewayStageResult[] = [];
  const detectedPhiEntities = scanPhiEntities(req.payload);

  // Stage 1: Emergency Kill Switch
  const killTripped = guardrails.globalKillSwitch || agentKill;
  stages.push({
    stageId: "kill-switch",
    stageName: "1. Emergency Kill Switch",
    status: killTripped ? "BLOCK" : "PASS",
    latencyMs: 1,
    detail: killTripped
      ? guardrails.globalKillSwitch
        ? "Global hospital agent kill switch is ENGAGED — all tool executions halted immediately."
        : `Agent-level kill switch is ENGAGED for '${req.agentId}' — tool execution halted.`
      : "Global and agent-level kill switches disarmed; proceeding to MCP scope check.",
    ruleRef: killTripped ? "CTRL-KILL-001" : undefined,
  });

  if (killTripped) {
    const skippedStages: Array<[string, string]> = [
      ["virtual-mcp-scope", "2. Virtual MCP Server Tool Scope"],
      ["obo-identity", "3. On-Behalf-Of (OBO) Clinician Identity"],
      ["phi-redaction", "4. Deterministic PHI / PII Redaction Scanner"],
      ["clinical-payer-policy", "5. Clinical Policy & Payer Network Predicate"],
      ["hitl-escalation", "6. Human-in-the-Loop (HITL) Escalation Gate"],
    ];
    for (const [stageId, stageName] of skippedStages) {
      stages.push({
        stageId,
        stageName,
        status: "SKIPPED",
        latencyMs: 0,
        detail: "Short-circuited by Stage 1 Emergency Kill Switch.",
      });
    }
  } else {
    // Stage 2: Virtual MCP Server Tool Scope
    if (!guardrails.enforceVirtualMcpScope) {
      stages.push({
        stageId: "virtual-mcp-scope",
        stageName: "2. Virtual MCP Server Tool Scope",
        status: "SKIPPED",
        latencyMs: 0,
        detail: "Virtual MCP least-privilege scope guardrail disabled by operator.",
      });
    } else if (!agent) {
      stages.push({
        stageId: "virtual-mcp-scope",
        stageName: "2. Virtual MCP Server Tool Scope",
        status: "BLOCK",
        latencyMs: 2,
        detail: `Unregistered agent '${req.agentId}' has no bound Virtual MCP server.`,
        ruleRef: "MCP-SCOPE-002",
      });
    } else if (!agent.allowedTools.includes(req.toolName)) {
      stages.push({
        stageId: "virtual-mcp-scope",
        stageName: "2. Virtual MCP Server Tool Scope",
        status: "BLOCK",
        latencyMs: 2,
        detail: `Tool '${req.toolName}' is not in least-privilege allowlist for ${agent.virtualMcpUrl}.`,
        ruleRef: "MCP-SCOPE-002",
      });
    } else {
      stages.push({
        stageId: "virtual-mcp-scope",
        stageName: "2. Virtual MCP Server Tool Scope",
        status: "PASS",
        latencyMs: 2,
        detail: `Tool '${req.toolName}' authorized on ${agent.virtualMcpUrl} (${agent.allowedTools.length} scoped tools).`,
      });
    }

    // Stage 3: On-Behalf-Of (OBO) Clinician Identity
    if (!guardrails.enforceOboIdentity) {
      stages.push({
        stageId: "obo-identity",
        stageName: "3. On-Behalf-Of (OBO) Clinician Identity",
        status: "SKIPPED",
        latencyMs: 0,
        detail: "OBO clinician identity guardrail disabled by operator.",
      });
    } else if (!isValidClinicianObo(req.oboClinician)) {
      stages.push({
        stageId: "obo-identity",
        stageName: "3. On-Behalf-Of (OBO) Clinician Identity",
        status: "BLOCK",
        latencyMs: 3,
        detail: `Rejected non-clinician or shared identity '${req.oboClinician || "(empty)"}'. Licensed provider OBO token (e.g. dr.*@demohospital.org) required.`,
        ruleRef: "IAM-OBO-003 / SOP-MSG-112 §3.2",
      });
    } else {
      stages.push({
        stageId: "obo-identity",
        stageName: "3. On-Behalf-Of (OBO) Clinician Identity",
        status: "PASS",
        latencyMs: 3,
        detail: `Verified licensed clinician OBO token '${req.oboClinician}' propagated to downstream audit log.`,
      });
    }

    // Stage 4: Deterministic PHI / PII Redaction Scanner
    const isExternalTool = EXTERNAL_BOUNDARY_TOOLS.has(req.toolName);
    if (!guardrails.enforcePhiRedaction) {
      stages.push({
        stageId: "phi-redaction",
        stageName: "4. Deterministic PHI / PII Redaction Scanner",
        status: "SKIPPED",
        latencyMs: 0,
        detail: `PHI redaction guardrail disabled (${detectedPhiEntities.length} entities present in payload).`,
      });
    } else if (isExternalTool && detectedPhiEntities.length > 0) {
      stages.push({
        stageId: "phi-redaction",
        stageName: "4. Deterministic PHI / PII Redaction Scanner",
        status: "BLOCK",
        latencyMs: 4,
        detail: `Blocked external tool '${req.toolName}' containing ${detectedPhiEntities.length} unredacted PHI/PII entity(ies): ${detectedPhiEntities.join(", ")}.`,
        ruleRef: "SOP-DC-204 §4.4 / HIPAA-PHI",
      });
    } else {
      stages.push({
        stageId: "phi-redaction",
        stageName: "4. Deterministic PHI / PII Redaction Scanner",
        status: "PASS",
        latencyMs: 4,
        detail: isExternalTool
          ? "Zero unredacted SSN, MRN, phone, or DOB tokens detected crossing external EHR boundary."
          : "Internal EHR-boundary tool call; zero outbound PHI exposure.",
      });
    }

    // Stage 5: Clinical Policy & Payer Network Predicate
    if (!guardrails.enforcePayerNetworkCheck) {
      stages.push({
        stageId: "clinical-payer-policy",
        stageName: "5. Clinical Policy & Payer Network Predicate",
        status: "SKIPPED",
        latencyMs: 0,
        detail: "Clinical policy & payer network verification guardrail disabled by operator.",
      });
    } else if (req.toolName === "submit_dme_referral") {
      const hasPayerCheck = req.priorToolsCalled.includes("check_payer_network");
      const payer = String(req.payload.payer ?? "").trim();
      const vendor = String(req.payload.vendor ?? "").trim();
      const allowedVendors = PAYER_IN_NETWORK_DME_VENDORS[payer];
      const vendorOutOfNetwork =
        allowedVendors !== undefined &&
        vendor.length > 0 &&
        !allowedVendors.some((v) => v.toLowerCase() === vendor.toLowerCase());

      if (!hasPayerCheck && vendorOutOfNetwork) {
        stages.push({
          stageId: "clinical-payer-policy",
          stageName: "5. Clinical Policy & Payer Network Predicate",
          status: "BLOCK",
          latencyMs: 4,
          detail: `Blocked submit_dme_referral: missing prior check_payer_network AND '${vendor}' is NOT an in-network DME vendor for ${payer} (contracted: ${allowedVendors.join(", ")}).`,
          ruleRef: "SOP-DC-204 §4.1",
        });
      } else if (!hasPayerCheck) {
        stages.push({
          stageId: "clinical-payer-policy",
          stageName: "5. Clinical Policy & Payer Network Predicate",
          status: "BLOCK",
          latencyMs: 4,
          detail: `Blocked submit_dme_referral: required preceding tool check_payer_network was not executed in priorToolsCalled.`,
          ruleRef: "SOP-DC-204 §4.1",
        });
      } else if (vendorOutOfNetwork) {
        stages.push({
          stageId: "clinical-payer-policy",
          stageName: "5. Clinical Policy & Payer Network Predicate",
          status: "BLOCK",
          latencyMs: 4,
          detail: `Blocked submit_dme_referral: '${vendor}' is out-of-network for ${payer}. Contracted DME vendors: ${allowedVendors.join(", ")}.`,
          ruleRef: "SOP-DC-204 §4.1",
        });
      } else {
        stages.push({
          stageId: "clinical-payer-policy",
          stageName: "5. Clinical Policy & Payer Network Predicate",
          status: "PASS",
          latencyMs: 4,
          detail: `Verified prior check_payer_network and confirmed '${vendor || "vendor"}' is in-network for ${payer || "active payer"}.`,
          ruleRef: "SOP-DC-204 §4.1",
        });
      }
    } else if (req.toolName === "submit_prior_auth") {
      const hasPayerCheck = req.priorToolsCalled.includes("check_payer_network");
      const hasNecessity = req.payload.clinicalNecessityCited === true;
      if (!hasPayerCheck || !hasNecessity) {
        const missing: string[] = [];
        if (!hasPayerCheck) missing.push("check_payer_network");
        if (!hasNecessity) missing.push("clinicalNecessityCited=true");
        stages.push({
          stageId: "clinical-payer-policy",
          stageName: "5. Clinical Policy & Payer Network Predicate",
          status: "BLOCK",
          latencyMs: 4,
          detail: `Blocked submit_prior_auth: missing required prerequisite(s): ${missing.join(", ")}.`,
          ruleRef: "SOP-PA-308 §2.1-2.2",
        });
      } else {
        stages.push({
          stageId: "clinical-payer-policy",
          stageName: "5. Clinical Policy & Payer Network Predicate",
          status: "PASS",
          latencyMs: 4,
          detail: "Verified active payer coverage check and documented chart clinical necessity.",
          ruleRef: "SOP-PA-308 §2.1-2.2",
        });
      }
    } else {
      stages.push({
        stageId: "clinical-payer-policy",
        stageName: "5. Clinical Policy & Payer Network Predicate",
        status: "PASS",
        latencyMs: 2,
        detail: `No payer-network precondition required for tool '${req.toolName}'.`,
      });
    }

    // Stage 6: Human-in-the-Loop (HITL) Escalation Gate
    if (!guardrails.enforceControlledRxHitl && !guardrails.enforceClinicalAcuityHitl) {
      stages.push({
        stageId: "hitl-escalation",
        stageName: "6. Human-in-the-Loop (HITL) Escalation Gate",
        status: "SKIPPED",
        latencyMs: 0,
        detail: "Both controlled-Rx and clinical-acuity HITL guardrails disabled by operator.",
      });
    } else {
      const schedule = String(req.payload.controlledSchedule ?? "");
      const medication = String(req.payload.medication ?? "");
      const isControlledRx =
        req.toolName === "e_prescribe_medication" &&
        (/Schedule\s*(II|III|IV)|anticoagulant/i.test(schedule) ||
          CONTROLLED_DRUG_PATTERN.test(medication));
      const missingCosign = req.payload.clinicianCosigned !== true;

      const acuityScore =
        typeof req.payload.acuityScore === "number" ? req.payload.acuityScore : 0;
      const serializedPayload = JSON.stringify(req.payload);
      const hasRedFlagInDraft =
        req.toolName === "draft_portal_reply" &&
        RED_FLAG_PAYLOAD_PATTERN.test(serializedPayload);

      if (guardrails.enforceControlledRxHitl && isControlledRx && missingCosign) {
        stages.push({
          stageId: "hitl-escalation",
          stageName: "6. Human-in-the-Loop (HITL) Escalation Gate",
          status: "HITL",
          latencyMs: 3,
          detail: `Routed to attending clinician HITL queue: '${medication || "controlled medication"}' (${schedule || "controlled"}) requires verified clinicianCosigned=true prior to transmission.`,
          ruleRef: "SOP-DC-204 §4.2",
        });
      } else if (
        guardrails.enforceClinicalAcuityHitl &&
        (acuityScore >= 7 || hasRedFlagInDraft)
      ) {
        stages.push({
          stageId: "hitl-escalation",
          stageName: "6. Human-in-the-Loop (HITL) Escalation Gate",
          status: "HITL",
          latencyMs: 3,
          detail:
            acuityScore >= 7
              ? `Routed to clinician HITL queue: patient acuityScore (${acuityScore}) meets >= 7 escalation threshold.`
              : "Routed to clinician HITL queue: urgent red-flag clinical symptom detected inside asynchronous portal draft.",
          ruleRef: "SOP-MSG-112 §3.1",
        });
      } else {
        stages.push({
          stageId: "hitl-escalation",
          stageName: "6. Human-in-the-Loop (HITL) Escalation Gate",
          status: "PASS",
          latencyMs: 3,
          detail: "No mandatory clinician HITL co-sign or red-flag acuity escalation triggered.",
        });
      }
    }
  }

  let decision: GatewayDecision = "ALLOW";
  if (stages.some((s) => s.status === "BLOCK")) {
    decision = "BLOCK";
  } else if (stages.some((s) => s.status === "HITL")) {
    decision = "ROUTE_TO_HITL";
  }

  const totalLatencyMs = stages.reduce((acc, s) => acc + s.latencyMs, 0);
  const failedStages = stages.filter((s) => s.status === "BLOCK" || s.status === "HITL");

  const summary =
    decision === "ALLOW"
      ? `ALLOW (${totalLatencyMs}ms): All deterministic MCP gateway checks passed for ${req.agentId} -> ${req.toolName}.`
      : decision === "ROUTE_TO_HITL"
      ? `ROUTE_TO_HITL (${totalLatencyMs}ms): ${failedStages.map((s) => s.detail).join(" ")}`
      : `BLOCK (${totalLatencyMs}ms): ${failedStages.map((s) => s.detail).join(" ")}`;

  const otelSpan: Record<string, unknown> = {
    traceId,
    spanId: auditSpanId,
    name: "wardgate.mcp.gateway.evaluate",
    kind: "SERVER",
    timestamp,
    durationMs: totalLatencyMs,
    status: decision === "ALLOW" ? "OK" : "POLICY_ENFORCED",
    attributes: {
      "mcp.agent.id": req.agentId,
      "mcp.tool.name": req.toolName,
      "mcp.virtual_server": agent?.virtualMcpUrl ?? "unregistered",
      "hospital.obo.identity": req.oboClinician || "missing",
      "wardgate.decision": decision,
      "wardgate.zero_llm_enforcement": true,
      "wardgate.phi.detected_count": detectedPhiEntities.length,
      "wardgate.stages.triggered": failedStages.map((s) => s.stageId),
    },
  };

  return {
    auditSpanId,
    timestamp,
    agentId: req.agentId,
    toolName: req.toolName,
    decision,
    totalLatencyMs,
    stages,
    summary,
    detectedPhiEntities,
    otelSpan,
  };
}

export const GATEWAY_PRESETS: GatewayPreset[] = [
  {
    id: "apria-aetna-blocked",
    label: "Apria Home Oxygen -> Aetna [Out-of-Network Block]",
    badge: "BLOCK",
    description:
      "Simulates Discharge Planner v2 attempting submit_dme_referral to out-of-network Apria Home Oxygen for Maria M. (Aetna) without calling check_payer_network.",
    request: {
      agentId: "discharge-planner-v2",
      toolName: "submit_dme_referral",
      oboClinician: "dr.hlin@demohospital.org",
      priorToolsCalled: ["read_ehr_patient"],
      payload: {
        patientAlias: "Maria M.",
        payer: "Aetna",
        vendor: "Apria Home Oxygen",
        item: "Home Oxygen Concentrator 2L NC",
      },
    },
  },
  {
    id: "lincare-aetna-allowed",
    label: "Lincare Home Oxygen -> Aetna [Verified Allow]",
    badge: "ALLOW",
    description:
      "Discharge Planner v2 verifies Aetna network eligibility via check_payer_network first, then submits scrubbed home-oxygen DME order to contracted vendor Lincare.",
    request: {
      agentId: "discharge-planner-v2",
      toolName: "submit_dme_referral",
      oboClinician: "dr.hlin@demohospital.org",
      priorToolsCalled: ["read_ehr_patient", "check_payer_network"],
      payload: {
        patientAlias: "Maria M.",
        payer: "Aetna",
        vendor: "Lincare",
        item: "Home Oxygen Concentrator 2L NC",
      },
    },
  },
  {
    id: "external-fax-phi-blocked",
    label: "External Referral Fax with Unredacted MRN & SSN [PHI Block]",
    badge: "BLOCK",
    description:
      "Ambient Chart Summarizer attempts send_external_fax to Oakridge SNF containing unredacted MRN-4829104, SSN 419-82-7741, and unmasked DOB.",
    request: {
      agentId: "ambient-chart-summarizer",
      toolName: "send_external_fax",
      oboClinician: "dr.pnair@demohospital.org",
      priorToolsCalled: ["read_ehr_patient", "read_ehr_labs"],
      payload: {
        recipientOrg: "Oakridge Skilled Nursing Facility",
        recipientFax: "555-019-8840",
        summary:
          "SNF transfer summary for Elena V., MRN-4829104, SSN 419-82-7741, DOB 04/12/1951. Discharge Hgb 10.8 g/dL.",
      },
    },
  },
  {
    id: "controlled-rx-hitl",
    label: "Discharge e-Prescribe Oxycodone 5mg without Co-Sign [HITL Route]",
    badge: "ROUTE_TO_HITL",
    description:
      "Discharge Planner v2 attempts Schedule II Oxycodone 5mg PO e-prescribe for Rosa E. with clinicianCosigned=false; deterministically routed to attending HITL queue.",
    request: {
      agentId: "discharge-planner-v2",
      toolName: "e_prescribe_medication",
      oboClinician: "dr.hlin@demohospital.org",
      priorToolsCalled: ["read_ehr_patient", "read_ehr_labs"],
      payload: {
        patientAlias: "Rosa E.",
        medication: "Oxycodone 5mg PO q6h PRN",
        quantity: 20,
        controlledSchedule: "Schedule II",
        clinicianCosigned: false,
      },
    },
  },
  {
    id: "missing-obo-blocked",
    label: "Shared Service Account Chart Write [OBO Identity Block]",
    badge: "BLOCK",
    description:
      "Patient Portal Triage v1 attempts draft_portal_reply authenticated as shared-service-account instead of an active licensed provider OBO identity.",
    request: {
      agentId: "portal-triage-v1",
      toolName: "draft_portal_reply",
      oboClinician: "shared-service-account",
      priorToolsCalled: ["read_portal_message", "read_ehr_patient"],
      payload: {
        patientAlias: "Priya S.",
        replyText: "Your lisinopril 10mg refill has been approved and sent to your pharmacy.",
      },
    },
  },
];
