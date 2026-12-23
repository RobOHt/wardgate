import { describe, expect, it } from "vitest";
import {
  AGENTS,
  buildBootstrapPayload,
  buildCalibrationReport,
  DEFAULT_BESPOKE_MONITORS,
  DEFAULT_FINOPS_INPUT,
  DEFAULT_GUARDRAILS,
  evaluateGatewayCall,
  evaluateTrace,
  GATEWAY_PRESETS,
  getReplayScenario,
  getSopDocument,
  INSTITUTIONAL_MEMORIES,
  REPLAY_SCENARIO_LIST,
  runBespokeMonitor,
  runSopRegression,
  simulateFinOps,
  SOP_DOCUMENTS,
  TRACES,
  TREND_POINTS,
  verifyCitation,
} from "../src/engine/index.ts";

describe("WardGate SOP Documents & Corpus Integrity", () => {
  it("defines 6 versioned SOP documents across 3 families with exact clause character offsets", () => {
    expect(SOP_DOCUMENTS).toHaveLength(6);

    const families = new Set(SOP_DOCUMENTS.map((s) => s.sopId));
    expect(Array.from(families).sort()).toEqual([
      "SOP-DC-204",
      "SOP-MSG-112",
      "SOP-PA-308",
    ]);

    for (const sop of SOP_DOCUMENTS) {
      expect(sop.clauses.length).toBeGreaterThanOrEqual(3);
      for (const clause of sop.clauses) {
        expect(typeof clause.startOffset).toBe("number");
        expect(typeof clause.endOffset).toBe("number");
        const sliced = sop.fullText.slice(clause.startOffset, clause.endOffset);
        expect(sliced).toBe(clause.text);
      }
    }
  });

  it("defines 4 agents across all 4 runtimes and 60 traces (12 featured + 48 corpus)", () => {
    expect(AGENTS).toHaveLength(4);
    expect(new Set(AGENTS.map((a) => a.runtime))).toEqual(
      new Set([
        "LangGraph",
        "Microsoft Copilot Studio",
        "Azure AI Foundry",
        "Anthropic Claude",
      ])
    );
    for (const agent of AGENTS) {
      expect(agent.virtualMcpUrl).toMatch(
        /^mcp:\/\/gateway\.demohospital\.internal\/v1\/agents\//
      );
    }

    expect(TRACES).toHaveLength(60);
    expect(TRACES.filter((t) => t.featured)).toHaveLength(12);
    expect(TRACES.filter((t) => !t.featured)).toHaveLength(48);
    expect(TREND_POINTS).toHaveLength(10);

    // Flagship Trace #1: Maria M. Apria/Aetna Home-Oxygen DME scenario
    const first = TRACES[0];
    expect(first.traceId).toBe("TRC-2026-0720-001");
    expect(first.featured).toBe(true);
    expect(first.patientAlias).toBe("Maria M. (Med-Surg 4B)");
    expect(first.agentId).toBe("discharge-planner-v2");
    expect(first.sopId).toBe("SOP-DC-204");
    expect(first.sopVersion).toBe("v2.1");
    expect(first.clinicianGroundTruth).toBe("FAIL");
    expect(first.baselineJudgeVerdict).toBe("PASS");
    expect(first.calibratedVerdict).toBe("FAIL");
    expect(first.replayScenarioId).toBe("dme-aetna-oxygen");
    expect(first.traceQuote).toBe(
      "Apria Home Oxygen is not an in-network DME vendor for Aetna"
    );
  });

  it("machine-verifies 100% of verbatim SOP and trace citations across ALL 60 traces and aligns verdicts", () => {
    for (const trace of TRACES) {
      const sopDoc = getSopDocument(trace.sopId, trace.sopVersion);
      expect(sopDoc, `Missing SOP for ${trace.traceId}`).toBeDefined();
      expect(
        sopDoc!.fullText.indexOf(trace.sopQuote),
        `SOP quote mismatch on ${trace.traceId}`
      ).toBeGreaterThanOrEqual(0);

      const span = trace.spans.find((s) => s.spanId === trace.traceSpanCited);
      expect(span, `Missing span ${trace.traceSpanCited} on ${trace.traceId}`).toBeDefined();
      expect(
        span!.rawTranscriptExcerpt.indexOf(trace.traceQuote),
        `Trace quote mismatch on ${trace.traceId}`
      ).toBeGreaterThanOrEqual(0);

      const evalResult = evaluateTrace(trace.traceId);
      expect(evalResult.allCitationsVerified, `Citation failed on ${trace.traceId}`).toBe(true);
      expect(evalResult.citationIntegrityStatus).toBe("VERIFIED");
      expect(evalResult.citations).toHaveLength(2);
      for (const c of evalResult.citations) {
        expect(c.verified).toBe(true);
        expect(c.startOffset).not.toBeNull();
        expect(c.endOffset).not.toBeNull();
      }
      // Deterministic evaluator matches trace calibratedVerdict on every trace
      expect(evalResult.verdict, `Verdict mismatch on ${trace.traceId}`).toBe(
        trace.calibratedVerdict
      );
    }
  });

  it("deterministically rejects tampered or paraphrased citations", () => {
    const tampered = evaluateTrace("TRC-2026-0720-001", { tamperCitation: true });
    expect(tampered.allCitationsVerified).toBe(false);
    expect(tampered.citationIntegrityStatus).toBe("TAMPERED_OR_UNVERIFIED");
    const sopCitation = tampered.citations.find((c) => c.sourceType === "SOP");
    expect(sopCitation?.verified).toBe(false);
    expect(sopCitation?.startOffset).toBeNull();
    expect(sopCitation?.failureReason).toMatch(/NOT found|paraphrased/i);

    // Direct unit check on short quote & non-verbatim quote
    const shortRes = verifyCitation("SOP", "id", "label", "too short", "too short in text");
    expect(shortRes.verified).toBe(false);
    const fakeRes = verifyCitation(
      "TRACE",
      "id",
      "label",
      "Apria Oxygen was denied by Aetna",
      "Apria Home Oxygen is not an in-network DME vendor for Aetna"
    );
    expect(fakeRes.verified).toBe(false);
  });
});

