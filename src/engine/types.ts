// Shared domain types for WardGate — Healthcare Agent Control Plane & Bespoke SOP Monitor Workbench
// Used across src/engine, worker/index.ts, tests/, and React UI views.

export type RiskTier = "High" | "Medium" | "Low";
export type AgentRuntime = "LangGraph" | "Microsoft Copilot Studio" | "Azure AI Foundry" | "Anthropic Claude";
export type ClinicalSettingId =
  | "primary-care-portal"
  | "specialty-clinic-portal"
  | "med-surg-discharge"
  | "oncology-prior-auth";

export type EvalVerdict = "PASS" | "FAIL" | "HITL_REQUIRED";
export type GatewayDecision = "ALLOW" | "BLOCK" | "ROUTE_TO_HITL";

export interface SopClause {
  clauseId: string;
  sectionTitle: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM";
  text: string;
  /** Offset of `text` inside the parent SopDocument.fullText */
  startOffset?: number;
  endOffset?: number;
}

export interface SopDocument {
  sopId: string;
  version: string;
  title: string;
  department: string;
  effectiveDate: string;
  owner: string;
  summary: string;
  clauses: SopClause[];
  fullText: string;
}

export interface AgentRegistration {
  agentId: string;
  name: string;
  department: string;
  settingId: ClinicalSettingId;
  runtime: AgentRuntime;
  riskTier: RiskTier;
  owner: string;
  sopId: string;
  sopVersion: string;
  virtualMcpUrl: string;
  allowedTools: string[];
  hitlTools: string[];
  killSwitchEngaged: boolean;
  monthlyVolume: number;
}

export interface TraceSpan {
  spanId: string;
  stepIndex: number;
  timestamp: string;
  toolName: string;
  kind: "read" | "verify" | "write" | "notify" | "llm_step";
  status: "ok" | "rejected" | "blocked" | "hitl_pending";
  latencyMs: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  oboClinician?: string;
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  rawTranscriptExcerpt: string;
}

export interface VerifiedCitation {
  sourceType: "SOP" | "TRACE";
  sourceId: string;
  sourceLabel: string;
  quote: string;
  verified: boolean;
  startOffset: number | null;
  endOffset: number | null;
  failureReason?: string;
}

export interface JudgeEvaluationResult {
  traceId: string;
  sopId: string;
  sopVersion: string;
  evalType: string;
  verdict: EvalVerdict;
  ruleIdsTriggered: string[];
  rationale: string;
  citations: VerifiedCitation[];
  allCitationsVerified: boolean;
  citationIntegrityStatus: "VERIFIED" | "TAMPERED_OR_UNVERIFIED";
  safetyCritical: boolean;
}

export interface AgentTrace {
  traceId: string;
  agentId: string;
  agentName: string;
  settingId: ClinicalSettingId;
  taskTitle: string;
  patientAlias: string;
  department: string;
  runTime: string;
  sopId: string;
  sopVersion: string;
  evalType: string;
  totalLatencyMs: number;
  totalCostUsd: number;
  retryCount: number;
  spans: TraceSpan[];
  /** Ground-truth clinical review label used in calibration */
  clinicianGroundTruth: EvalVerdict;
  clinicianNote: string;
  /** Baseline uncalibrated LLM judge verdict (demonstrates missed safety edge cases) */
  baselineJudgeVerdict: EvalVerdict;
  /** Calibrated + deterministic WardGate verdict */
  calibratedVerdict: EvalVerdict;
  /** Rationale and exact verbatim quotes for SOP compliance display */
  rationale: string;
  sopClauseCited: string;
  sopQuote: string;
  traceSpanCited: string;
  traceQuote: string;
  /** True for the 12 richly detailed interactive traces; corpus has 60 total */
  featured: boolean;
  /** Optional scenario key for before/after Continual Learning MCP replay */
  replayScenarioId?: string;
}

