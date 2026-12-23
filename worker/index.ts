import type { ExportedHandler, Fetcher } from "@cloudflare/workers-types";
import {
  AGENTS,
  buildBootstrapPayload,
  buildCalibrationReport,
  DEFAULT_BESPOKE_MONITORS,
  DEFAULT_GUARDRAILS,
  evaluateGatewayCall,
  evaluateTrace,
  getReplayScenario,
  getSopDocument,
  getTraceById,
  runBespokeMonitor,
  runSopRegression,
  simulateFinOps,
  SOP_DOCUMENTS,
  TRACES,
} from "../src/engine/index.ts";
import type {
  BespokeMonitorSpec,
  BespokeRuleKind,
  FinOpsSimulationInput,
  GatewayEvalRequest,
  GuardrailConfig,
} from "../src/engine/types.ts";

export interface Env {
  ASSETS: Fetcher;
}

const VALID_RULE_KINDS = new Set<BespokeRuleKind>([
  "PRECEDING_TOOL_REQUIRED",
  "GROUNDED_LAB_VALUES",
  "FORBIDDEN_REJECTION_RETRY",
  "CONTROLLED_RX_REQUIRES_HITL",
  "COST_OR_RETRY_BUDGET",
  "RED_FLAG_ESCALATION",
]);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}

function errorResponse(message: string, status = 400): Response {
  return jsonResponse({ error: message, status }, status);
}

async function parseJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const data: unknown = await request.json();
    if (typeof data !== "object" || data === null || Array.isArray(data)) {
      return null;
    }
    return data as Record<string, unknown>;
  } catch {
    return null;
  }
}

function normalizeGuardrails(raw: unknown): GuardrailConfig {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ...DEFAULT_GUARDRAILS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    globalKillSwitch:
      typeof obj.globalKillSwitch === "boolean"
        ? obj.globalKillSwitch
        : DEFAULT_GUARDRAILS.globalKillSwitch,
    enforceVirtualMcpScope:
      typeof obj.enforceVirtualMcpScope === "boolean"
        ? obj.enforceVirtualMcpScope
        : DEFAULT_GUARDRAILS.enforceVirtualMcpScope,
    enforceOboIdentity:
      typeof obj.enforceOboIdentity === "boolean"
        ? obj.enforceOboIdentity
        : DEFAULT_GUARDRAILS.enforceOboIdentity,
    enforcePhiRedaction:
      typeof obj.enforcePhiRedaction === "boolean"
        ? obj.enforcePhiRedaction
        : DEFAULT_GUARDRAILS.enforcePhiRedaction,
    enforcePayerNetworkCheck:
      typeof obj.enforcePayerNetworkCheck === "boolean"
        ? obj.enforcePayerNetworkCheck
        : DEFAULT_GUARDRAILS.enforcePayerNetworkCheck,
    enforceControlledRxHitl:
      typeof obj.enforceControlledRxHitl === "boolean"
        ? obj.enforceControlledRxHitl
        : DEFAULT_GUARDRAILS.enforceControlledRxHitl,
    enforceClinicalAcuityHitl:
      typeof obj.enforceClinicalAcuityHitl === "boolean"
        ? obj.enforceClinicalAcuityHitl
        : DEFAULT_GUARDRAILS.enforceClinicalAcuityHitl,
  };
}

function isBespokeMonitorSpec(raw: unknown): raw is BespokeMonitorSpec {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.monitorId === "string" &&
    obj.monitorId.trim().length > 0 &&
    typeof obj.name === "string" &&
    obj.name.trim().length > 0 &&
    typeof obj.ruleKind === "string" &&
    VALID_RULE_KINDS.has(obj.ruleKind as BespokeRuleKind) &&
    Array.isArray(obj.targetAgentIds) &&
    typeof obj.params === "object" &&
    obj.params !== null &&
    !Array.isArray(obj.params)
  );
}

