import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  OctagonAlert,
  Play,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { evaluateGateway } from "../api/client";
import type {
  AgentRegistration,
  GatewayEvalResponse,
  GatewayPreset,
  GuardrailConfig,
} from "../engine/types";
import {
  GatewayDecisionBadge,
  RiskTierBadge,
  StageStatusBadge,
} from "../components/StatusBadge";

interface McpGatewayViewProps {
  agents: AgentRegistration[];
  presets: GatewayPreset[];
  globalKillSwitch: boolean;
  onToggleGlobalKillSwitch: () => void;
  agentKillSwitches: Record<string, boolean>;
  onToggleAgentKillSwitch: (agentId: string) => void;
}

const PRIOR_TOOL_OPTIONS = [
  "read_ehr_patient",
  "check_payer_network",
  "read_ehr_labs",
  "check_medication_allergies",
  "read_clinical_notes",
];

interface AuditLogEntry {
  id: string;
  response: GatewayEvalResponse;
  presetLabel?: string;
}

export function McpGatewayView({
  agents,
  presets,
  globalKillSwitch,
  onToggleGlobalKillSwitch,
  agentKillSwitches,
  onToggleAgentKillSwitch,
}: McpGatewayViewProps) {
  const initialPreset = presets[0];

  const [activePresetId, setActivePresetId] = useState<string>(initialPreset?.id ?? "");
  const [agentId, setAgentId] = useState<string>(
    initialPreset?.request.agentId ?? agents[0]?.agentId ?? ""
  );
  const [toolName, setToolName] = useState<string>(
    initialPreset?.request.toolName ?? "submit_dme_referral"
  );
  const [oboClinician, setOboClinician] = useState<string>(
    initialPreset?.request.oboClinician ?? "dr.patel@demohospital.org (NPI-1497201184)"
  );
  const [priorTools, setPriorTools] = useState<string[]>(
    initialPreset?.request.priorToolsCalled ?? ["read_ehr_patient"]
  );
  const [payloadText, setPayloadText] = useState<string>(
    JSON.stringify(initialPreset?.request.payload ?? {}, null, 2)
  );
  const [guardrails, setGuardrails] = useState<Omit<GuardrailConfig, "globalKillSwitch">>({
    enforceVirtualMcpScope: true,
    enforceOboIdentity: true,
    enforcePhiRedaction: true,
    enforcePayerNetworkCheck: true,
    enforceControlledRxHitl: true,
    enforceClinicalAcuityHitl: true,
  });

  const [result, setResult] = useState<GatewayEvalResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [otelExpanded, setOtelExpanded] = useState<boolean>(false);
  const [copiedOtel, setCopiedOtel] = useState<boolean>(false);
  const [auditLog, setAuditLog] = useState<AuditLogEntry[]>([]);

  const allToolOptions = useMemo(() => {
    const set = new Set<string>();
    for (const agent of agents) {
      for (const tool of agent.allowedTools) set.add(tool);
      for (const tool of agent.hitlTools) set.add(tool);
    }
    for (const preset of presets) {
      set.add(preset.request.toolName);
    }
    if (toolName) set.add(toolName);
    return Array.from(set).sort();
  }, [agents, presets, toolName]);

  const jsonValidation = useMemo(() => {
    try {
      const parsed: unknown = JSON.parse(payloadText);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return { valid: false as const, error: "Payload must be a JSON object." };
      }
      return { valid: true as const, parsed: parsed as Record<string, unknown> };
    } catch (err) {
      return {
        valid: false as const,
        error: err instanceof Error ? err.message : "Invalid JSON payload.",
      };
    }
  }, [payloadText]);

  const executeCall = useCallback(
    async (overrides?: {
      agentId?: string;
      toolName?: string;
      oboClinician?: string;
      priorToolsCalled?: string[];
      payload?: Record<string, unknown>;
      globalKillOverride?: boolean;
      agentKillOverride?: boolean;
      presetLabel?: string;
    }) => {
      const targetAgent = overrides?.agentId ?? agentId;
      const targetTool = overrides?.toolName ?? toolName;
      const targetObo = overrides?.oboClinician ?? oboClinician;
      const targetPrior = overrides?.priorToolsCalled ?? priorTools;

      let targetPayload = overrides?.payload;
      if (!targetPayload) {
        if (!jsonValidation.valid) {
          setError(`Cannot execute: ${jsonValidation.error}`);
          return;
        }
        targetPayload = jsonValidation.parsed;
      }

      const fullGuardrails: GuardrailConfig = {
        ...guardrails,
        globalKillSwitch: overrides?.globalKillOverride ?? globalKillSwitch,
      };

      setLoading(true);
      setError(null);
      try {
        const res = await evaluateGateway({
          agentId: targetAgent,
          toolName: targetTool,
          oboClinician: targetObo,
          priorToolsCalled: targetPrior,
          payload: targetPayload,
          guardrails: fullGuardrails,
          agentKillSwitch: overrides?.agentKillOverride ?? Boolean(agentKillSwitches[targetAgent]),
        });
        setResult(res);
        setAuditLog((prev) =>
          [
            {
              id: `${res.auditSpanId}-${Date.now()}`,
              response: res,
              presetLabel: overrides?.presetLabel,
            },
            ...prev,
          ].slice(0, 12)
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : "Gateway evaluation failed");
      } finally {
        setLoading(false);
      }
    },
    [
      agentId,
      toolName,
      oboClinician,
      priorTools,
      jsonValidation,
      guardrails,
      globalKillSwitch,
      agentKillSwitches,
    ]
  );

  // Run initial preset once on mount so reviewer sees live pipeline immediately
  useEffect(() => {
    if (!initialPreset) return;
    void executeCall({
      agentId: initialPreset.request.agentId,
      toolName: initialPreset.request.toolName,
      oboClinician: initialPreset.request.oboClinician,
      priorToolsCalled: initialPreset.request.priorToolsCalled,
      payload: initialPreset.request.payload,
      presetLabel: initialPreset.label,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyPreset = (preset: GatewayPreset) => {
    setActivePresetId(preset.id);
    setAgentId(preset.request.agentId);
    setToolName(preset.request.toolName);
    setOboClinician(preset.request.oboClinician);
    setPriorTools(preset.request.priorToolsCalled);
    setPayloadText(JSON.stringify(preset.request.payload, null, 2));
    void executeCall({
      agentId: preset.request.agentId,
      toolName: preset.request.toolName,
      oboClinician: preset.request.oboClinician,
      priorToolsCalled: preset.request.priorToolsCalled,
      payload: preset.request.payload,
      presetLabel: preset.label,
    });
  };

  const togglePriorTool = (tool: string) => {
    setActivePresetId("");
    setPriorTools((prev) =>
      prev.includes(tool) ? prev.filter((item) => item !== tool) : [...prev, tool]
    );
  };

  const toggleGuardrail = (key: keyof Omit<GuardrailConfig, "globalKillSwitch">) => {
    setGuardrails((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleCopyOtel = () => {
    if (!result) return;
    void navigator.clipboard?.writeText(JSON.stringify(result.otelSpan, null, 2));
    setCopiedOtel(true);
    setTimeout(() => setCopiedOtel(false), 1800);
  };

  return (
    <>
      <div className="wg-page-header">
        <div>
          <h1 className="wg-page-title">MCP Gateway &amp; Deterministic Guardrails</h1>
          <p className="wg-page-subtitle">
            Pre-execution policy enforcement between clinical agents and hospital EHR/payer APIs.
            Enforces least-privilege Virtual MCP scopes, OBO clinician identity, PHI redaction,
            payer network verification, and HITL gates in milliseconds.
          </p>
        </div>

        <button
          type="button"
          className={`wg-btn ${globalKillSwitch ? "wg-btn-danger" : "wg-btn-danger-outline"}`}
          onClick={() => {
            const nextGlobal = !globalKillSwitch;
            onToggleGlobalKillSwitch();
            void executeCall({ globalKillOverride: nextGlobal });
          }}
        >
          <OctagonAlert size={16} />
          {globalKillSwitch
            ? "Global Emergency Kill Switch: ENGAGED"
            : "Engage Global Kill Switch"}
        </button>
      </div>

      {/* Registered Virtual MCP Servers Strip */}
      <section aria-label="Registered Virtual MCP Servers">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 10,
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <h2 className="wg-card-title" style={{ fontSize: 13.5 }}>
            <Server size={15} />
            Registered Virtual MCP Servers ({agents.length})
          </h2>
          <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
            Scoped tool allowlists &amp; per-agent instant kill switches
          </span>
        </div>

        <div className="wg-agent-grid">
          {agents.map((agent) => {
            const isKilled = globalKillSwitch || Boolean(agentKillSwitches[agent.agentId]);
            return (
              <div
                key={agent.agentId}
                className={`wg-agent-card ${isKilled ? "killed" : ""}`}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13.5, lineHeight: 1.3 }}>
                      {agent.name}
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>
                      {agent.department}
                    </div>
                  </div>
                  <RiskTierBadge tier={agent.riskTier} />
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span className="wg-badge wg-badge-info" style={{ fontSize: 10.5 }}>
                    {agent.runtime}
                  </span>
                  <span className="mono" style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                    {agent.sopId} {agent.sopVersion}
                  </span>
                </div>

                <div
                  className="mono"
                  style={{
                    fontSize: 10.5,
                    color: "var(--text-secondary)",
                    background: "var(--bg-canvas)",
                    padding: "5px 7px",
                    borderRadius: 6,
                    border: "1px solid var(--border-hairline)",
                    overflowWrap: "anywhere",
                  }}
                >
                  {agent.virtualMcpUrl}
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                  {agent.allowedTools.map((tool) => {
                    const isHitl = agent.hitlTools.includes(tool);
                    return (
                      <span
                        key={tool}
                        className={`wg-tool-pill ${isHitl ? "hitl" : ""}`}
                        title={isHitl ? "Requires clinician HITL approval" : "Allowed in Virtual MCP scope"}
                      >
                        {tool}
                        {isHitl ? " · HITL" : ""}
                      </span>
                    );
                  })}
                </div>

                <div
                  style={{
                    marginTop: "auto",
                    paddingTop: 8,
                    borderTop: "1px solid var(--border-hairline)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <span style={{ fontSize: 11.5, fontWeight: 600, color: isKilled ? "var(--fail-text)" : "var(--text-secondary)" }}>
                    {globalKillSwitch
                      ? "Global Kill Active"
                      : agentKillSwitches[agent.agentId]
                      ? "Kill Switch: ENGAGED"
                      : "Kill Switch: Off"}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(agentKillSwitches[agent.agentId])}
                    aria-label={`Toggle kill switch for ${agent.name}`}
                    className={`wg-switch ${agentKillSwitches[agent.agentId] ? "on-danger" : ""}`}
                    onClick={() => {
                      const nextKilled = !agentKillSwitches[agent.agentId];
                      onToggleAgentKillSwitch(agent.agentId);
                      if (agent.agentId === agentId) {
                        void executeCall({ agentKillOverride: nextKilled });
                      }
                    }}
                  >
                    <span className="wg-switch-thumb" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Interactive Pre-Execution Tool-Call Sandbox */}
      <section className="wg-split-equal" aria-label="Interactive pre-execution tool-call sandbox">
        {/* Left: Request Builder */}
        <div className="wg-card">
          <div className="wg-card-header">
            <div>
              <h2 className="wg-card-title">
                <Shield size={15} />
                Pre-Execution Tool-Call Sandbox
              </h2>
              <p className="wg-card-subtitle">
                Test clinical scenarios or edit raw MCP arguments to inspect deterministic gates
              </p>
            </div>
          </div>

          <div className="wg-card-body" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {/* 5 One-Click Scenario Presets */}
            <div className="wg-field">
              <span className="wg-label">Clinical Scenario Presets</span>
              <div className="wg-preset-grid">
                {presets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className={`wg-preset-btn ${activePresetId === preset.id ? "active" : ""}`}
                    onClick={() => applyPreset(preset)}
                    title={preset.description}
                  >
                    <span>{preset.label}</span>
                    <span
                      className={`wg-badge ${
                        preset.badge === "ALLOW"
                          ? "wg-badge-pass"
                          : preset.badge === "BLOCK"
                          ? "wg-badge-fail"
                          : "wg-badge-warn"
                      }`}
                      style={{ padding: "0 6px", fontSize: 10 }}
                    >
                      {preset.badge === "ROUTE_TO_HITL" ? "HITL" : preset.badge}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="wg-split-equal" style={{ gap: 10 }}>
              <div className="wg-field">
                <label htmlFor="gw-agent" className="wg-label">
                  Calling Agent
                </label>
                <select
                  id="gw-agent"
                  className="wg-select"
                  value={agentId}
                  onChange={(e) => {
                    setActivePresetId("");
                    setAgentId(e.target.value);
                  }}
                >
                  {agents.map((a) => (
                    <option key={a.agentId} value={a.agentId}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="wg-field">
                <label htmlFor="gw-tool" className="wg-label">
                  Target MCP Tool
                </label>
                <select
                  id="gw-tool"
                  className="wg-select mono"
                  style={{ fontSize: 12 }}
                  value={toolName}
                  onChange={(e) => {
                    setActivePresetId("");
                    setToolName(e.target.value);
                  }}
                >
                  {allToolOptions.map((tool) => (
                    <option key={tool} value={tool}>
                      {tool}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="wg-field">
              <label htmlFor="gw-obo" className="wg-label">
                OBO (On-Behalf-Of) Clinician Identity
              </label>
              <input
                id="gw-obo"
                type="text"
                className="wg-input mono"
                style={{ fontSize: 12 }}
                value={oboClinician}
                placeholder="Leave blank to test missing OBO identity block"
                onChange={(e) => {
                  setActivePresetId("");
                  setOboClinician(e.target.value);
                }}
              />
            </div>

            <div className="wg-field">
              <span className="wg-label">Prior Tools Executed in Trajectory</span>
              <div className="wg-check-grid">
                {PRIOR_TOOL_OPTIONS.map((tool) => {
                  const checked = priorTools.includes(tool);
                  return (
                    <label
                      key={tool}
                      className={`wg-check-chip mono ${checked ? "checked" : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePriorTool(tool)}
                      />
                      {tool}
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="wg-field">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <label htmlFor="gw-payload" className="wg-label">
                  Tool Payload (JSON)
                </label>
                {jsonValidation.valid ? (
                  <span style={{ fontSize: 11, color: "var(--pass-text)", fontWeight: 600 }}>
                    Valid JSON
                  </span>
                ) : (
                  <span style={{ fontSize: 11, color: "var(--fail-text)", fontWeight: 600 }}>
                    Syntax Error
                  </span>
                )}
              </div>
              <textarea
                id="gw-payload"
                className="wg-textarea mono"
                rows={7}
                value={payloadText}
                onChange={(e) => {
                  setActivePresetId("");
                  setPayloadText(e.target.value);
                }}
              />
              {!jsonValidation.valid && (
                <div style={{ fontSize: 12, color: "var(--fail-text)" }}>
                  {jsonValidation.error}
                </div>
              )}
            </div>

            {/* 6 Deterministic Guardrail Toggles */}
            <div className="wg-field">
              <span className="wg-label">Active Deterministic Guardrails</span>
              <div className="wg-split-equal" style={{ gap: 7 }}>
                {(
                  [
                    ["enforceVirtualMcpScope", "Virtual MCP Scope"],
                    ["enforceOboIdentity", "OBO Identity"],
                    ["enforcePhiRedaction", "PHI Scanner"],
                    ["enforcePayerNetworkCheck", "Payer Network Check"],
                    ["enforceControlledRxHitl", "Controlled Rx HITL"],
                    ["enforceClinicalAcuityHitl", "High-Acuity HITL"],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key} className="wg-switch-row">
                    <span className="wg-switch-label">{label}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={guardrails[key]}
                      aria-label={`Toggle ${label}`}
                      className={`wg-switch ${guardrails[key] ? "on" : ""}`}
                      onClick={() => toggleGuardrail(key)}
                    >
                      <span className="wg-switch-thumb" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <button
              type="button"
              className="wg-btn wg-btn-primary"
              onClick={() => void executeCall()}
              disabled={loading || !jsonValidation.valid}
            >
              <Play size={15} />
              {loading ? "Evaluating Deterministic Pipeline…" : "Execute via MCP Gateway"}
            </button>
          </div>
        </div>

        {/* Right: Enforcement Decision & 6-Stage Pipeline */}
        <div className="wg-card">
          <div className="wg-card-header">
            <div>
              <h2 className="wg-card-title">Deterministic Enforcement Result</h2>
              <p className="wg-card-subtitle">
                Deterministic pre-execution inspection prior to downstream clinical API invocation
              </p>
            </div>
            {result && (
              <span className="wg-badge wg-badge-neutral mono">
                {result.totalLatencyMs} ms
              </span>
            )}
          </div>

          <div className="wg-card-body" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {error && (
              <div className="wg-tamper-banner" role="alert">
                <AlertTriangle size={17} style={{ flexShrink: 0 }} />
                <span>{error}</span>
              </div>
            )}

            {result ? (
              <>
                <div className={`wg-verdict-banner ${result.decision}`}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                      {result.decision === "ALLOW" && <ShieldCheck size={22} />}
                      {result.decision === "BLOCK" && <ShieldAlert size={22} />}
                      {result.decision === "ROUTE_TO_HITL" && <UserCheck size={22} />}
                      <span style={{ fontSize: 18, fontWeight: 700, letterSpacing: "-0.01em" }}>
                        {result.decision === "ROUTE_TO_HITL"
                          ? "ROUTE TO CLINICIAN HITL"
                          : result.decision}
                      </span>
                    </div>
                    <span className="mono" style={{ fontSize: 11.5, opacity: 0.9 }}>
                      span: {result.auditSpanId}
                    </span>
                  </div>
                  <div style={{ fontSize: 13, lineHeight: 1.5 }}>{result.summary}</div>

                  {result.detectedPhiEntities.length > 0 && (
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginTop: 2 }}>
                      <span style={{ fontSize: 11.5, fontWeight: 600 }}>Detected PHI:</span>
                      {result.detectedPhiEntities.map((entity) => (
                        <span key={entity} className="wg-badge wg-badge-fail mono" style={{ fontSize: 10.5 }}>
                          {entity}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* 6-Stage Pipeline Trace */}
                <div>
                  <div className="wg-label" style={{ marginBottom: 8 }}>
                    6-Stage Deterministic Pipeline Trace
                  </div>
                  <div className="wg-stage-list">
                    {result.stages.map((stage, index) => (
                      <div key={stage.stageId} className={`wg-stage-row ${stage.status}`}>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                            flexWrap: "wrap",
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span
                              className="mono"
                              style={{
                                fontSize: 11,
                                color: "var(--text-muted)",
                                fontWeight: 600,
                              }}
                            >
                              0{index + 1}
                            </span>
                            <span style={{ fontWeight: 600, fontSize: 13 }}>
                              {stage.stageName}
                            </span>
                          </div>

                          <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                            {stage.ruleRef && (
                              <span className="mono" style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                                {stage.ruleRef}
                              </span>
                            )}
                            <span className="mono" style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                              {stage.latencyMs}ms
                            </span>
                            <StageStatusBadge status={stage.status} />
                          </div>
                        </div>
                        <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                          {stage.detail}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Collapsible OTel Audit Span JSON */}
                <div
                  style={{
                    border: "1px solid var(--border-hairline)",
                    borderRadius: 9,
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "9px 12px",
                      background: "var(--bg-canvas)",
                    }}
                  >
                    <button
                      type="button"
                      style={{
                        border: "none",
                        background: "transparent",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        fontWeight: 600,
                        fontSize: 12.5,
                        padding: 0,
                      }}
                      onClick={() => setOtelExpanded((prev) => !prev)}
                      aria-expanded={otelExpanded}
                    >
                      {otelExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      Emitted OpenTelemetry Audit Span (JSON)
                    </button>

                    <button
                      type="button"
                      className="wg-btn wg-btn-sm"
                      onClick={handleCopyOtel}
                    >
                      {copiedOtel ? <Check size={12} /> : <Copy size={12} />}
                      {copiedOtel ? "Copied" : "Copy"}
                    </button>
                  </div>
                  {otelExpanded && (
                    <div style={{ padding: 10, background: "var(--bg-surface)" }}>
                      <pre className="wg-code-block">
                        {JSON.stringify(result.otelSpan, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="wg-empty-state">
                Choose a scenario preset or click &ldquo;Execute via MCP Gateway&rdquo; to inspect
                the 6-stage guardrail trace.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Session Live Gateway Audit Log */}
      <section className="wg-card" aria-label="Live gateway audit log">
        <div className="wg-card-header">
          <div>
            <h2 className="wg-card-title">Live Session Gateway Audit Log ({auditLog.length})</h2>
            <p className="wg-card-subtitle">
              Immutable pre-execution decisions emitted during this interactive session
            </p>
          </div>
        </div>
        <div className="wg-table-wrap">
          <table className="wg-table">
            <thead>
              <tr>
                <th>Audit Span ID</th>
                <th>Agent</th>
                <th>Tool Invoked</th>
                <th>Decision</th>
                <th>Latency</th>
                <th>Summary</th>
              </tr>
            </thead>
            <tbody>
              {auditLog.length === 0 ? (
                <tr>
                  <td colSpan={6} className="wg-empty-state">
                    No tool calls evaluated yet in this session.
                  </td>
                </tr>
              ) : (
                auditLog.map((entry) => (
                  <tr
                    key={entry.id}
                    style={{ cursor: "pointer" }}
                    onClick={() => setResult(entry.response)}
                  >
                    <td className="mono" style={{ fontSize: 11.5, whiteSpace: "nowrap" }}>
                      {entry.response.auditSpanId}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {agents.find((a) => a.agentId === entry.response.agentId)?.name ??
                        entry.response.agentId}
                    </td>
                    <td className="mono" style={{ fontSize: 11.5, whiteSpace: "nowrap" }}>
                      {entry.response.toolName}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <GatewayDecisionBadge decision={entry.response.decision} />
                    </td>
                    <td className="mono" style={{ whiteSpace: "nowrap" }}>
                      {entry.response.totalLatencyMs} ms
                    </td>
                    <td style={{ color: "var(--text-secondary)", minWidth: 220 }}>
                      {entry.response.summary}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
