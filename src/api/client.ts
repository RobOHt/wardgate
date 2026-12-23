import type {
  AgentRegistration,
  AgentTrace,
  BespokeMonitorRunResult,
  BespokeMonitorSpec,
  CalibrationReport,
  FinOpsSimulationInput,
  FinOpsSimulationReport,
  GatewayEvalRequest,
  GatewayEvalResponse,
  GatewayPreset,
  InstitutionalMemory,
  JudgeEvaluationResult,
  ReplayScenarioResult,
  SopDocument,
  SopRegressionReport,
  TrendPoint,
} from "../engine/types";

export interface HealthResponse {
  ok: boolean;
  service: string;
  version: string;
  corpusSize: number;
  featuredTraces: number;
  sopCount: number;
  agentCount: number;
  timestamp: string;
}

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

export interface ApiTelemetry {
  lastLatencyMs: number | null;
  lastEndpoint: string | null;
  online: boolean;
  errorCount: number;
}

type TelemetryListener = (telemetry: ApiTelemetry) => void;

const telemetryState: ApiTelemetry = {
  lastLatencyMs: null,
  lastEndpoint: null,
  online: true,
  errorCount: 0,
};

const listeners = new Set<TelemetryListener>();

function emitTelemetry(): void {
  const snapshot: ApiTelemetry = { ...telemetryState };
  for (const listener of listeners) {
    listener(snapshot);
  }
}

export function getApiTelemetry(): ApiTelemetry {
  return { ...telemetryState };
}

export function subscribeApiTelemetry(listener: TelemetryListener): () => void {
  listeners.add(listener);
  listener({ ...telemetryState });
  return () => {
    listeners.delete(listener);
  };
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const start = performance.now();
  try {
    const response = await fetch(path, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
    const elapsed = Math.max(1, Math.round(performance.now() - start));

    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const body = (await response.json()) as { error?: string; message?: string };
        if (body.error || body.message) {
          detail = body.error ?? body.message ?? detail;
        }
      } catch {
        // Ignore JSON parse errors on error bodies
      }
      telemetryState.lastLatencyMs = elapsed;
      telemetryState.lastEndpoint = path;
      telemetryState.errorCount += 1;
      emitTelemetry();
      throw new Error(`API error on ${path}: ${detail}`);
    }

    const data = (await response.json()) as T;
    telemetryState.lastLatencyMs = elapsed;
    telemetryState.lastEndpoint = path;
    telemetryState.online = true;
    emitTelemetry();
    return data;
  } catch (err) {
    const elapsed = Math.max(1, Math.round(performance.now() - start));
    telemetryState.lastLatencyMs = elapsed;
    telemetryState.lastEndpoint = path;
    if (err instanceof TypeError) {
      telemetryState.online = false;
    }
    telemetryState.errorCount += 1;
    emitTelemetry();
    throw err;
  }
}

export function fetchHealth(): Promise<HealthResponse> {
  return apiRequest<HealthResponse>("/api/health", { method: "GET" });
}

export function fetchBootstrap(): Promise<BootstrapPayload> {
  return apiRequest<BootstrapPayload>("/api/bootstrap", { method: "GET" });
}

export function evaluateTrace(payload: {
  traceId: string;
  tamperCitation?: boolean;
  overrideSopVersion?: string;
}): Promise<JudgeEvaluationResult> {
  return apiRequest<JudgeEvaluationResult>("/api/evaluate-trace", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function evaluateGateway(payload: GatewayEvalRequest): Promise<GatewayEvalResponse> {
  return apiRequest<GatewayEvalResponse>("/api/gateway/evaluate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function runBespokeMonitor(monitor: BespokeMonitorSpec): Promise<BespokeMonitorRunResult> {
  return apiRequest<BespokeMonitorRunResult>("/api/monitors/run", {
    method: "POST",
    body: JSON.stringify({ monitor }),
  });
}

export function runSopRegression(payload: {
  sopId: string;
  fromVersion: string;
  toVersion: string;
}): Promise<SopRegressionReport> {
  return apiRequest<SopRegressionReport>("/api/sops/regression", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchCalibrationReport(payload?: {
  includeClinicalRules?: boolean;
}): Promise<CalibrationReport> {
  return apiRequest<CalibrationReport>("/api/calibration/report", {
    method: "POST",
    body: JSON.stringify(payload ?? { includeClinicalRules: true }),
  });
}

export function runMemoryReplay(payload: {
  scenarioId: string;
  memoryEnabled: boolean;
}): Promise<ReplayScenarioResult> {
  return apiRequest<ReplayScenarioResult>("/api/memory/replay", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function simulateFinOps(input: FinOpsSimulationInput): Promise<FinOpsSimulationReport> {
  return apiRequest<FinOpsSimulationReport>("/api/finops/simulate", {
    method: "POST",
    body: JSON.stringify(input),
  });
}