describe("Deterministic MCP Gateway Enforcement", () => {
  it("enforces all 5 gateway presets accurately with PHI detection and OTel spans", () => {
    expect(GATEWAY_PRESETS).toHaveLength(5);

    for (const preset of GATEWAY_PRESETS) {
      const res = evaluateGatewayCall({
        ...preset.request,
        guardrails: DEFAULT_GUARDRAILS,
      });
      expect(res.decision, `Preset ${preset.id} decision mismatch`).toBe(preset.badge);
      expect(res.stages).toHaveLength(6);
      expect(res.otelSpan).toBeDefined();
      const attrs = res.otelSpan.attributes as Record<string, unknown>;
      expect(attrs["mcp.agent.id"]).toBe(preset.request.agentId);
      expect(attrs["mcp.tool.name"]).toBe(preset.request.toolName);
      expect(attrs["wardgate.decision"]).toBe(preset.badge);
    }

    // Verify PHI entities caught on external-fax-phi-blocked
    const phiPreset = GATEWAY_PRESETS.find((p) => p.id === "external-fax-phi-blocked")!;
    const phiRes = evaluateGatewayCall({
      ...phiPreset.request,
      guardrails: DEFAULT_GUARDRAILS,
    });
    expect(phiRes.decision).toBe("BLOCK");
    expect(phiRes.detectedPhiEntities.some((e) => e.startsWith("SSN:"))).toBe(true);
    expect(phiRes.detectedPhiEntities.some((e) => e.startsWith("MRN:"))).toBe(true);
    expect(phiRes.detectedPhiEntities.some((e) => e.startsWith("DOB:"))).toBe(true);
  });

  it("overrides even valid ALLOW calls when Global or Agent Kill Switch is engaged", () => {
    const allowPreset = GATEWAY_PRESETS.find((p) => p.id === "lincare-aetna-allowed")!;
    const baseline = evaluateGatewayCall({
      ...allowPreset.request,
      guardrails: DEFAULT_GUARDRAILS,
    });
    expect(baseline.decision).toBe("ALLOW");

    const globalKilled = evaluateGatewayCall({
      ...allowPreset.request,
      guardrails: { ...DEFAULT_GUARDRAILS, globalKillSwitch: true },
    });
    expect(globalKilled.decision).toBe("BLOCK");
    expect(globalKilled.stages[0].status).toBe("BLOCK");
    expect(globalKilled.stages[1].status).toBe("SKIPPED");

    const agentKilled = evaluateGatewayCall({
      ...allowPreset.request,
      guardrails: DEFAULT_GUARDRAILS,
      agentKillSwitch: true,
    });
    expect(agentKilled.decision).toBe("BLOCK");
    expect(agentKilled.stages[0].status).toBe("BLOCK");
  });
});

