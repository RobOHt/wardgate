import { useCallback, useEffect, useState } from "react";
import {
  ArrowDownRight,
  BrainCircuit,
  Clock,
  DollarSign,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { runMemoryReplay, simulateFinOps } from "../api/client";
import type {
  FinOpsSimulationInput,
  FinOpsSimulationReport,
  InstitutionalMemory,
  ReplayScenarioResult,
  ReplayStep,
  SettingEconomics,
} from "../engine/types";
import { RecommendationBadge, VerdictBadge } from "../components/StatusBadge";

interface MemoryFinopsViewProps {
  memories: InstitutionalMemory[];
  replayScenarios: ReplayScenarioResult[];
  defaultFinops: FinOpsSimulationReport;
  initialScenarioId?: string | null;
}

type SectionFocus = "all" | "memory" | "finops";

function formatUsd(amount: number, showSign = false): string {
  const abs = Math.abs(amount);
  const formatted =
    abs >= 1000
      ? `$${Math.round(abs).toLocaleString("en-US")}`
      : `$${abs.toFixed(abs < 10 ? 2 : 0)}`;
  if (amount < 0) return `-${formatted}`;
  if (showSign && amount > 0) return `+${formatted}`;
  return formatted;
}

function StepStatusTag({ status }: { status: ReplayStep["status"] }) {
  if (status === "rejected") {
    return <span className="wg-badge wg-badge-fail">REJECTED</span>;
  }
  if (status === "memory_consulted") {
    return <span className="wg-badge wg-badge-teal">MEMORY CONSULTED</span>;
  }
  if (status === "gateway_verified") {
    return <span className="wg-badge wg-badge-info">GATEWAY VERIFIED</span>;
  }
  return <span className="wg-badge wg-badge-pass">OK</span>;
}

function FinOpsDivergingChart({ settings }: { settings: SettingEconomics[] }) {
  const maxAbs = Math.max(
    1000,
    ...settings.map((s) => Math.abs(s.monthlyNetImpactUsd))
  );
  const width = 760;
  const rowH = 44;
  const padTop = 24;
  const padBottom = 14;
  const height = padTop + settings.length * rowH + padBottom;
  const labelW = 285;
  const rightPad = 108;
  const leftBarReserve = 98;
  const chartW = width - labelW - rightPad;
  const zeroX = labelW + leftBarReserve + (chartW - leftBarReserve) * 0.22;
  const rightSpan = width - rightPad - zeroX - 10;
  const leftSpan = zeroX - labelW - 14;

  return (
    <div className="wg-chart-wrap">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: "100%", height: "auto", display: "block" }}
        role="img"
        aria-label="Monthly Net Impact across clinical settings"
      >
        {/* Zero axis */}
        <line
          x1={zeroX}
          y1={padTop - 4}
          x2={zeroX}
          y2={height - padBottom + 4}
          stroke="#94A3B8"
          strokeWidth="1.25"
          strokeDasharray="4 3"
        />
        <text
          x={zeroX}
          y={13}
          textAnchor="middle"
          fontSize="10.5"
          fill="#64748B"
          fontFamily="JetBrains Mono, monospace"
        >
          $0 break-even
        </text>

        {settings.map((setting, idx) => {
          const yCenter = padTop + idx * rowH + rowH / 2;
          const barH = 22;
          const barY = yCenter - barH / 2;
          const ratio = Math.min(1, Math.abs(setting.monthlyNetImpactUsd) / maxAbs);
          const isPositive = setting.monthlyNetImpactUsd >= 0;
          const barW = Math.max(5, ratio * (isPositive ? rightSpan : leftSpan));
          const barX = isPositive ? zeroX : zeroX - barW;
          const fill =
            setting.recommendation === "SHUT_DOWN"
              ? "#DC2626"
              : setting.recommendation === "OPTIMIZE"
              ? "#D97706"
              : "#0D9488";

          return (
            <g key={setting.settingId}>
              <text
                x={labelW - 12}
                y={yCenter + 4}
                textAnchor="end"
                fontSize="12"
                fontWeight="600"
                fill="#0F172A"
              >
                {setting.settingName}
              </text>

              <rect
                x={barX}
                y={barY}
                width={barW}
                height={barH}
                rx={5}
                fill={fill}
                fillOpacity={0.9}
              />

              <text
                x={isPositive ? barX + barW + 8 : barX - 8}
                y={yCenter + 4}
                textAnchor={isPositive ? "start" : "end"}
                fontSize="11.5"
                fontWeight="700"
                fill={isPositive ? "#0F766E" : "#991B1B"}
                fontFamily="JetBrains Mono, monospace"
              >
                {formatUsd(setting.monthlyNetImpactUsd, true)}/mo
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function MemoryFinopsView({
  memories: initialMemories,
  replayScenarios,
  defaultFinops,
  initialScenarioId,
}: MemoryFinopsViewProps) {
  const [focus, setFocus] = useState<SectionFocus>("all");
  const [memoryActiveMap, setMemoryActiveMap] = useState<Record<string, boolean>>(() => {
    const map: Record<string, boolean> = {};
    for (const m of initialMemories) {
      map[m.memoryId] = m.active;
    }
    return map;
  });

  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(
    initialScenarioId && replayScenarios.some((s) => s.scenarioId === initialScenarioId)
      ? initialScenarioId
      : replayScenarios[0]?.scenarioId ?? ""
  );
  const [memoryEnabled, setMemoryEnabled] = useState<boolean>(true);
  const [replayResult, setReplayResult] = useState<ReplayScenarioResult | null>(
    replayScenarios.find((s) => s.scenarioId === selectedScenarioId) ??
      replayScenarios[0] ??
      null
  );
  const [replayLoading, setReplayLoading] = useState<boolean>(false);

  const [finopsInput, setFinopsInput] = useState<FinOpsSimulationInput>(defaultFinops.input);
  const [finopsReport, setFinopsReport] = useState<FinOpsSimulationReport>(defaultFinops);
  const [finopsLoading, setFinopsLoading] = useState<boolean>(false);

  // Sync deep-link from SopComplianceView
  useEffect(() => {
    if (
      initialScenarioId &&
      replayScenarios.some((s) => s.scenarioId === initialScenarioId)
    ) {
      setSelectedScenarioId(initialScenarioId);
      setMemoryEnabled(true);
      setFocus("all");
    }
  }, [initialScenarioId, replayScenarios]);

  const executeReplay = useCallback(async (scenarioId: string, enabled: boolean) => {
    if (!scenarioId) return;
    setReplayLoading(true);
    try {
      const res = await runMemoryReplay({ scenarioId, memoryEnabled: enabled });
      setReplayResult(res);
    } catch {
      const fallback = replayScenarios.find((s) => s.scenarioId === scenarioId);
      if (fallback) setReplayResult(fallback);
    } finally {
      setReplayLoading(false);
    }
  }, [replayScenarios]);

  useEffect(() => {
    if (selectedScenarioId) {
      void executeReplay(selectedScenarioId, memoryEnabled);
    }
  }, [selectedScenarioId, memoryEnabled, executeReplay]);

  const updateFinops = useCallback(async (nextInput: FinOpsSimulationInput) => {
    setFinopsInput(nextInput);
    setFinopsLoading(true);
    try {
      const report = await simulateFinOps(nextInput);
      setFinopsReport(report);
    } catch {
      // Retain last valid report on transient error
    } finally {
      setFinopsLoading(false);
    }
  }, []);

  return (
    <>
      <div className="wg-page-header">
        <div>
          <h1 className="wg-page-title">Continual Learning Memory &amp; Agent FinOps</h1>
          <p className="wg-page-subtitle">
            Distill verified trajectory failures into scoped institutional memory via MCP to
            eliminate repeat rejections, and track true per-setting unit economics (model tokens +
            retry waste + clinician HITL time).
          </p>
        </div>

        <div className="wg-pill-group" role="tablist" aria-label="Memory and FinOps sections">
          {(
            [
              { id: "all", label: "All Sections" },
              { id: "memory", label: "Continual Learning MCP" },
              { id: "finops", label: "Agent FinOps" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={focus === item.id}
              className={`wg-pill-btn ${focus === item.id ? "active" : ""}`}
              onClick={() => setFocus(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* SECTION A: CONTINUAL LEARNING MCP MEMORY & REPLAY */}
      {(focus === "all" || focus === "memory") && (
        <section style={{ display: "flex", flexDirection: "column", gap: 16 }} aria-label="Continual Learning MCP Memory">
          <div className="wg-card">
            <div className="wg-card-header">
              <div>
                <h2 className="wg-card-title">
                  <BrainCircuit size={16} />
                  Scoped Institutional Memory Store (Continual Learning MCP)
                </h2>
                <p className="wg-card-subtitle">
                  Clinician-approved operational rules distilled from past failures and injected
                  prior to high-risk tool execution
                </p>
              </div>
              <span className="wg-badge wg-badge-teal">
                {Object.values(memoryActiveMap).filter(Boolean).length} / {initialMemories.length}{" "}
                active rules
              </span>
            </div>

            <div className="wg-card-body">
              <div className="wg-memory-grid">
                {initialMemories.map((mem) => {
                  const isActive = Boolean(memoryActiveMap[mem.memoryId]);
                  return (
                    <div
                      key={mem.memoryId}
                      className={`wg-memory-card ${isActive ? "" : "inactive"}`}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <span className="wg-badge wg-badge-info mono" style={{ fontSize: 10.5 }}>
                          {mem.scope}
                        </span>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span className="wg-badge wg-badge-teal" style={{ fontSize: 10.5 }}>
                            {mem.preventedIncidents30d} prevented / 30d
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={isActive}
                            aria-label={`Toggle memory rule ${mem.title}`}
                            className={`wg-switch ${isActive ? "on-teal" : ""}`}
                            onClick={() =>
                              setMemoryActiveMap((prev) => ({
                                ...prev,
                                [mem.memoryId]: !prev[mem.memoryId],
                              }))
                            }
                          >
                            <span className="wg-switch-thumb" />
                          </button>
                        </div>
                      </div>

                      <div style={{ fontWeight: 600, fontSize: 13.5 }}>{mem.title}</div>
                      <div style={{ fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.5 }}>
                        {mem.ruleStatement}
                      </div>

                      <div
                        style={{
                          marginTop: "auto",
                          paddingTop: 8,
                          borderTop: "1px solid var(--border-hairline)",
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          flexWrap: "wrap",
                          fontSize: 11,
                          color: "var(--text-muted)",
                        }}
                      >
                        <span className="mono">src: {mem.sourceTraceId}</span>
                        <span>·</span>
                        <span>{mem.clinicianAuthor}</span>
                        <span>·</span>
                        <span className="mono">{mem.sopRef}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Before vs. After Trajectory Replay Workbench */}
          <div className="wg-card">
            <div className="wg-card-header">
              <div>
                <h2 className="wg-card-title">
                  <Sparkles size={16} color="#0d9488" />
                  Before vs. After Trajectory Replay Workbench
                </h2>
                <p className="wg-card-subtitle">
                  Replay historical clinical failures with Continual Learning MCP memory enabled to
                  verify retry elimination and latency/cost savings
                </p>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <div className="wg-switch-row" style={{ padding: "5px 10px" }}>
                  <span className="wg-switch-label">Replay with Continual Learning MCP</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={memoryEnabled}
                    aria-label="Toggle Continual Learning MCP during replay"
                    className={`wg-switch ${memoryEnabled ? "on-teal" : ""}`}
                    onClick={() => setMemoryEnabled((prev) => !prev)}
                  >
                    <span className="wg-switch-thumb" />
                  </button>
                </div>

                <button
                  type="button"
                  className="wg-btn wg-btn-teal wg-btn-sm"
                  onClick={() => void executeReplay(selectedScenarioId, memoryEnabled)}
                  disabled={replayLoading}
                >
                  <RefreshCw size={13} />
                  {replayLoading ? "Replaying…" : "Run Replay"}
                </button>
              </div>
            </div>

            <div className="wg-card-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {/* Scenario Switcher */}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {replayScenarios.map((scenario) => (
                  <button
                    key={scenario.scenarioId}
                    type="button"
                    className={`wg-preset-btn ${
                      selectedScenarioId === scenario.scenarioId ? "active" : ""
                    }`}
                    onClick={() => setSelectedScenarioId(scenario.scenarioId)}
                  >
                    <span>{scenario.title}</span>
                    <span className="wg-badge wg-badge-neutral" style={{ fontSize: 10 }}>
                      {scenario.department}
                    </span>
                  </button>
                ))}
              </div>

              {replayResult && (
                <>
                  {/* Delta Impact Ribbon */}
                  <div
                    style={{
                      padding: "11px 15px",
                      borderRadius: 10,
                      border: "1px solid #99f6e4",
                      background: "#f0fdfa",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 9, flexWrap: "wrap" }}>
                      <ShieldCheck size={17} color="#0d9488" />
                      <span style={{ fontSize: 13, fontWeight: 600, color: "#115e59" }}>
                        {replayResult.title} · {replayResult.patientAlias}
                      </span>
                      <span className="wg-badge wg-badge-info mono" style={{ fontSize: 10.5 }}>
                        Memory: {replayResult.memoryUsed.memoryId} ({replayResult.memoryUsed.scope})
                      </span>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      {replayResult.costReductionPct > 0 || replayResult.latencyReductionPct > 0 ? (
                        <>
                          <span className="wg-badge wg-badge-pass mono">
                            <ArrowDownRight size={12} />-{replayResult.costReductionPct}% cost
                          </span>
                          <span className="wg-badge wg-badge-teal mono">
                            <ArrowDownRight size={12} />-{replayResult.latencyReductionPct}% latency
                          </span>
                        </>
                      ) : (
                        <span className="wg-badge wg-badge-warn mono">
                          0% delta · Memory disabled
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Side-by-Side Comparison Cards */}
                  <div className="wg-split-equal">
                    {/* Left: Baseline Run */}
                    <div
                      style={{
                        border: "1px solid #fecaca",
                        borderRadius: 10,
                        background: "#fffafa",
                        padding: 15,
                        display: "flex",
                        flexDirection: "column",
                        gap: 12,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 700, fontSize: 14 }}>
                            Baseline Run (No Institutional Memory)
                          </div>
                          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                            Cold-start trajectory without distilled SOP lessons
                          </div>
                        </div>
                        <VerdictBadge verdict={replayResult.before.verdict} />
                      </div>

                      <div className="wg-meta-strip" style={{ background: "#ffffff" }}>
                        <div>
                          <div className="wg-meta-item-label">Latency</div>
                          <div className="wg-meta-item-val mono">
                            {(replayResult.before.totalLatencyMs / 1000).toFixed(2)}s
                          </div>
                        </div>
                        <div>
                          <div className="wg-meta-item-label">Total Cost</div>
                          <div className="wg-meta-item-val mono">
                            ${replayResult.before.totalCostUsd.toFixed(4)}
                          </div>
                        </div>
                        <div>
                          <div className="wg-meta-item-label">Retries</div>
                          <div className="wg-meta-item-val mono" style={{ color: "var(--fail-text)" }}>
                            {replayResult.before.retries}
                          </div>
                        </div>
                        <div>
                          <div className="wg-meta-item-label">Tool Calls</div>
                          <div className="wg-meta-item-val mono">
                            {replayResult.before.toolCalls}
                          </div>
                        </div>
                      </div>

                      <div style={{ fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.5 }}>
                        {replayResult.before.outcomeSummary}
                      </div>

                      <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                        {replayResult.before.steps.map((step) => (
                          <div key={`b-${step.stepNumber}`} className={`wg-replay-step ${step.status}`}>
                            <span className="wg-span-index">{step.stepNumber}</span>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  gap: 6,
                                  flexWrap: "wrap",
                                  marginBottom: 3,
                                }}
                              >
                                <span className="mono" style={{ fontWeight: 600, fontSize: 12 }}>
                                  {step.toolName}
                                </span>
                                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                  <span className="mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>
                                    {step.latencyMs}ms · ${step.costUsd.toFixed(4)}
                                  </span>
                                  <StepStatusTag status={step.status} />
                                </div>
                              </div>
                              <div style={{ fontSize: 12, fontWeight: 500 }}>{step.summary}</div>
                              <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                                {step.detail}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Right: With Continual Learning MCP Memory */}
                    <div
                      style={{
                        border:
                          replayResult.after.verdict === "PASS"
                            ? "1px solid #99f6e4"
                            : "1px solid #fecaca",
                        borderRadius: 10,
                        background:
                          replayResult.after.verdict === "PASS" ? "#f7fefe" : "#fffafa",
                        padding: 15,
                        display: "flex",
                        flexDirection: "column",
                        gap: 12,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 700, fontSize: 14 }}>
                            {memoryEnabled
                              ? "With Continual Learning MCP Memory"
                              : "Memory Disabled (Baseline Behavior)"}
                          </div>
                          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                            {memoryEnabled
                              ? "Pre-step institutional memory injection prevents rejection loop"
                              : "Toggle Continual Learning MCP ON to verify memory-guided execution"}
                          </div>
                        </div>
                        <VerdictBadge verdict={replayResult.after.verdict} />
                      </div>

                      <div className="wg-meta-strip" style={{ background: "#ffffff" }}>
                        <div>
                          <div className="wg-meta-item-label">Latency</div>
                          <div className="wg-meta-item-val mono" style={{ color: "var(--accent-teal)" }}>
                            {(replayResult.after.totalLatencyMs / 1000).toFixed(2)}s
                          </div>
                        </div>
                        <div>
                          <div className="wg-meta-item-label">Total Cost</div>
                          <div className="wg-meta-item-val mono" style={{ color: "var(--accent-teal)" }}>
                            ${replayResult.after.totalCostUsd.toFixed(4)}
                          </div>
                        </div>
                        <div>
                          <div className="wg-meta-item-label">Retries</div>
                          <div className="wg-meta-item-val mono" style={{ color: "var(--pass-text)" }}>
                            {replayResult.after.retries}
                          </div>
                        </div>
                        <div>
                          <div className="wg-meta-item-label">Tool Calls</div>
                          <div className="wg-meta-item-val mono">
                            {replayResult.after.toolCalls}
                          </div>
                        </div>
                      </div>

                      <div style={{ fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.5 }}>
                        {replayResult.after.outcomeSummary}
                      </div>

                      <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                        {replayResult.after.steps.map((step) => (
                          <div key={`a-${step.stepNumber}`} className={`wg-replay-step ${step.status}`}>
                            <span className="wg-span-index">{step.stepNumber}</span>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  gap: 6,
                                  flexWrap: "wrap",
                                  marginBottom: 3,
                                }}
                              >
                                <span className="mono" style={{ fontWeight: 600, fontSize: 12 }}>
                                  {step.toolName}
                                </span>
                                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                  <span className="mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>
                                    {step.latencyMs}ms · ${step.costUsd.toFixed(4)}
                                  </span>
                                  <StepStatusTag status={step.status} />
                                </div>
                              </div>
                              <div style={{ fontSize: 12, fontWeight: 500 }}>{step.summary}</div>
                              <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                                {step.detail}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </section>
      )}

      {/* SECTION B: PER-SETTING AGENT FINOPS DECISION BOARD */}
      {(focus === "all" || focus === "finops") && (
        <section style={{ display: "flex", flexDirection: "column", gap: 16 }} aria-label="Agent FinOps Decision Board">
          <div className="wg-card">
            <div className="wg-card-header">
              <div>
                <h2 className="wg-card-title">
                  <TrendingUp size={16} />
                  Per-Setting Agent FinOps Decision Board (&ldquo;Cheaper to Build, Costlier to
                  Run&rdquo;)
                </h2>
                <p className="wg-card-subtitle">
                  Compare true per-task inference, retry waste, and clinician HITL review overhead
                  against staff time saved across hospital settings
                </p>
              </div>
              {finopsLoading && (
                <span className="wg-badge wg-badge-info">Recalculating via Edge API…</span>
              )}
            </div>

            <div className="wg-card-body" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              {/* Interactive FinOps Control Bar */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
                  gap: 12,
                  padding: 14,
                  borderRadius: 10,
                  background: "var(--bg-canvas)",
                  border: "1px solid var(--border-hairline)",
                  alignItems: "center",
                }}
              >
                <div className="wg-switch-row" style={{ background: "#ffffff" }}>
                  <div>
                    <div className="wg-switch-label">Fast-Model Tier Routing</div>
                    <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                      Route routine extraction steps to low-cost tier
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={finopsInput.enableFastModelRouting}
                    aria-label="Toggle fast-model tier routing"
                    className={`wg-switch ${finopsInput.enableFastModelRouting ? "on" : ""}`}
                    onClick={() =>
                      void updateFinops({
                        ...finopsInput,
                        enableFastModelRouting: !finopsInput.enableFastModelRouting,
                      })
                    }
                  >
                    <span className="wg-switch-thumb" />
                  </button>
                </div>

                <div className="wg-switch-row" style={{ background: "#ffffff" }}>
                  <div>
                    <div className="wg-switch-label">Continual Learning Retry Elimination</div>
                    <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                      Eliminate repeat DME/auth retry loops via MCP memory
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={finopsInput.enableContinualLearningRetryReduction}
                    aria-label="Toggle continual learning retry elimination"
                    className={`wg-switch ${
                      finopsInput.enableContinualLearningRetryReduction ? "on-teal" : ""
                    }`}
                    onClick={() =>
                      void updateFinops({
                        ...finopsInput,
                        enableContinualLearningRetryReduction:
                          !finopsInput.enableContinualLearningRetryReduction,
                      })
                    }
                  >
                    <span className="wg-switch-thumb" />
                  </button>
                </div>

                <div
                  style={{
                    padding: "8px 12px",
                    borderRadius: 8,
                    background: "#ffffff",
                    border: "1px solid var(--border-hairline)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      fontSize: 12.5,
                    }}
                  >
                    <label htmlFor="finops-rate" style={{ fontWeight: 500 }}>
                      Clinician HITL Rate
                    </label>
                    <strong className="mono" style={{ color: "var(--accent-indigo)" }}>
                      ${finopsInput.clinicianHourlyRateUsd}/hr
                    </strong>
                  </div>
                  <input
                    id="finops-rate"
                    type="range"
                    min={80}
                    max={240}
                    step={10}
                    className="wg-slider"
                    value={finopsInput.clinicianHourlyRateUsd}
                    onChange={(e) =>
                      void updateFinops({
                        ...finopsInput,
                        clinicianHourlyRateUsd: Number(e.target.value),
                      })
                    }
                  />
                </div>
              </div>

              {/* Portfolio Totals Banner */}
              <div className="wg-kpi-grid">
                <div className="wg-kpi-card">
                  <div className="wg-kpi-label">
                    <span>Monthly Net Impact</span>
                    <DollarSign size={15} color="#0d9488" />
                  </div>
                  <div
                    className={`wg-kpi-value ${
                      finopsReport.totalMonthlyNetImpactUsd >= 0 ? "teal" : "fail"
                    }`}
                  >
                    {formatUsd(finopsReport.totalMonthlyNetImpactUsd, true)}
                  </div>
                  <div className="wg-kpi-meta">
                    <span>Across {finopsReport.settings.length} hospital settings</span>
                  </div>
                </div>

                <div className="wg-kpi-card">
                  <div className="wg-kpi-label">Monthly Total Cost</div>
                  <div className="wg-kpi-value">
                    {formatUsd(finopsReport.totalMonthlyCostUsd)}
                  </div>
                  <div className="wg-kpi-meta">
                    <span>Inference + retries + clinician HITL</span>
                  </div>
                </div>

                <div className="wg-kpi-card">
                  <div className="wg-kpi-label">Monthly Gross Value</div>
                  <div className="wg-kpi-value indigo">
                    {formatUsd(finopsReport.totalMonthlyGrossValueUsd)}
                  </div>
                  <div className="wg-kpi-meta">
                    <span>Measured clinical staff time saved</span>
                  </div>
                </div>

                <div className="wg-kpi-card">
                  <div className="wg-kpi-label">Savings vs. Baseline</div>
                  <div className="wg-kpi-value pass">
                    {formatUsd(finopsReport.monthlySavingsVsBaselineUsd, true)}
                  </div>
                  <div className="wg-kpi-meta">
                    <span>From active routing &amp; memory optimizations</span>
                  </div>
                </div>
              </div>

              {/* Horizontal Diverging Bar Chart */}
              <div
                style={{
                  border: "1px solid var(--border-hairline)",
                  borderRadius: 10,
                  padding: "14px 16px",
                  background: "var(--bg-surface)",
                }}
              >
                <div className="wg-label" style={{ marginBottom: 8 }}>
                  Monthly Net Impact by Clinical Setting ($/month)
                </div>
                <FinOpsDivergingChart settings={finopsReport.settings} />
              </div>

              {/* 4 Clinical Setting Economics Cards */}
              <div className="wg-finops-grid">
                {finopsReport.settings.map((setting) => (
                  <div
                    key={setting.settingId}
                    className={`wg-finops-card ${setting.recommendation}`}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        justifyContent: "space-between",
                        gap: 10,
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 15 }}>
                          {setting.settingName}
                        </div>
                        <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                          {setting.agentName} ·{" "}
                          <span className="mono">
                            {setting.monthlyTasks.toLocaleString("en-US")} tasks/mo
                          </span>
                        </div>
                      </div>
                      <RecommendationBadge recommendation={setting.recommendation} />
                    </div>

                    {/* Per-task unit cost breakdown */}
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                        gap: 8,
                        padding: "10px 12px",
                        borderRadius: 8,
                        background: "var(--bg-canvas)",
                        border: "1px solid var(--border-hairline)",
                        fontSize: 12,
                      }}
                    >
                      <div>
                        <div style={{ color: "var(--text-muted)", fontSize: 11 }}>Model Tokens / Task</div>
                        <div className="mono" style={{ fontWeight: 600 }}>
                          ${setting.effectiveModelCostPerTask.toFixed(3)}
                          {setting.effectiveModelCostPerTask < setting.baseModelCostPerTask && (
                            <span
                              style={{
                                marginLeft: 5,
                                fontSize: 10.5,
                                color: "var(--pass-text)",
                              }}
                            >
                              (base ${setting.baseModelCostPerTask.toFixed(3)})
                            </span>
                          )}
                        </div>
                      </div>
                      <div>
                        <div style={{ color: "var(--text-muted)", fontSize: 11 }}>Retry Waste / Task</div>
                        <div className="mono" style={{ fontWeight: 600 }}>
                          ${setting.effectiveRetryCostPerTask.toFixed(3)}
                        </div>
                      </div>
                      <div>
                        <div style={{ color: "var(--text-muted)", fontSize: 11 }}>
                          Clinician HITL ({setting.clinicianReviewMinutesPerTask}m)
                        </div>
                        <div className="mono" style={{ fontWeight: 600 }}>
                          ${setting.clinicianReviewCostPerTask.toFixed(2)}
                        </div>
                      </div>
                      <div>
                        <div style={{ color: "var(--text-muted)", fontSize: 11 }}>
                          Gross Saved ({setting.staffMinutesSavedPerTask}m)
                        </div>
                        <div className="mono" style={{ fontWeight: 600, color: "var(--accent-teal)" }}>
                          ${setting.grossValuePerTask.toFixed(2)}
                        </div>
                      </div>
                    </div>

                    {/* Highlighted Bottom Line */}
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                        gap: 8,
                        paddingTop: 4,
                      }}
                    >
                      <div>
                        <div className="wg-meta-item-label">Net / Task</div>
                        <div
                          className="mono"
                          style={{
                            fontSize: 15,
                            fontWeight: 700,
                            color:
                              setting.netValuePerTask >= 0
                                ? "var(--pass-text)"
                                : "var(--fail-text)",
                          }}
                        >
                          {setting.netValuePerTask >= 0 ? "+" : "-"}$
                          {Math.abs(setting.netValuePerTask).toFixed(2)}
                        </div>
                      </div>
                      <div>
                        <div className="wg-meta-item-label">Monthly Net</div>
                        <div
                          className="mono"
                          style={{
                            fontSize: 15,
                            fontWeight: 700,
                            color:
                              setting.monthlyNetImpactUsd >= 0
                                ? "var(--pass-text)"
                                : "var(--fail-text)",
                          }}
                        >
                          {formatUsd(setting.monthlyNetImpactUsd, true)}
                        </div>
                      </div>
                      <div>
                        <div className="wg-meta-item-label">ROI</div>
                        <div
                          className="mono"
                          style={{
                            fontSize: 15,
                            fontWeight: 700,
                            color:
                              setting.roiPct >= 0 ? "var(--accent-indigo)" : "var(--fail-text)",
                          }}
                        >
                          {setting.roiPct >= 0 ? `+${setting.roiPct}%` : `${setting.roiPct}%`}
                        </div>
                      </div>
                    </div>

                    <div
                      style={{
                        fontSize: 12.5,
                        color: "var(--text-secondary)",
                        lineHeight: 1.5,
                        paddingTop: 8,
                        borderTop: "1px solid var(--border-hairline)",
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 7,
                      }}
                    >
                      <Clock size={14} style={{ flexShrink: 0, marginTop: 2, color: "var(--text-muted)" }} />
                      <span>{setting.rationale}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}
    </>
  );
}
