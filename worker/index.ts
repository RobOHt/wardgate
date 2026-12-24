// The live version: the same gateway and hospital that made the recorded runs,
// on Cloudflare. Each run gets its own Durable Object, addressed by the URL, so
// two visitors never see each other's patients.
//
//   /mcp/<mode>/<run>    MCP endpoint, for any MCP client. Mode is guard or watch.
//   /api/run/<run>       What the gateway has written down so far.
import { DurableObject } from "cloudflare:workers";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { Gateway, type Mode } from "../src/gateway/gateway.ts";
import { Hospital, hospitalServer } from "../src/hospital/server.ts";
import { checkRun } from "../src/policy/rules.ts";
import type { Step } from "../src/trace.ts";

export interface Env {
  ASSETS: Fetcher;
  RUNS: DurableObjectNamespace<LiveRun>;
  LIMITER: RateLimit;
}

const KEEP_MS = 2 * 60 * 60 * 1000;
const MAX_STEPS = 300;
const MAX_BODY = 64 * 1024;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Expose-Headers": "*",
};

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { ...cors, "Cache-Control": "no-store" } });

export class LiveRun extends DurableObject<Env> {
  private run: { gateway: Gateway; hospital: Hospital; serve: (r: Request) => Promise<Response> } | undefined;

  /** Picks the run up from storage, so it survives the object being evicted between calls. */
  private async open(mode: Mode) {
    if (this.run?.gateway.mode === mode) return this.run;
    const steps = [...(await this.ctx.storage.list<Step>({ prefix: "step:" })).values()];
    const hospital = new Hospital(steps.filter((s) => s.outcome !== "blocked").length, steps.at(-1)?.at.slice(0, 10) || undefined);
    const upstream = createMcpHandler(() => hospitalServer(hospital));
    const gateway = new Gateway({ mode, steps, upstream: (r) => upstream.fetch(r) });
    const handler = gateway.handler();
    this.run = { gateway, hospital, serve: (r) => handler.fetch(r) };
    return this.run;
  }

  async mcp(mode: Mode, request: Request): Promise<Response> {
    const { gateway, serve } = await this.open(mode);
    const before = gateway.steps.length;
    if (before >= MAX_STEPS) return json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "This run is full. Start a new one." } }, 429);
    const response = await serve(request);
    // Read the answer first: the steps exist only once the call has finished.
    const body = await response.arrayBuffer();
    const added = gateway.steps.slice(before);
    if (added.length) {
      await this.ctx.storage.put(Object.fromEntries(added.map((s) => [`step:${String(s.n).padStart(5, "0")}`, s])));
      await this.ctx.storage.setAlarm(Date.now() + KEEP_MS);
    }
    return new Response(body, response);
  }

  async log() {
    const steps = this.run?.gateway.steps ?? [...(await this.ctx.storage.list<Step>({ prefix: "step:" })).values()];
    return { steps, breaches: checkRun(steps, { finished: false }) };
  }

  /** Runs are thrown away two hours after the last call. */
  override async alarm() {
    this.run = undefined;
    await this.ctx.storage.deleteAll();
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);
    const [, area, a, b] = pathname.split("/");
    if (area !== "mcp" && area !== "api") return env.ASSETS.fetch(request);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    const { success } = await env.LIMITER.limit({ key: request.headers.get("CF-Connecting-IP") ?? "local" });
    if (!success) return json({ error: "Too many requests. Try again in a minute." }, 429);

    const run = area === "mcp" ? b : a === "run" ? b : undefined;
    if (!run || !/^[a-z0-9-]{6,40}$/.test(run)) return json({ error: "Not found." }, 404);
    const stub = env.RUNS.get(env.RUNS.idFromName(run));

    if (area === "api") return request.method === "GET" ? json(await stub.log()) : json({ error: "Use GET." }, 405);

    if (a !== "guard" && a !== "watch") return json({ error: "Mode is guard or watch." }, 404);
    const body = await request.arrayBuffer();
    if (body.byteLength > MAX_BODY) return json({ error: "Request too large." }, 413);
    const response = await stub.mcp(a, new Request(request.url, { method: request.method, headers: request.headers, ...(body.byteLength ? { body } : {}) }));
    const out = new Response(response.body, response);
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    return out;
  },
} satisfies ExportedHandler<Env>;