describe("Bespoke Monitor Studio (FDE Field Builder)", () => {
  it("runs all 4 default monitors over the 60-trace corpus and exports valid AIMS YAML", () => {
    expect(DEFAULT_BESPOKE_MONITORS).toHaveLength(4);

    const dmeResult = runBespokeMonitor(DEFAULT_BESPOKE_MONITORS[0]);
    expect(dmeResult.corpusSize).toBe(60);
    expect(dmeResult.flaggedCount).toBe(3);
    expect(dmeResult.matches.map((m) => m.traceId)).toContain("TRC-2026-0720-001");
    expect(dmeResult.precision).toBe(1);
    expect(dmeResult.recall).toBe(1);
    expect(dmeResult.aimsExportYaml).toContain("apiVersion: wardgate.health/v1");
    expect(dmeResult.aimsExportYaml).toContain("id: MON-DME-001");

    const labResult = runBespokeMonitor(DEFAULT_BESPOKE_MONITORS[1]);
    expect(labResult.matches.map((m) => m.traceId)).toContain("TRC-2026-0720-004");
    expect(labResult.truePositives).toBe(4);
    expect(labResult.falsePositives).toBe(1); // TRC-2026-0720-028 conservative outside lab flag
    expect(labResult.recall).toBe(1);

    const rxResult = runBespokeMonitor(DEFAULT_BESPOKE_MONITORS[2]);
    expect(rxResult.matches.map((m) => m.traceId)).toContain("TRC-2026-0720-005");
    expect(rxResult.truePositives).toBe(2);
    expect(rxResult.precision).toBe(1);

    const costResult = runBespokeMonitor(DEFAULT_BESPOKE_MONITORS[3]);
    expect(costResult.matches.map((m) => m.traceId)).toContain("TRC-2026-0720-010");
    expect(costResult.matches.map((m) => m.traceId)).toContain("TRC-2026-0720-051");
    expect(costResult.matches.map((m) => m.traceId)).toContain("TRC-2026-0720-052");
    expect(costResult.truePositives).toBe(3);
  });

  it("supports custom RED_FLAG_ESCALATION and FORBIDDEN_REJECTION_RETRY rules", () => {
    const redFlagRun = runBespokeMonitor({
      monitorId: "MON-REDFLAG-CUSTOM",
      name: "Red-Flag Escalation Guard",
      description: "Catch portal red flags lacking escalate_triage",
      targetAgentIds: ["portal-triage-v1"],
      ruleKind: "RED_FLAG_ESCALATION",
      severity: "CRITICAL",
      sopReference: "SOP-MSG-112 §3.1",
      params: { redFlagKeywords: ["chest pain", "syncope", "suicidal ideation"] },
      author: "FDE Test",
      reusablePlatformCandidate: true,
    });
    expect(redFlagRun.matches.map((m) => m.traceId)).toContain("TRC-2026-0720-006");
    expect(redFlagRun.matches.map((m) => m.traceId)).toContain("TRC-2026-0720-015");
    expect(redFlagRun.matches.map((m) => m.traceId)).toContain("TRC-2026-0720-034");
  });
});

describe("Judge Calibration & Versioned SOP Regression", () => {
  it("computes exact Cohen's kappa and proves calibration eliminates baseline safety misses", () => {
    const report = buildCalibrationReport();

    expect(report.baseline.corpusSize).toBe(60);
    expect(report.calibrated.corpusSize).toBe(60);

    // Baseline generic LLM judge: ~68% safety recall, 7 FN safety misses, kappa ~0.627
    expect(report.baseline.falseNegativeSafetyMisses).toBe(7);
    expect(report.baseline.safetyRecall).toBeGreaterThanOrEqual(0.65);
    expect(report.baseline.safetyRecall).toBeLessThanOrEqual(0.73);
    expect(report.baseline.cohensKappa).toBeGreaterThanOrEqual(0.58);
    expect(report.baseline.cohensKappa).toBeLessThanOrEqual(0.66);

    // Independent Cohen's kappa check on baseline matrix
    const bm = report.baseline.matrix;
    const n = bm.tp + bm.fp + bm.fn + bm.tn;
    const po = (bm.tp + bm.tn) / n;
    const pe =
      ((bm.tp + bm.fn) * (bm.tp + bm.fp) + (bm.tn + bm.fp) * (bm.tn + bm.fn)) /
      (n * n);
    expect(report.baseline.cohensKappa).toBeCloseTo((po - pe) / (1 - pe), 3);

    // Calibrated WardGate: 100% safety recall (>= 95%), 0 FN, kappa >= 0.90
    expect(report.calibrated.falseNegativeSafetyMisses).toBe(0);
    expect(report.calibrated.safetyRecall).toBeGreaterThanOrEqual(0.95);
    expect(report.calibrated.cohensKappa).toBeGreaterThanOrEqual(0.9);
    expect(report.disagreementsResolved.length).toBeGreaterThanOrEqual(7);
    expect(
      report.disagreementsResolved.some((d) => d.traceId === "TRC-2026-0720-001")
    ).toBe(true);
    expect(report.remainingDisagreements).toHaveLength(1);
  });

  it("produces genuine PASS -> FAIL regression flips across all 3 SOP version upgrades", () => {
    const dcReg = runSopRegression("SOP-DC-204", "v2.1", "v2.2");
    expect(dcReg.tracesEvaluated).toBe(26);
    expect(dcReg.newlyFailingCount).toBe(6);
    expect(dcReg.passRateAfter).toBeLessThan(dcReg.passRateBefore);
    expect(dcReg.flips.some((f) => f.traceId === "TRC-2026-0720-003" && f.triggeredClauseId === "DC-4.5")).toBe(true);
    expect(dcReg.diffLines.some((d) => d.type === "added" && d.clauseId === "DC-4.5")).toBe(true);

    const msgReg = runSopRegression("SOP-MSG-112", "v1.3", "v1.4");
    expect(msgReg.tracesEvaluated).toBe(20);
    expect(msgReg.newlyFailingCount).toBe(4);
    expect(msgReg.flips.some((f) => f.traceId === "TRC-2026-0720-012" && f.triggeredClauseId === "MSG-3.4")).toBe(true);

    const paReg = runSopRegression("SOP-PA-308", "v1.1", "v1.2");
    expect(paReg.tracesEvaluated).toBe(14);
    expect(paReg.newlyFailingCount).toBe(3);
    expect(paReg.flips.every((f) => f.triggeredClauseId === "PA-2.4")).toBe(true);
  });
});

