import { DEFAULT_BESPOKE_MONITORS, runBespokeMonitor } from "./bespokeMonitor.ts";
import { buildCalibrationReport } from "./calibration.ts";
import {
  getReplayScenario,
  INSTITUTIONAL_MEMORIES,
  REPLAY_SCENARIO_LIST,
  REPLAY_SCENARIOS,
} from "./continualMemory.ts";
import { DEFAULT_FINOPS_INPUT, simulateFinOps } from "./finops.ts";
import {
  DEFAULT_GUARDRAILS,
  evaluateGatewayCall,
  GATEWAY_PRESETS,
  PAYER_IN_NETWORK_DME_VENDORS,
} from "./mcpGateway.ts";
import {
  evaluateSpansAgainstSop,
  evaluateTrace,
  extractLabValuesFromText,
  findUngroundedLabsInTrace,
  isValidClinicianObo,
  runSopRegression,
  verifyCitation,
} from "./sopEvaluator.ts";
import {
  getSopClause,
  getSopDocument,
  getSopVersions,
  SOP_DOCUMENTS,
  SOP_REGRESSION_PAIRS,
} from "./sops.ts";
import { AGENT_MAP, AGENTS, getTraceById, TRACE_MAP, TRACES, TREND_POINTS } from "./traces.ts";
import type {
  AgentRegistration,
  AgentTrace,
  BespokeMonitorSpec,
  CalibrationReport,
  FinOpsSimulationReport,
  GatewayPreset,
  InstitutionalMemory,
  ReplayScenarioResult,
  SopDocument,
  TrendPoint,
} from "./types.ts";

export * from "./types.ts";
export {
  AGENT_MAP,
  AGENTS,
  buildCalibrationReport,
  DEFAULT_BESPOKE_MONITORS,
  DEFAULT_FINOPS_INPUT,
  DEFAULT_GUARDRAILS,
  evaluateGatewayCall,
  evaluateSpansAgainstSop,
  evaluateTrace,
  extractLabValuesFromText,
  findUngroundedLabsInTrace,
  GATEWAY_PRESETS,
  getReplayScenario,
  getSopClause,
  getSopDocument,
  getSopVersions,
  getTraceById,
  INSTITUTIONAL_MEMORIES,
  isValidClinicianObo,
  PAYER_IN_NETWORK_DME_VENDORS,
  REPLAY_SCENARIO_LIST,
  REPLAY_SCENARIOS,
  runBespokeMonitor,
  runSopRegression,
  simulateFinOps,
  SOP_DOCUMENTS,
  SOP_REGRESSION_PAIRS,
  TRACE_MAP,
  TRACES,
  TREND_POINTS,
  verifyCitation,
};

export interface CorpusSummary {
  total: number;
  passed: number;
  failed: number;
  hitlRequired: number;
  passRate: number;
  thresholdPct: number;
}

export interface BootstrapPayload {
  agents: AgentRegistration[];
  sops: SopDocument[];
  featuredTraces: AgentTrace[];
  corpusSummary: CorpusSummary;
  trendPoints: TrendPoint[];
  presets: GatewayPreset[];
  defaultMonitors: BespokeMonitorSpec[];
  memories: InstitutionalMemory[];
  replayScenarios: ReplayScenarioResult[];
  defaultCalibration: CalibrationReport;
  defaultFinops: FinOpsSimulationReport;
}

export function buildBootstrapPayload(): BootstrapPayload {
  const featuredTraces = TRACES.filter((t) => t.featured);
  let passed = 0;
  let failed = 0;
  let hitlRequired = 0;

  for (const trace of TRACES) {
    if (trace.calibratedVerdict === "PASS") passed += 1;
    else if (trace.calibratedVerdict === "FAIL") failed += 1;
    else hitlRequired += 1;
  }

  const total = TRACES.length;
  const passRate = total > 0 ? Number(((passed / total) * 100).toFixed(1)) : 0;

  return {
    agents: AGENTS,
    sops: SOP_DOCUMENTS,
    featuredTraces,
    corpusSummary: {
      total,
      passed,
      failed,
      hitlRequired,
      passRate,
      thresholdPct: 80,
    },
    trendPoints: TREND_POINTS,
    presets: GATEWAY_PRESETS,
    defaultMonitors: DEFAULT_BESPOKE_MONITORS,
    memories: INSTITUTIONAL_MEMORIES,
    replayScenarios: REPLAY_SCENARIO_LIST,
    defaultCalibration: buildCalibrationReport(),
    defaultFinops: simulateFinOps(DEFAULT_FINOPS_INPUT),
  };
}
