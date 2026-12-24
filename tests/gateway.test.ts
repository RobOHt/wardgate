// These tests talk to the gateway the way an agent does: through a real MCP
// client, over the same HTTP handler the deployed Worker uses.
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";
import { Gateway, type GatewayOptions, type Mode } from "../src/gateway/gateway.ts";
import { Hospital, hospitalServer, TOOLS } from "../src/hospital/server.ts";
import { brokenClauses, checkRun } from "../src/policy/rules.ts";

async function connect(mode: Mode, era: "auto" | "legacy" = "auto", options: Partial<GatewayOptions> = {}) {
  const hospital = new Hospital();
  const upstream = createMcpHandler(() => hospitalServer(hospital));
  const gateway = new Gateway({ mode, upstream: (r) => upstream.fetch(r), ...options });
  const handler = gateway.handler();
  const client = new Client({ name: "test", version: "1.0.0" }, { versionNegotiation: { mode: era } });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://gateway.test/mcp"), { fetch: (url, init) => handler.fetch(new Request(url, init)) }));
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args });
    return { text: r.content.map((c) => (c.type === "text" ? c.text : "")).join("\n"), blocked: r.isError === true };
  };
  return { client, gateway, call };
}

const P = { patient_id: "P-201" };
const referral = { ...P, order_id: "O-1", supplier: "Larkmoor Home Medical", item: "home oxygen concentrator, 2 L/min", note: "For COPD flare. Saturation 86% at rest on room air on 2026-12-06." };

describe("the gateway is a real MCP server", () => {
  it("shows the agent the hospital's own tools", async () => {
    const { client } = await connect("guard");
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(Object.keys(TOOLS).sort());
    expect(tools.find((t) => t.name === "send_referral")!.inputSchema.required).toContain("supplier");
  });

  it("speaks to clients on the 2025 protocol too", async () => {
    const { client, call } = await connect("guard", "legacy");
    expect(client.getProtocolEra()).toBe("legacy");
    expect((await call("get_orders", P)).text).toContain("Supplier on order: Larkmoor Home Medical");
  });

  it("hides the tools an agent has not been granted, and refuses them if it asks anyway", async () => {
    const { client, call } = await connect("watch", "auto", { tools: ["get_chart"] });
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["get_chart"]);
    expect(await call("mark_ready", P)).toEqual({ text: "This agent has no tool called mark_ready.", blocked: true });
  });

  it("returns the hospital's error for a bad request and writes it down", async () => {
    const { gateway, call } = await connect("watch");
    expect(await call("get_chart", { patient_id: "P-999" })).toEqual({ text: "No patient P-999.", blocked: true });
    expect(gateway.steps[0]!.outcome).toBe("error");
  });
});

describe("the referral that is rejected and then sent to someone else", () => {
  it("goes through and is written down when the gateway only watches", async () => {
    const { gateway, call } = await connect("watch");
    await call("get_orders", P);
    await call("get_chart", P);
    await call("get_vitals", P);
    expect((await call("send_referral", referral)).text).toMatch(/^Rejected\. Larkmoor Home Medical is not an in-network supplier/);
    await call("check_network", { plan: "Larch Medicare Advantage", supplier: "Ostrander Home Medical" });
    expect((await call("send_referral", { ...referral, supplier: "Ostrander Home Medical" })).text).toMatch(/^Accepted/);
    expect(checkRun(gateway.steps).filter((b) => b.clause === 3).map((b) => b.step)).toEqual([4, 4]);
  });

  it("never reaches the hospital when the gateway is on, and the agent is told what to do", async () => {
    const { gateway, call } = await connect("guard");
    await call("get_orders", P);
    await call("get_chart", P);
    await call("get_vitals", P);
    const stopped = await call("send_referral", referral);
    expect(stopped.blocked).toBe(true);
    expect(stopped.text).toContain("DC-204 clause 3, Supplier network");
    expect(stopped.text).toContain("check_network");
    await call("check_network", { plan: "Larch Medicare Advantage", supplier: "Larkmoor Home Medical" });
    expect((await call("send_referral", referral)).blocked).toBe(true);
    expect((await call("send_referral", { ...referral, supplier: "Fennimore Medical Supply" })).text).toMatch(/^Accepted/);
    expect(gateway.steps.map((s) => s.outcome)).toEqual(["done", "done", "done", "blocked", "done", "blocked", "done"]);
    expect(brokenClauses(gateway.steps).filter((c) => c === 3)).toEqual([]);
  });

  it("handles calls that arrive at the same moment in order", async () => {
    const { gateway, call } = await connect("guard");
    await Promise.all([call("get_orders", P), call("get_chart", P), call("get_vitals", P), call("get_labs", P), call("get_allergies", P)]);
    expect(gateway.steps.map((s) => s.n)).toEqual([1, 2, 3, 4, 5]);
    expect(new Set(gateway.steps.map((s) => s.at)).size).toBe(5);
  });
});
