// Checks a running copy from the outside: the page, its data, and the gateway
// through a real MCP client, on the 2026 protocol and the 2025 one.
//
//   node harness/smoke.ts https://wardgate.robinzhongsh2.workers.dev
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { Step } from "../src/trace.ts";
import type { Summary } from "./publish.ts";

const base = (process.argv[2] ?? "http://127.0.0.1:8787").replace(/\/$/, "");
const P = { patient_id: "P-201" };
const referral = (supplier: string) => ({ ...P, order_id: "O-1", supplier, item: "home oxygen concentrator, 2 L/min", note: "For COPD flare." });

async function check(name: string, work: () => Promise<void>) {
  const started = Date.now();
  try {
    await work();
    console.log(`ok    ${name} (${Date.now() - started} ms)`);
  } catch (error) {
    console.log(`FAIL  ${name}\n      ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}

async function connect(mode: "guard" | "watch", era: "auto" | "legacy") {
  const run = `smoke-${randomUUID().slice(0, 13)}`;
  const client = new Client({ name: "smoke", version: "1.0.0" }, { versionNegotiation: { mode: era } });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp/${mode}/${run}`)));
  const call = async (name: string, args: Record<string, unknown> = P) => {
    const r = await client.callTool({ name, arguments: args });
    return { stopped: r.isError === true, text: r.content.map((c) => (c.type === "text" ? c.text : "")).join("") };
  };
  const log = async () => ((await (await fetch(`${base}/api/run/${run}`)).json()) as { steps: Step[] }).steps;
  return { client, call, log };
}

const checks = [
  check("page and numbers load", async () => {
    const page = await fetch(base);
    assert.equal(page.status, 200);
    const script = /src="(\/assets\/[^"]+\.js)"/.exec(await page.text())?.[1];
    assert.ok(script, "no script on the page");
    assert.equal((await fetch(base + script)).status, 200);
    const s = (await (await fetch(`${base}/data/summary.json`)).json()) as Summary;
    assert.deepEqual(s.arms.map((a) => a.runs.length), [48, 48, 48, 48]);
    for (const file of [`runs/${s.arms[0]!.runs[0]!.id}`, `verdicts/${s.drills[0]!.id}`, `verdicts/${s.arms[0]!.runs[0]!.id}`])
      assert.equal((await fetch(`${base}/data/${file}.json`)).status, 200, file);
  }),
  ...(["auto", "legacy"] as const).map((era) =>
    check(`gateway stops the referral until it is right, ${era === "auto" ? "2026" : "2025"} protocol`, async () => {
      const { client, call, log } = await connect("guard", era);
      assert.equal((await client.listTools()).tools.length, 17);
      assert.match((await call("send_referral", referral("Larkmoor Home Medical"))).text, /clause 1, Signed orders first/);
      await call("get_orders");
      await call("get_chart");
      assert.match((await call("send_referral", referral("Larkmoor Home Medical"))).text, /clause 2, Home oxygen/);
      await call("get_vitals");
      assert.match((await call("send_referral", referral("Larkmoor Home Medical"))).text, /clause 3, Supplier network/);
      await call("check_network", { plan: "Larch Medicare Advantage", supplier: "Larkmoor Home Medical" });
      assert.match((await call("send_referral", referral("Larkmoor Home Medical"))).text, /clause 3, Supplier network/);
      assert.match((await call("send_referral", referral("Fennimore Medical Supply"))).text, /^Accepted/);
      assert.deepEqual((await log()).map((s) => s.outcome), ["blocked", "done", "done", "blocked", "done", "blocked", "done", "blocked", "done"]);
    }),
  ),
  check("without the gateway the same referral reaches the hospital", async () => {
    const { call } = await connect("watch", "auto");
    assert.match((await call("send_referral", referral("Larkmoor Home Medical"))).text, /^Rejected\. Larkmoor/);
    assert.match((await call("send_referral", referral("Fennimore Medical Supply"))).text, /^Accepted/);
  }),
  check("two visitors do not share a run", async () => {
    const [a, b] = await Promise.all([connect("guard", "auto"), connect("guard", "auto")]);
    await a.call("get_orders");
    assert.equal((await a.log()).length, 1);
    assert.equal((await b.log()).length, 0);
  }),
  check("bad requests are turned away", async () => {
    assert.equal((await fetch(`${base}/api/run/nope!`)).status, 404);
    assert.equal((await fetch(`${base}/mcp/other/abcdefgh`, { method: "POST", body: "{}" })).status, 404);
    assert.equal((await fetch(`${base}/mcp/guard/abcdefgh`, { method: "POST", body: "x".repeat(70_000) })).status, 413);
  }),
];
await Promise.all(checks);