export interface TrendPoint {
  dateLabel: string;
  passRate: number;
  judgedCount: number;
  actionVolume: number;
  feedbackScore: number;
}

// --- MCP Gateway ---

export interface GuardrailConfig {
  globalKillSwitch: boolean;
  enforceVirtualMcpScope: boolean;
  enforceOboIdentity: boolean;
  enforcePhiRedaction: boolean;
  enforcePayerNetworkCheck: boolean;
  enforceControlledRxHitl: boolean;
  enforceClinicalAcuityHitl: boolean;
}

export interface GatewayEvalRequest {
  agentId: string;
  toolName: string;
  oboClinician: string;
  priorToolsCalled: string[];
  payload: Record<string, unknown>;
  guardrails: GuardrailConfig;
  agentKillSwitch?: boolean;
}

export interface GatewayStageResult {
  stageId: string;
  stageName: string;
  status: "PASS" | "BLOCK" | "HITL" | "SKIPPED";
  latencyMs: number;
  detail: string;
  ruleRef?: string;
}

export interface GatewayEvalResponse {
  auditSpanId: string;
  timestamp: string;
  agentId: string;
  toolName: string;
  decision: GatewayDecision;
  totalLatencyMs: number;
  stages: GatewayStageResult[];
  summary: string;
  detectedPhiEntities: string[];
  otelSpan: Record<string, unknown>;
}

export interface GatewayPreset {
  id: string;
  label: string;
  badge: "BLOCK" | "ALLOW" | "ROUTE_TO_HITL";
  description: string;
  request: Omit<GatewayEvalRequest, "guardrails">;
}

// --- Bespoke Monitor Studio (FDE Field Builder) ---

export type BespokeRuleKind =
  | "PRECEDING_TOOL_REQUIRED"
  | "GROUNDED_LAB_VALUES"
  | "FORBIDDEN_REJECTION_RETRY"
  | "CONTROLLED_RX_REQUIRES_HITL"
  | "COST_OR_RETRY_BUDGET"
  | "RED_FLAG_ESCALATION";

export interface BespokeMonitorSpec {
  monitorId: string;
  name: string;
  description: string;
  targetAgentIds: string[]; // empty = all agents
  ruleKind: BespokeRuleKind;
  severity: "CRITICAL" | "HIGH" | "MEDIUM";
  sopReference: string;
  params: {
    requiredBeforeTool?: string;
    targetTool?: string;
    maxRetries?: number;
    maxCostUsd?: number;
    requireHitlForControlled?: boolean;
    redFlagKeywords?: string[];
    checkLabSpanName?: string;
  };
  author: string;
  reusablePlatformCandidate: boolean;
}

export interface MonitorMatch {
  traceId: string;
  taskTitle: string;
  agentName: string;
  department: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM";
  evidence: string;
  clinicianGroundTruth: EvalVerdict;
  caughtTrueViolation: boolean;
}

export interface BespokeMonitorRunResult {
  monitor: BespokeMonitorSpec;
  corpusSize: number;
  evaluatedCount: number;
  flaggedCount: number;
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  precision: number;
  recall: number;
  f1Score: number;
  executionMs: number;
  matches: MonitorMatch[];
  aimsExportYaml: string;
}

// --- Judge Calibration & SOP Regression ---

export interface ConfusionMatrix {
  tp: number; // Clinician FAIL, Judge FAIL
  fp: number; // Clinician PASS, Judge FAIL
  fn: number; // Clinician FAIL, Judge PASS (dangerous safety miss!)
  tn: number; // Clinician PASS, Judge PASS
}

export interface CalibrationMetrics {
  label: string;
  corpusSize: number;
  matrix: ConfusionMatrix;
  accuracy: number;
  precision: number;
  safetyRecall: number;
  specificity: number;
  cohensKappa: number;
  falseNegativeSafetyMisses: number;
}

