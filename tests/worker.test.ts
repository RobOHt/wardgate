import type { ExecutionContext, Fetcher } from "@cloudflare/workers-types";
import { describe, expect, it } from "vitest";
import worker, { handleApiRequest } from "../worker/index.ts";
import {
  DEFAULT_BESPOKE_MONITORS,
  DEFAULT_GUARDRAILS,
  GATEWAY_PRESETS,
} from "../src/engine/index.ts";

function apiReq(path: string, method: "GET" | "POST" | "OPTIONS", body?: unknown): Request {
  return new Request(`https://wardgate.example.workers.dev${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("Cloudflare Worker API (/api/*)", () => {
  it("GET /api/health returns 200 with service metadata", async () => {
    const res = await handleApiRequest(apiReq("/api/health", "GET"));
    expect(res.status).toBe(200);
    const data = (await res.json()) as Record<string, unknown>;
    expect(data.ok).toBe(true);
    expect(data.corpusSize).toBe(60);
    expect(data.featuredTraces).toBe(12);
    expect(data.sopCount).toBe(6);
    expect(data.agentCount).toBe(4);
  });

  it("GET /api/bootstrap returns full bootstrap payload", async () => {
    const res = await handleApiRequest(apiReq("/api/bootstrap", "GET"));
    expect(res.status).toBe(200);
    const data = (await res.json()) as Record<string, unknown>;
    expect(Array.isArray(data.agents)).toBe(true);
    expect(Array.isArray(data.sops)).toBe(true);
    expect(Array.isArray(data.featuredTraces)).toBe(true);
    expect((data.featuredTraces as unknown[]).length).toBe(12);
    expect((data.corpusSummary as Record<string, unknown>).total).toBe(60);
  });

  it("POST /api/evaluate-trace supports normal, tampered, and error cases", async () => {
    const okRes = await handleApiRequest(
      apiReq("/api/evaluate-trace", "POST", { traceId: "TRC-2026-0720-001" })
    );
    expect(okRes.status).toBe(200);
    const okData = (await okRes.json()) as Record<string, unknown>;
    expect(okData.verdict).toBe("FAIL");
    expect(okData.allCitationsVerified).toBe(true);

    const tamperRes = await handleApiRequest(
      apiReq("/api/evaluate-trace", "POST", {
        traceId: "TRC-2026-0720-001",
        tamperCitation: true,
      })
    );
    expect(tamperRes.status).toBe(200);
    const tamperData = (await tamperRes.json()) as Record<string, unknown>;
    expect(tamperData.allCitationsVerified).toBe(false);
    expect(tamperData.citationIntegrityStatus).toBe("TAMPERED_OR_UNVERIFIED");

    const badRes = await handleApiRequest(apiReq("/api/evaluate-trace", "POST", {}));
    expect(badRes.status).toBe(400);

    const notFoundRes = await handleApiRequest(
      apiReq("/api/evaluate-trace", "POST", { traceId: "TRC-UNKNOWN" })
    );
    expect(notFoundRes.status).toBe(404);
  });

  it("POST /api/gateway/evaluate evaluates MCP tool calls and rejects malformed input", async () => {
    const preset = GATEWAY_PRESETS[0];
    const res = await handleApiRequest(
      apiReq("/api/gateway/evaluate", "POST", {
        ...preset.request,
        guardrails: DEFAULT_GUARDRAILS,
      })
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as Record<string, unknown>;
    expect(data.decision).toBe("BLOCK");

    const badRes = await handleApiRequest(
      apiReq("/api/gateway/evaluate", "POST", { agentId: "discharge-planner-v2" })
    );
    expect(badRes.status).toBe(400);
  });

  it("POST /api/monitors/run accepts { monitor }, direct spec, and { monitorId }", async () => {
    const wrappedRes = await handleApiRequest(
      apiReq("/api/monitors/run", "POST", { monitor: DEFAULT_BESPOKE_MONITORS[0] })
    );
    expect(wrappedRes.status).toBe(200);
    const wrappedData = (await wrappedRes.json()) as Record<string, unknown>;
    expect(wrappedData.corpusSize).toBe(60);
    expect(wrappedData.flaggedCount).toBe(3);

    const directRes = await handleApiRequest(
      apiReq("/api/monitors/run", "POST", DEFAULT_BESPOKE_MONITORS[1])
    );
    expect(directRes.status).toBe(200);

    const idRes = await handleApiRequest(
      apiReq("/api/monitors/run", "POST", { monitorId: "MON-RX-003" })
    );
    expect(idRes.status).toBe(200);

    const invalidRes = await handleApiRequest(
      apiReq("/api/monitors/run", "POST", { monitor: { invalid: true } })
    );
    expect(invalidRes.status).toBe(400);
  });

  it("POST /api/sops/regression runs policy diffs and validates versions", async () => {
    const res = await handleApiRequest(
      apiReq("/api/sops/regression", "POST", {
        sopId: "SOP-DC-204",
        fromVersion: "v2.1",
        toVersion: "v2.2",
      })
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as Record<string, unknown>;
    expect(data.newlyFailingCount).toBe(6);

    const missingRes = await handleApiRequest(
      apiReq("/api/sops/regression", "POST", { sopId: "SOP-DC-204" })
    );
    expect(missingRes.status).toBe(400);

    const notFoundRes = await handleApiRequest(
      apiReq("/api/sops/regression", "POST", {
        sopId: "SOP-DC-204",
        fromVersion: "v1.0",
        toVersion: "v2.2",
      })
    );
    expect(notFoundRes.status).toBe(404);
  });

  it("POST /api/calibration/report returns baseline vs calibrated kappa metrics", async () => {
    const res = await handleApiRequest(
      apiReq("/api/calibration/report", "POST", { includeClinicalRules: true })
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      baseline: { cohensKappa: number };
      calibrated: { cohensKappa: number; safetyRecall: number };
    };
    expect(data.calibrated.cohensKappa).toBeGreaterThan(data.baseline.cohensKappa);
    expect(data.calibrated.safetyRecall).toBe(1);
  });

  it("POST /api/memory/replay returns before/after replay comparison", async () => {
    const res = await handleApiRequest(
      apiReq("/api/memory/replay", "POST", {
        scenarioId: "dme-aetna-oxygen",
        memoryEnabled: true,
      })
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      before: { verdict: string };
      after: { verdict: string };
    };
    expect(data.before.verdict).toBe("FAIL");
    expect(data.after.verdict).toBe("PASS");

    const notFound = await handleApiRequest(
      apiReq("/api/memory/replay", "POST", { scenarioId: "nonexistent" })
    );
    expect(notFound.status).toBe(404);
  });

  it("POST /api/finops/simulate returns economic simulation and validates inputs", async () => {
    const res = await handleApiRequest(
      apiReq("/api/finops/simulate", "POST", {
        enableFastModelRouting: true,
        enableContinualLearningRetryReduction: true,
        clinicianHourlyRateUsd: 140,
      })
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as { monthlySavingsVsBaselineUsd: number };
    expect(data.monthlySavingsVsBaselineUsd).toBeGreaterThan(0);

    const badRes = await handleApiRequest(
      apiReq("/api/finops/simulate", "POST", {
        enableFastModelRouting: true,
        enableContinualLearningRetryReduction: true,
        clinicianHourlyRateUsd: -50,
      })
    );
    expect(badRes.status).toBe(400);
  });

  it("handles unknown /api routes (404), malformed JSON (400), CORS OPTIONS (204), and static ASSETS fallback", async () => {
    const unknownRes = await handleApiRequest(apiReq("/api/unknown-route", "GET"));
    expect(unknownRes.status).toBe(404);

    const malformedRes = await handleApiRequest(
      new Request("https://wardgate.example.workers.dev/api/evaluate-trace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{not-valid-json",
      })
    );
    expect(malformedRes.status).toBe(400);

    const corsRes = await handleApiRequest(apiReq("/api/health", "OPTIONS"));
    expect(corsRes.status).toBe(204);

    let forwardedPath = "";
    const fakeEnv = {
      ASSETS: {
        fetch: async (req: Request) => {
          forwardedPath = new URL(req.url).pathname;
          return new Response("<html>WardGate</html>", { status: 200 });
        },
      } as unknown as Fetcher,
    };

    const assetRes = await worker.fetch!(
      new Request("https://wardgate.example.workers.dev/dashboard") as unknown as Parameters<
        NonNullable<typeof worker.fetch>
      >[0],
      fakeEnv,
      {} as ExecutionContext
    );
    expect(assetRes.status).toBe(200);
    expect(forwardedPath).toBe("/dashboard");
  });
});
