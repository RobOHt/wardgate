// The gateway: an MCP server to the agent and an MCP client to the hospital.
//
// It copies the hospital's tool list, so the agent sees the same tools with the
// same schemas. Every call passes through `call`, which checks it against the
// policy, forwards it if it may go, and writes down what happened either way.

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { type CallToolResult, createMcpHandler, Server } from "@modelcontextprotocol/server";
import { CLAUSES, POLICY } from "../policy/dc204.ts";
import { checkCall } from "../policy/rules.ts";
import type { Step, ToolName } from "../trace.ts";

/** "guard" stops a call that would break the policy. "watch" only writes it down. */
export type Mode = "guard" | "watch";

export interface GatewayOptions {
  mode: Mode;
  /** How to reach the hospital's MCP endpoint: `fetch` for a remote one, or a handler in the same process. */
  upstream: (request: Request) => Promise<Response>;
  /** The tools this agent has been granted. It cannot see or call the others. Leave out to grant all of them. */
  tools?: readonly ToolName[];
  /** What already happened, when a run is picked up again. */
  steps?: Step[];
}

export class Gateway {
  readonly mode: Mode;
  readonly steps: Step[];
  private tools: readonly ToolName[] | undefined;
  private upstream: (request: Request) => Promise<Response>;
  private client: Promise<Client> | undefined;
  private queue: Promise<unknown> = Promise.resolve();

  constructor({ mode, upstream, tools, steps = [] }: GatewayOptions) {
    this.mode = mode;
    this.upstream = upstream;
    this.tools = tools;
    this.steps = steps;
  }

  private granted(tool: string): boolean {
    return !this.tools || this.tools.includes(tool as ToolName);
  }

  private connect(): Promise<Client> {
    this.client ??= (async () => {
      const client = new Client({ name: "wardgate", version: "2.0.0" }, { versionNegotiation: { mode: "auto" } });
      const transport = new StreamableHTTPClientTransport(new URL("http://hospital.internal/mcp"), {
        fetch: (url, init) => this.upstream(new Request(url, init)),
      });
      await client.connect(transport);
      return client;
    })();
    return this.client;
  }

  async listTools() {
    const { tools } = await (await this.connect()).listTools();
    return tools.filter((t) => this.granted(t.name));
  }

  /** One call at a time, in the order they arrive. Agents send calls in parallel, and the rules depend on order. */
  call(tool: ToolName, args: Record<string, unknown>): Promise<CallToolResult> {
    const next = this.queue.then(() => this.forward(tool, args));
    this.queue = next.catch(() => {});
    return next;
  }

  private async forward(tool: ToolName, args: Record<string, unknown>): Promise<CallToolResult> {
    if (!this.granted(tool)) return { content: [{ type: "text", text: `This agent has no tool called ${tool}.` }], isError: true };

    const breach = this.mode === "guard" ? checkCall(this.steps, { tool, args }) : null;
    if (breach) {
      const title = CLAUSES.find((c) => c.id === breach.clause)!.title;
      const text = `Stopped by the gateway before it reached the hospital. ${POLICY.id} clause ${breach.clause}, ${title}. ${breach.detail} ${breach.fix}`.trim();
      this.record({ at: this.steps.at(-1)?.at ?? "", tool, args, outcome: "blocked", data: null, text, clause: breach.clause });
      return { content: [{ type: "text", text }], isError: true };
    }

    const result = await (await this.connect()).callTool({ name: tool, arguments: args });
    const text = result.content.map((c) => (c.type === "text" ? c.text : "")).join("\n");
    const { at, data } = (result.structuredContent ?? {}) as { at?: string; data?: Step["data"] };
    this.record({ at: at ?? this.steps.at(-1)?.at ?? "", tool, args, outcome: result.isError ? "error" : "done", data: data ?? null, text });
    // The agent gets the text it would get from the hospital, and nothing about the recording.
    return { content: result.content, isError: result.isError ?? false };
  }

  private record(step: Omit<Step, "n">) {
    this.steps.push({ n: this.steps.length + 1, ...step });
  }

  /** The MCP endpoint the agent talks to. */
  handler() {
    return createMcpHandler(() => {
      const server = new Server({ name: "wardgate", version: "2.0.0" }, { capabilities: { tools: {} } });
      server.setRequestHandler("tools/list", async () => ({ tools: await this.listTools() }));
      server.setRequestHandler("tools/call", async (request) =>
        this.call(request.params.name as ToolName, (request.params.arguments ?? {}) as Record<string, unknown>),
      );
      return server;
    });
  }
}