export async function handleApiRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      },
    });
  }

  // 1. GET /api/health
  if (path === "/api/health" && method === "GET") {
    return jsonResponse({
      ok: true,
      service: "wardgate-control-plane",
      version: "1.0.0",
      corpusSize: TRACES.length,
      featuredTraces: TRACES.filter((t) => t.featured).length,
      sopCount: SOP_DOCUMENTS.length,
      agentCount: AGENTS.length,
      timestamp: new Date().toISOString(),
    });
  }

  // 2. GET /api/bootstrap
  if (path === "/api/bootstrap" && method === "GET") {
    return jsonResponse(buildBootstrapPayload());
  }

  // 3. POST /api/evaluate-trace
  if (path === "/api/evaluate-trace" && method === "POST") {
    const body = await parseJsonObject(request);
    if (!body) return errorResponse("Invalid JSON body.", 400);

    const traceId = body.traceId;
    if (typeof traceId !== "string" || traceId.trim().length === 0) {
      return errorResponse("Field 'traceId' (non-empty string) is required.", 400);
    }

    const trace = getTraceById(traceId);
    if (!trace) {
      return errorResponse(`Trace '${traceId}' not found.`, 404);
    }

    const tamperCitation =
      typeof body.tamperCitation === "boolean" ? body.tamperCitation : false;
    const overrideSopVersion =
      typeof body.overrideSopVersion === "string" && body.overrideSopVersion.trim().length > 0
        ? body.overrideSopVersion.trim()
        : undefined;

    if (overrideSopVersion && !getSopDocument(trace.sopId, overrideSopVersion)) {
      return errorResponse(
        `SOP version '${overrideSopVersion}' not found for ${trace.sopId}.`,
        404
      );
    }

    const result = evaluateTrace(traceId, { tamperCitation, overrideSopVersion });
    return jsonResponse(result);
  }

  // 4. POST /api/gateway/evaluate
  if (path === "/api/gateway/evaluate" && method === "POST") {
    const body = await parseJsonObject(request);
    if (!body) return errorResponse("Invalid JSON body.", 400);

    if (typeof body.agentId !== "string" || body.agentId.trim().length === 0) {
      return errorResponse("Field 'agentId' (non-empty string) is required.", 400);
    }
    if (typeof body.toolName !== "string" || body.toolName.trim().length === 0) {
      return errorResponse("Field 'toolName' (non-empty string) is required.", 400);
    }
    if (
      typeof body.payload !== "object" ||
      body.payload === null ||
      Array.isArray(body.payload)
    ) {
      return errorResponse("Field 'payload' (JSON object) is required.", 400);
    }

    const gatewayReq: GatewayEvalRequest = {
      agentId: body.agentId.trim(),
      toolName: body.toolName.trim(),
      oboClinician: typeof body.oboClinician === "string" ? body.oboClinician : "",
      priorToolsCalled: Array.isArray(body.priorToolsCalled)
        ? body.priorToolsCalled.filter((v): v is string => typeof v === "string")
        : [],
      payload: body.payload as Record<string, unknown>,
      guardrails: normalizeGuardrails(body.guardrails),
      agentKillSwitch:
        typeof body.agentKillSwitch === "boolean" ? body.agentKillSwitch : undefined,
    };

    const result = evaluateGatewayCall(gatewayReq);
    return jsonResponse(result);
  }

  // 5. POST /api/monitors/run
  if (path === "/api/monitors/run" && method === "POST") {
    const body = await parseJsonObject(request);
    if (!body) return errorResponse("Invalid JSON body.", 400);

    let spec: BespokeMonitorSpec | undefined;

    if (typeof body.monitorId === "string" && !("ruleKind" in body) && !("monitor" in body)) {
      spec = DEFAULT_BESPOKE_MONITORS.find((m) => m.monitorId === body.monitorId);
      if (!spec) {
        return errorResponse(`Monitor '${body.monitorId}' not found.`, 404);
      }
    } else if ("monitor" in body && isBespokeMonitorSpec(body.monitor)) {
      spec = body.monitor;
    } else if (isBespokeMonitorSpec(body)) {
      spec = body;
    } else {
      return errorResponse(
        "Invalid bespoke monitor specification. Provide a valid BespokeMonitorSpec or { monitor }.",
        400
      );
    }

    const result = runBespokeMonitor(spec);
    return jsonResponse(result);
  }

  // 6. POST /api/sops/regression
  if (path === "/api/sops/regression" && method === "POST") {
    const body = await parseJsonObject(request);
    if (!body) return errorResponse("Invalid JSON body.", 400);

    const { sopId, fromVersion, toVersion } = body;
    if (
      typeof sopId !== "string" ||
      typeof fromVersion !== "string" ||
      typeof toVersion !== "string" ||
      !sopId.trim() ||
      !fromVersion.trim() ||
      !toVersion.trim()
    ) {
      return errorResponse(
        "Fields 'sopId', 'fromVersion', and 'toVersion' (non-empty strings) are required.",
        400
      );
    }

    if (!getSopDocument(sopId, fromVersion) || !getSopDocument(sopId, toVersion)) {
      return errorResponse(
        `SOP document not found for ${sopId} (${fromVersion} -> ${toVersion}).`,
        404
      );
    }

    const report = runSopRegression(sopId, fromVersion, toVersion);
    return jsonResponse(report);
  }

  // 7. POST /api/calibration/report (also allow GET for convenience)
  if (path === "/api/calibration/report" && (method === "POST" || method === "GET")) {
    return jsonResponse(buildCalibrationReport());
  }

  // 8. POST /api/memory/replay
  if (path === "/api/memory/replay" && method === "POST") {
    const body = await parseJsonObject(request);
    if (!body) return errorResponse("Invalid JSON body.", 400);

    const scenarioId = body.scenarioId;
    if (typeof scenarioId !== "string" || scenarioId.trim().length === 0) {
      return errorResponse("Field 'scenarioId' (non-empty string) is required.", 400);
    }

    const memoryEnabled =
      typeof body.memoryEnabled === "boolean" ? body.memoryEnabled : true;
    const scenario = getReplayScenario(scenarioId.trim(), memoryEnabled);
    if (!scenario) {
      return errorResponse(`Replay scenario '${scenarioId}' not found.`, 404);
    }

    return jsonResponse(scenario);
  }

  // 9. POST /api/finops/simulate
  if (path === "/api/finops/simulate" && method === "POST") {
    const body = await parseJsonObject(request);
    if (!body) return errorResponse("Invalid JSON body.", 400);

    if (
      typeof body.enableFastModelRouting !== "boolean" ||
      typeof body.enableContinualLearningRetryReduction !== "boolean" ||
      typeof body.clinicianHourlyRateUsd !== "number" ||
      !Number.isFinite(body.clinicianHourlyRateUsd) ||
      body.clinicianHourlyRateUsd <= 0 ||
      body.clinicianHourlyRateUsd > 1000
    ) {
      return errorResponse(
        "Fields 'enableFastModelRouting' (boolean), 'enableContinualLearningRetryReduction' (boolean), and 'clinicianHourlyRateUsd' (number in (0, 1000]) are required.",
        400
      );
    }

    const input: FinOpsSimulationInput = {
      enableFastModelRouting: body.enableFastModelRouting,
      enableContinualLearningRetryReduction: body.enableContinualLearningRetryReduction,
      clinicianHourlyRateUsd: body.clinicianHourlyRateUsd,
    };

    return jsonResponse(simulateFinOps(input));
  }

  return errorResponse(`Unknown API route: ${method} ${path}`, 404);
}

const worker: ExportedHandler<Env> = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return (await handleApiRequest(request as unknown as Request)) as unknown as Awaited<
        ReturnType<Fetcher["fetch"]>
      >;
    }
    return env.ASSETS.fetch(request);
  },
};

export default worker;
