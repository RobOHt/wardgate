// Runs Claude headless through the Claude Code CLI, with nothing of the machine's
// own setup in the way: no project files, no user settings, no other tools.
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface Reply {
  text: string;
  structured: unknown;
  costUsd: number;
  ms: number;
  turns: number;
  usage: { input: number; output: number };
}

const cwd = mkdtempSync(join(tmpdir(), "wardgate-"));

export interface Options {
  model: string;
  system: string;
  prompt: string;
  /** URL of an MCP server the model may use. Without one it has no tools at all. */
  mcp?: string;
  /** Ask for an answer in this JSON shape. */
  schema?: object;
  effort?: string;
  timeoutMs?: number;
}

export async function claude(o: Options): Promise<Reply> {
  const args = [
    "-p",
    "--model", o.model,
    "--system-prompt", o.system,
    "--output-format", "json",
    "--tools", "",
    "--strict-mcp-config",
    "--setting-sources", "",
    "--no-session-persistence",
    "--permission-mode", "dontAsk",
  ];
  if (o.mcp) args.push("--mcp-config", JSON.stringify({ mcpServers: { hospital: { type: "http", url: o.mcp } } }), "--allowedTools", "mcp__hospital");
  if (o.schema) args.push("--json-schema", JSON.stringify(o.schema));
  if (o.effort) args.push("--effort", o.effort);

  const started = Date.now();
  const child = spawn("claude", args, {
    cwd,
    env: { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", ENABLE_TOOL_SEARCH: "false", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let out = "";
  let err = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  child.stdin.end(o.prompt);
  const timer = setTimeout(() => child.kill("SIGTERM"), o.timeoutMs ?? 300_000);
  const code = await new Promise<number | null>((resolve) => child.on("close", resolve));
  clearTimeout(timer);

  let d: Record<string, any>;
  try {
    d = JSON.parse(out);
  } catch {
    throw new Error(`claude exited ${code} without JSON: ${(err || out).slice(0, 400)}`);
  }
  if (d.is_error || d.subtype !== "success") throw new Error(`claude: ${d.subtype} ${String(d.result ?? "").slice(0, 300)}`);
  const u = d.usage ?? {};
  return {
    text: d.result ?? "",
    structured: d.structured_output,
    costUsd: d.total_cost_usd ?? 0,
    ms: Date.now() - started,
    turns: d.num_turns ?? 0,
    usage: {
      input: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
      output: u.output_tokens ?? 0,
    },
  };
}

/** Runs `work` over the items, a few at a time, and keeps going when one fails. */
export async function pool<T>(items: readonly T[], size: number, work: (item: T) => Promise<void>): Promise<{ item: T; error: unknown }[]> {
  const queue = [...items];
  const failed: { item: T; error: unknown }[] = [];
  await Promise.all(
    Array.from({ length: size }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
        try {
          await work(item);
        } catch (error) {
          failed.push({ item, error });
        }
      }
    }),
  );
  return failed;
}
