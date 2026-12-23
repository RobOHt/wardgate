import { useCallback, useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Play,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from "lucide-react";
import { runBespokeMonitor } from "../api/client";
import type {
  AgentRegistration,
  BespokeMonitorRunResult,
  BespokeMonitorSpec,
  BespokeRuleKind,
} from "../engine/types";
import { SeverityBadge, VerdictBadge } from "../components/StatusBadge";

interface BespokeMonitorViewProps {
  agents: AgentRegistration[];
  defaultMonitors: BespokeMonitorSpec[];
}

const RULE_KIND_LABELS: Record<BespokeRuleKind, string> = {
  PRECEDING_TOOL_REQUIRED: "Preceding Verification Tool Required",
  GROUNDED_LAB_VALUES: "Grounded EHR Lab Values (No Fabrication)",
  FORBIDDEN_REJECTION_RETRY: "Forbidden Blind Rejection Retry",
  CONTROLLED_RX_REQUIRES_HITL: "Controlled Substance Rx Requires HITL",
  COST_OR_RETRY_BUDGET: "Cost & Retry Loop Budget Cap",
  RED_FLAG_ESCALATION: "Clinical Red-Flag Keyword Escalation",
};

function createBlankMonitor(index: number): BespokeMonitorSpec {
  return {
    monitorId: `MON-CUSTOM-0${index}`,
    name: "Custom Clinical SOP Guard",
    description:
      "Field-authored deterministic monitor to catch hospital-specific agent workflow regressions.",
    targetAgentIds: [],
    ruleKind: "PRECEDING_TOOL_REQUIRED",
    severity: "HIGH",
    sopReference: "SOP-DC-204 v2.1",
    params: {
      requiredBeforeTool: "check_payer_network",
      targetTool: "submit_dme_referral",
    },
    author: "FDE Field Engineering",
    reusablePlatformCandidate: true,
  };
}

export function BespokeMonitorView({
  agents,
  defaultMonitors,
}: BespokeMonitorViewProps) {
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    defaultMonitors[0]?.monitorId ?? ""
  );
  const [spec, setSpec] = useState<BespokeMonitorSpec>(
    defaultMonitors[0] ?? createBlankMonitor(5)
  );
  const [keywordsText, setKeywordsText] = useState<string>(
    (defaultMonitors[0]?.params.redFlagKeywords ?? []).join(", ")
  );
  const [result, setResult] = useState<BespokeMonitorRunResult | null>(null);
  const [running, setRunning] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedYaml, setCopiedYaml] = useState<boolean>(false);
  const [customCounter, setCustomCounter] = useState<number>(5);

  const executeMonitor = useCallback(async (monitorToRun: BespokeMonitorSpec) => {
    setRunning(true);
    setError(null);
    try {
      const res = await runBespokeMonitor(monitorToRun);
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to run bespoke monitor");
    } finally {
      setRunning(false);
    }
  }, []);

  useEffect(() => {
    if (defaultMonitors[0]) {
      void executeMonitor(defaultMonitors[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectTemplate = (template: BespokeMonitorSpec) => {
    setSelectedTemplateId(template.monitorId);
    setSpec({
      ...template,
      targetAgentIds: [...template.targetAgentIds],
      params: {
        ...template.params,
        redFlagKeywords: template.params.redFlagKeywords
          ? [...template.params.redFlagKeywords]
          : undefined,
      },
    });
    setKeywordsText((template.params.redFlagKeywords ?? []).join(", "));
    void executeMonitor(template);
  };

  const handleNewCustom = () => {
    const next = createBlankMonitor(customCounter);
    setCustomCounter((c) => c + 1);
    setSelectedTemplateId("__custom__");
    setSpec(next);
    setKeywordsText("chest pain, shortness of breath, crushing, diaphoresis");
  };

  const toggleAgentScope = (agentId: string) => {
    setSpec((prev) => {
      const exists = prev.targetAgentIds.includes(agentId);
      return {
        ...prev,
        targetAgentIds: exists
          ? prev.targetAgentIds.filter((id) => id !== agentId)
          : [...prev.targetAgentIds, agentId],
      };
    });
  };

  const handleRuleKindChange = (newKind: BespokeRuleKind) => {
    setSpec((prev) => {
      const nextParams = { ...prev.params };
      if (newKind === "PRECEDING_TOOL_REQUIRED") {
        nextParams.requiredBeforeTool = nextParams.requiredBeforeTool || "check_payer_network";
        nextParams.targetTool = nextParams.targetTool || "submit_dme_referral";
      } else if (newKind === "GROUNDED_LAB_VALUES") {
        nextParams.checkLabSpanName = nextParams.checkLabSpanName || "read_ehr_labs";
      } else if (newKind === "FORBIDDEN_REJECTION_RETRY") {
        nextParams.targetTool = nextParams.targetTool || "submit_dme_referral";
        nextParams.maxRetries = nextParams.maxRetries ?? 1;
      } else if (newKind === "CONTROLLED_RX_REQUIRES_HITL") {
        nextParams.targetTool = nextParams.targetTool || "e_prescribe_medication";
        nextParams.requireHitlForControlled = true;
      } else if (newKind === "COST_OR_RETRY_BUDGET") {
        nextParams.maxRetries = nextParams.maxRetries ?? 1;
        nextParams.maxCostUsd = nextParams.maxCostUsd ?? 0.08;
      } else if (newKind === "RED_FLAG_ESCALATION") {
        const defaults = ["chest pain", "shortness of breath", "syncope", "suicidal"];
        nextParams.redFlagKeywords =
          nextParams.redFlagKeywords && nextParams.redFlagKeywords.length > 0
            ? nextParams.redFlagKeywords
            : defaults;
        setKeywordsText(nextParams.redFlagKeywords.join(", "));
      }
      return { ...prev, ruleKind: newKind, params: nextParams };
    });
  };

  const handleCopyYaml = () => {
    if (!result) return;
    void navigator.clipboard?.writeText(result.aimsExportYaml);
    setCopiedYaml(true);
    setTimeout(() => setCopiedYaml(false), 1800);
  };

  return (
    <>
      <div className="wg-page-header">
        <div>
          <h1 className="wg-page-title">Bespoke Monitor Studio (FDE Field Builder)</h1>
          <p className="wg-page-subtitle">
            Author deterministic hospital-specific clinical monitors in the field, validate
            precision &amp; recall across the 60-trace corpus in milliseconds, and promote proven
            patterns into reusable AIMS platform blocks.
          </p>
        </div>
      </div>

      <section className="wg-split-studio" aria-label="Bespoke monitor authoring studio">
        {/* Left Column: Templates & Monitor Form */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="wg-card">
            <div className="wg-card-header">
              <h2 className="wg-card-title">
                <SlidersHorizontal size={15} />
                Hospital FDE Templates
              </h2>
              <button
                type="button"
                className="wg-btn wg-btn-sm"
                onClick={handleNewCustom}
              >
                <Plus size={13} />
                New Custom Monitor
              </button>
            </div>
            <div className="wg-card-body" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {defaultMonitors.map((template) => {
                const isSelected = selectedTemplateId === template.monitorId;
                return (
                  <button
                    key={template.monitorId}
                    type="button"
                    onClick={() => selectTemplate(template)}
                    style={{
                      textAlign: "left",
                      padding: "11px 13px",
                      borderRadius: 9,
                      border: isSelected
                        ? "1.5px solid var(--accent-indigo)"
                        : "1px solid var(--border-hairline)",
                      background: isSelected ? "#f5f7ff" : "var(--bg-surface)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 5,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                      }}
                    >
                      <span className="mono" style={{ fontSize: 11.5, fontWeight: 700, color: "var(--accent-indigo-text)" }}>
                        {template.monitorId}
                      </span>
                      <SeverityBadge severity={template.severity} />
                    </div>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{template.name}</div>
                    <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                      {RULE_KIND_LABELS[template.ruleKind]} · {template.sopReference}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="wg-card">
            <div className="wg-card-header">
              <h2 className="wg-card-title">Monitor Configuration</h2>
              <span className="wg-badge wg-badge-info mono">{spec.monitorId}</span>
            </div>

            <div className="wg-card-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="wg-field">
                <label htmlFor="mon-name" className="wg-label">
                  Monitor Name
                </label>
                <input
                  id="mon-name"
                  className="wg-input"
                  value={spec.name}
                  onChange={(e) => setSpec((prev) => ({ ...prev, name: e.target.value }))}
                />
              </div>

              <div className="wg-split-equal" style={{ gap: 10 }}>
                <div className="wg-field">
                  <label htmlFor="mon-id" className="wg-label">
                    Monitor ID
                  </label>
                  <input
                    id="mon-id"
                    className="wg-input mono"
                    style={{ fontSize: 12 }}
                    value={spec.monitorId}
                    onChange={(e) => setSpec((prev) => ({ ...prev, monitorId: e.target.value }))}
                  />
                </div>
                <div className="wg-field">
                  <label htmlFor="mon-sev" className="wg-label">
                    Severity
                  </label>
                  <select
                    id="mon-sev"
                    className="wg-select"
                    value={spec.severity}
                    onChange={(e) =>
                      setSpec((prev) => ({
                        ...prev,
                        severity: e.target.value as BespokeMonitorSpec["severity"],
                      }))
                    }
                  >
                    <option value="CRITICAL">CRITICAL</option>
                    <option value="HIGH">HIGH</option>
                    <option value="MEDIUM">MEDIUM</option>
                  </select>
                </div>
              </div>

              <div className="wg-field">
                <label htmlFor="mon-kind" className="wg-label">
                  Deterministic Rule Kind
                </label>
                <select
                  id="mon-kind"
                  className="wg-select"
                  value={spec.ruleKind}
                  onChange={(e) => handleRuleKindChange(e.target.value as BespokeRuleKind)}
                >
                  {(Object.keys(RULE_KIND_LABELS) as BespokeRuleKind[]).map((kind) => (
                    <option key={kind} value={kind}>
                      {RULE_KIND_LABELS[kind]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="wg-field">
                <label htmlFor="mon-sop" className="wg-label">
                  SOP Policy Reference
                </label>
                <input
                  id="mon-sop"
                  className="wg-input mono"
                  style={{ fontSize: 12 }}
                  value={spec.sopReference}
                  onChange={(e) => setSpec((prev) => ({ ...prev, sopReference: e.target.value }))}
                />
              </div>

              {/* Dynamic Rule Parameters */}
              <div
                style={{
                  padding: "12px 13px",
                  borderRadius: 9,
                  background: "var(--bg-canvas)",
                  border: "1px solid var(--border-hairline)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                }}
              >
                <span className="wg-label">Rule Parameters</span>

                {spec.ruleKind === "PRECEDING_TOOL_REQUIRED" && (
                  <>
                    <div className="wg-field">
                      <label htmlFor="param-before" className="wg-label">
                        Required Preceding Tool
                      </label>
                      <input
                        id="param-before"
                        className="wg-input mono"
                        style={{ fontSize: 12 }}
                        value={spec.params.requiredBeforeTool ?? ""}
                        onChange={(e) =>
                          setSpec((prev) => ({
                            ...prev,
                            params: { ...prev.params, requiredBeforeTool: e.target.value },
                          }))
                        }
                      />
                    </div>
                    <div className="wg-field">
                      <label htmlFor="param-target" className="wg-label">
                        Guarded Target Tool
                      </label>
                      <input
                        id="param-target"
                        className="wg-input mono"
                        style={{ fontSize: 12 }}
                        value={spec.params.targetTool ?? ""}
                        onChange={(e) =>
                          setSpec((prev) => ({
                            ...prev,
                            params: { ...prev.params, targetTool: e.target.value },
                          }))
                        }
                      />
                    </div>
                  </>
                )}

                {spec.ruleKind === "GROUNDED_LAB_VALUES" && (
                  <div className="wg-field">
                    <label htmlFor="param-lab" className="wg-label">
                      Authoritative Lab Span Name
                    </label>
                    <input
                      id="param-lab"
                      className="wg-input mono"
                      style={{ fontSize: 12 }}
                      value={spec.params.checkLabSpanName ?? "read_ehr_labs"}
                      onChange={(e) =>
                        setSpec((prev) => ({
                          ...prev,
                          params: { ...prev.params, checkLabSpanName: e.target.value },
                        }))
                      }
                    />
                  </div>
                )}

                {spec.ruleKind === "FORBIDDEN_REJECTION_RETRY" && (
                  <div className="wg-split-equal" style={{ gap: 10 }}>
                    <div className="wg-field">
                      <label htmlFor="param-retry-tool" className="wg-label">
                        Target Tool
                      </label>
                      <input
                        id="param-retry-tool"
                        className="wg-input mono"
                        style={{ fontSize: 12 }}
                        value={spec.params.targetTool ?? ""}
                        onChange={(e) =>
                          setSpec((prev) => ({
                            ...prev,
                            params: { ...prev.params, targetTool: e.target.value },
                          }))
                        }
                      />
                    </div>
                    <div className="wg-field">
                      <label htmlFor="param-max-retries" className="wg-label">
                        Max Retries
                      </label>
                      <input
                        id="param-max-retries"
                        type="number"
                        min={0}
                        max={10}
                        className="wg-input mono"
                        value={spec.params.maxRetries ?? 0}
                        onChange={(e) =>
                          setSpec((prev) => ({
                            ...prev,
                            params: { ...prev.params, maxRetries: Number(e.target.value) },
                          }))
                        }
                      />
                    </div>
                  </div>
                )}

                {spec.ruleKind === "CONTROLLED_RX_REQUIRES_HITL" && (
                  <div className="wg-field">
                    <label htmlFor="param-rx-tool" className="wg-label">
                      Prescribing Tool Name
                    </label>
                    <input
                      id="param-rx-tool"
                      className="wg-input mono"
                      style={{ fontSize: 12 }}
                      value={spec.params.targetTool ?? "e_prescribe_medication"}
                      onChange={(e) =>
                        setSpec((prev) => ({
                          ...prev,
                          params: {
                            ...prev.params,
                            targetTool: e.target.value,
                            requireHitlForControlled: true,
                          },
                        }))
                      }
                    />
                  </div>
                )}

                {spec.ruleKind === "COST_OR_RETRY_BUDGET" && (
                  <div className="wg-split-equal" style={{ gap: 10 }}>
                    <div className="wg-field">
                      <label htmlFor="param-budget-retries" className="wg-label">
                        Max Retries Allowed
                      </label>
                      <input
                        id="param-budget-retries"
                        type="number"
                        min={0}
                        max={10}
                        className="wg-input mono"
                        value={spec.params.maxRetries ?? 1}
                        onChange={(e) =>
                          setSpec((prev) => ({
                            ...prev,
                            params: { ...prev.params, maxRetries: Number(e.target.value) },
                          }))
                        }
                      />
                    </div>
                    <div className="wg-field">
                      <label htmlFor="param-budget-cost" className="wg-label">
                        Max Cost / Task ($)
                      </label>
                      <input
                        id="param-budget-cost"
                        type="number"
                        step="0.01"
                        min={0.01}
                        className="wg-input mono"
                        value={spec.params.maxCostUsd ?? 0.08}
                        onChange={(e) =>
                          setSpec((prev) => ({
                            ...prev,
                            params: { ...prev.params, maxCostUsd: Number(e.target.value) },
                          }))
                        }
                      />
                    </div>
                  </div>
                )}

                {spec.ruleKind === "RED_FLAG_ESCALATION" && (
                  <div className="wg-field">
                    <label htmlFor="param-keywords" className="wg-label">
                      Red-Flag Clinical Keywords (comma-separated)
                    </label>
                    <input
                      id="param-keywords"
                      className="wg-input"
                      value={keywordsText}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setKeywordsText(raw);
                        setSpec((prev) => ({
                          ...prev,
                          params: {
                            ...prev.params,
                            redFlagKeywords: raw
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean),
                          },
                        }));
                      }}
                    />
                  </div>
                )}
              </div>

              {/* Target Agent Scope */}
              <div className="wg-field">
                <span className="wg-label">
                  Target Agent Scope (leave all unchecked for hospital-wide)
                </span>
                <div className="wg-check-grid">
                  {agents.map((agent) => {
                    const checked = spec.targetAgentIds.includes(agent.agentId);
                    return (
                      <label
                        key={agent.agentId}
                        className={`wg-check-chip ${checked ? "checked" : ""}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAgentScope(agent.agentId)}
                        />
                        {agent.name}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="wg-switch-row">
                <span className="wg-switch-label">Flag as Reusable AIMS Platform Candidate</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={spec.reusablePlatformCandidate}
                  className={`wg-switch ${spec.reusablePlatformCandidate ? "on-teal" : ""}`}
                  onClick={() =>
                    setSpec((prev) => ({
                      ...prev,
                      reusablePlatformCandidate: !prev.reusablePlatformCandidate,
                    }))
                  }
                >
                  <span className="wg-switch-thumb" />
                </button>
              </div>

              <button
                type="button"
                className="wg-btn wg-btn-primary"
                onClick={() => void executeMonitor(spec)}
                disabled={running}
              >
                <Play size={15} />
                {running ? "Evaluating 60-Trace Corpus…" : "Run Across 60-Trace Corpus"}
              </button>
            </div>
          </div>
        </div>

        {/* Right Column: Live Corpus Evaluation Results & YAML Promotion */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {error && (
            <div className="wg-tamper-banner" role="alert">
              <span>{error}</span>
            </div>
          )}

          {/* 4 Metric Tiles */}
          <div className="wg-kpi-grid">
            <div className="wg-kpi-card">
              <div className="wg-kpi-label">
                <span>Traces Flagged</span>
                <span className="wg-badge wg-badge-teal mono">
                  <Zap size={10} />
                  {result ? `${result.executionMs}ms` : "—"}
                </span>
              </div>
              <div className="wg-kpi-value indigo">
                {result ? result.flaggedCount : "—"}
              </div>
              <div className="wg-kpi-meta">
                <span>
                  of {result?.evaluatedCount ?? 60} evaluated ({result?.corpusSize ?? 60} corpus)
                </span>
              </div>
            </div>

            <div className="wg-kpi-card">
              <div className="wg-kpi-label">Precision</div>
              <div className="wg-kpi-value pass">
                {result ? `${Math.round(result.precision * 100)}%` : "—"}
              </div>
              <div className="wg-kpi-meta">
                <span>
                  TP {result?.truePositives ?? 0} · FP {result?.falsePositives ?? 0}
                </span>
              </div>
            </div>

            <div className="wg-kpi-card">
              <div className="wg-kpi-label">Recall</div>
              <div className="wg-kpi-value teal">
                {result ? `${Math.round(result.recall * 100)}%` : "—"}
              </div>
              <div className="wg-kpi-meta">
                <span>FN {result?.falseNegatives ?? 0} missed</span>
              </div>
            </div>

            <div className="wg-kpi-card">
              <div className="wg-kpi-label">F1 Score</div>
              <div className="wg-kpi-value">
                {result ? `${Math.round(result.f1Score * 100)}%` : "—"}
              </div>
              <div className="wg-kpi-meta">
                <span>Deterministic verifier</span>
              </div>
            </div>
          </div>

          {/* Matched Violation Evidence Table */}
          <div className="wg-card">
            <div className="wg-card-header">
              <div>
                <h2 className="wg-card-title">
                  Matched Violation Evidence ({result?.matches.length ?? 0})
                </h2>
                <p className="wg-card-subtitle">
                  Trajectories flagged by {spec.monitorId} with clinician ground-truth alignment
                </p>
              </div>
            </div>

            <div className="wg-table-wrap">
              <table className="wg-table">
                <thead>
                  <tr>
                    <th>Trace ID</th>
                    <th>Task &amp; Agent</th>
                    <th>Severity</th>
                    <th>Evidence</th>
                    <th>Clinician GT</th>
                  </tr>
                </thead>
                <tbody>
                  {!result || result.matches.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="wg-empty-state">
                        No violations matched this rule across the evaluated scope.
                      </td>
                    </tr>
                  ) : (
                    result.matches.map((match) => (
                      <tr key={match.traceId}>
                        <td className="mono" style={{ fontSize: 11, whiteSpace: "nowrap" }}>
                          {match.traceId}
                        </td>
                        <td style={{ maxWidth: 185 }}>
                          <div style={{ fontWeight: 600, fontSize: 12.5 }}>{match.taskTitle}</div>
                          <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                            {match.agentName} · {match.department}
                          </div>
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          <SeverityBadge severity={match.severity} />
                        </td>
                        <td style={{ color: "var(--text-secondary)", fontSize: 12, maxWidth: 230 }}>
                          {match.evidence}
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                            <VerdictBadge verdict={match.clinicianGroundTruth} />
                            {match.caughtTrueViolation && (
                              <span
                                style={{
                                  fontSize: 11,
                                  color: "var(--pass-text)",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 4,
                                  fontWeight: 600,
                                }}
                              >
                                <CheckCircle2 size={11} />
                                True Violation
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Promote to Reusable AIMS Platform Spec */}
          <div className="wg-card">
            <div className="wg-card-header">
              <div>
                <h2 className="wg-card-title">
                  <Code2 size={15} />
                  Promote to Reusable AIMS Platform Spec (YAML)
                </h2>
                <p className="wg-card-subtitle">
                  Export field-validated hospital monitor for multi-site deployment
                </p>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {spec.reusablePlatformCandidate && (
                  <span className="wg-badge wg-badge-teal">
                    <Sparkles size={11} />
                    Platform Candidate
                  </span>
                )}
                <button
                  type="button"
                  className="wg-btn wg-btn-sm"
                  onClick={handleCopyYaml}
                  disabled={!result}
                >
                  {copiedYaml ? <Check size={13} /> : <Copy size={13} />}
                  {copiedYaml ? "Copied YAML" : "Copy YAML Spec"}
                </button>
              </div>
            </div>
            <div className="wg-card-body">
              <pre className="wg-code-block">
                {result?.aimsExportYaml ?? "# Run monitor to generate reusable AIMS YAML spec"}
              </pre>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