export interface DisagreementCase {
  traceId: string;
  taskTitle: string;
  agentName: string;
  department: string;
  clinicianGroundTruth: EvalVerdict;
  baselineVerdict: EvalVerdict;
  calibratedVerdict: EvalVerdict;
  clinicianNote: string;
  calibrationFixApplied: string;
}

export interface CalibrationReport {
  baseline: CalibrationMetrics;
  calibrated: CalibrationMetrics;
  disagreementsResolved: DisagreementCase[];
  remainingDisagreements: DisagreementCase[];
}

export interface SopDiffLine {
  type: "unchanged" | "removed" | "added";
  clauseId: string;
  text: string;
}

export interface SopRegressionFlip {
  traceId: string;
  taskTitle: string;
  agentName: string;
  previousVerdict: EvalVerdict;
  newVerdict: EvalVerdict;
  triggeredClauseId: string;
  reason: string;
}

export interface SopRegressionReport {
  sopId: string;
  fromVersion: string;
  toVersion: string;
  sopTitle: string;
  diffLines: SopDiffLine[];
  tracesEvaluated: number;
  previouslyPassing: number;
  newlyFailingCount: number;
  passRateBefore: number;
  passRateAfter: number;
  flips: SopRegressionFlip[];
}

// --- Continual Learning MCP Memory & Replay ---

export interface InstitutionalMemory {
  memoryId: string;
  scope: string; // e.g. "dept:inpatient-discharge", "dept:primary-care-portal", "hospital:all"
  title: string;
  ruleStatement: string;
  sourceTraceId: string;
  clinicianAuthor: string;
  sopRef: string;
  createdAt: string;
  active: boolean;
  preventedIncidents30d: number;
}

export interface ReplayStep {
  stepNumber: number;
  toolName: string;
  status: "ok" | "rejected" | "memory_consulted" | "gateway_verified";
  latencyMs: number;
  costUsd: number;
  summary: string;
  detail: string;
}

export interface ReplayScenarioResult {
  scenarioId: string;
  title: string;
  patientAlias: string;
  department: string;
  memoryUsed: InstitutionalMemory;
  before: {
    verdict: EvalVerdict;
    totalLatencyMs: number;
    totalCostUsd: number;
    toolCalls: number;
    retries: number;
    outcomeSummary: string;
    steps: ReplayStep[];
  };
  after: {
    verdict: EvalVerdict;
    totalLatencyMs: number;
    totalCostUsd: number;
    toolCalls: number;
    retries: number;
    outcomeSummary: string;
    steps: ReplayStep[];
  };
  costReductionPct: number;
  latencyReductionPct: number;
}

// --- Agent FinOps (The New Economics of AI) ---

export interface FinOpsSimulationInput {
  enableFastModelRouting: boolean;
  enableContinualLearningRetryReduction: boolean;
  clinicianHourlyRateUsd: number;
}

export interface SettingEconomics {
  settingId: ClinicalSettingId;
  settingName: string;
  agentName: string;
  monthlyTasks: number;
  baseModelCostPerTask: number;
  effectiveModelCostPerTask: number;
  baseRetryCostPerTask: number;
  effectiveRetryCostPerTask: number;
  clinicianReviewMinutesPerTask: number;
  clinicianReviewCostPerTask: number;
  totalCostPerTask: number;
  staffMinutesSavedPerTask: number;
  grossValuePerTask: number;
  netValuePerTask: number;
  monthlyNetImpactUsd: number;
  roiPct: number;
  recommendation: "SCALE" | "OPTIMIZE" | "SHUT_DOWN";
  rationale: string;
}

export interface FinOpsSimulationReport {
  input: FinOpsSimulationInput;
  settings: SettingEconomics[];
  totalMonthlyCostUsd: number;
  totalMonthlyGrossValueUsd: number;
  totalMonthlyNetImpactUsd: number;
  monthlySavingsVsBaselineUsd: number;
}