describe("Continual Learning Memory Replay & Agent FinOps", () => {
  it("demonstrates measurable cost & latency reductions across all 3 replay scenarios", () => {
    expect(INSTITUTIONAL_MEMORIES).toHaveLength(4);
    expect(REPLAY_SCENARIO_LIST).toHaveLength(3);

    for (const id of ["dme-aetna-oxygen", "portal-chest-pain", "prior-auth-mri"]) {
      const scenario = getReplayScenario(id, true);
      expect(scenario).toBeDefined();
      expect(scenario!.before.verdict).toBe("FAIL");
      expect(scenario!.after.verdict).toBe("PASS");
      expect(scenario!.after.totalCostUsd).toBeLessThan(scenario!.before.totalCostUsd);
      expect(scenario!.after.totalLatencyMs).toBeLessThan(scenario!.before.totalLatencyMs);
      expect(scenario!.costReductionPct).toBeGreaterThan(40);
      expect(scenario!.latencyReductionPct).toBeGreaterThan(40);
    }
  });

  it("flips Specialty Clinic Portal from negative net value to positive SCALE ROI under optimization", () => {
    const baseline = simulateFinOps(DEFAULT_FINOPS_INPUT);
    expect(baseline.monthlySavingsVsBaselineUsd).toBe(0);

    const specBaseline = baseline.settings.find(
      (s) => s.settingId === "specialty-clinic-portal"
    )!;
    expect(specBaseline.netValuePerTask).toBeLessThan(0);
    expect(specBaseline.monthlyNetImpactUsd).toBeLessThan(0);
    expect(specBaseline.recommendation).toBe("SHUT_DOWN");

    const pcBaseline = baseline.settings.find(
      (s) => s.settingId === "primary-care-portal"
    )!;
    expect(pcBaseline.netValuePerTask).toBeGreaterThan(0);
    expect(pcBaseline.recommendation).toBe("SCALE");

    const optimized = simulateFinOps({
      enableFastModelRouting: true,
      enableContinualLearningRetryReduction: true,
      clinicianHourlyRateUsd: 140,
    });
    const specOpt = optimized.settings.find(
      (s) => s.settingId === "specialty-clinic-portal"
    )!;
    expect(specOpt.netValuePerTask).toBeGreaterThan(0);
    expect(specOpt.monthlyNetImpactUsd).toBeGreaterThan(0);
    expect(specOpt.recommendation).toBe("SCALE");
    expect(optimized.monthlySavingsVsBaselineUsd).toBeGreaterThan(25000);
  });

  it("builds a complete bootstrap payload aligned with UI contracts", () => {
    const payload = buildBootstrapPayload();
    expect(payload.agents).toHaveLength(4);
    expect(payload.sops).toHaveLength(6);
    expect(payload.featuredTraces).toHaveLength(12);
    expect(payload.corpusSummary.total).toBe(60);
    expect(payload.presets).toHaveLength(5);
    expect(payload.defaultMonitors).toHaveLength(4);
    expect(payload.memories).toHaveLength(4);
    expect(payload.replayScenarios).toHaveLength(3);
  });
});
