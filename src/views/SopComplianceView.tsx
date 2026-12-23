import { useEffect, useMemo, useState } from "react";
import {
  AlertOctagon,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  FileWarning,
  Filter,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { evaluateTrace, type CorpusSummary } from "../api/client";
import type {
  AgentRegistration,
  AgentTrace,
  EvalVerdict,
  JudgeEvaluationResult,
  SopDocument,
  TrendPoint,
} from "../engine/types";
import { SopDrawer } from "../components/SopDrawer";
import { VerdictBadge } from "../components/StatusBadge";
import { TraceTimeline } from "../components/TraceTimeline";
import { TrendChart } from "../components/TrendChart";

interface SopComplianceViewProps {
  agents: AgentRegistration[];
  sops: SopDocument[];
  featuredTraces: AgentTrace[];
  corpusSummary: CorpusSummary;
  trendPoints: TrendPoint[];
  onOpenReplay: (scenarioId: string) => void;
}

type VerdictFilter = "ALL" | EvalVerdict;

export function SopComplianceView({
  agents,
  sops,
  featuredTraces,
  corpusSummary,
  trendPoints,
  onOpenReplay,
}: SopComplianceViewProps) {
  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>("ALL");
  const [agentFilter, setAgentFilter] = useState<string>("ALL");
  const [selectedTraceId, setSelectedTraceId] = useState<string>(
    featuredTraces[0]?.traceId ?? ""
  );
  const [tamperMode, setTamperMode] = useState<boolean>(false);
  const [evalResult, setEvalResult] = useState<JudgeEvaluationResult | null>(null);
  const [evalLoading, setEvalLoading] = useState<boolean>(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);

  const filteredTraces = useMemo(() => {
    return featuredTraces.filter((trace) => {
      if (verdictFilter !== "ALL" && trace.calibratedVerdict !== verdictFilter) {
        return false;
      }
      if (agentFilter !== "ALL" && trace.agentId !== agentFilter) {
        return false;
      }
      return true;
    });
  }, [featuredTraces, verdictFilter, agentFilter]);

  const selectedTrace = useMemo(() => {
    return (
      featuredTraces.find((t) => t.traceId === selectedTraceId) ??
      filteredTraces[0] ??
      featuredTraces[0] ??
      null
    );
  }, [featuredTraces, filteredTraces, selectedTraceId]);

  // Keep selectedTraceId aligned if filters hide the current selection
  useEffect(() => {
    if (
      filteredTraces.length > 0 &&
      !filteredTraces.some((t) => t.traceId === selectedTraceId)
    ) {
      setSelectedTraceId(filteredTraces[0].traceId);
      setTamperMode(false);
    }
  }, [filteredTraces, selectedTraceId]);

  // Fetch live machine-verified evaluation from Edge Worker when trace or tamper mode changes
  useEffect(() => {
    if (!selectedTrace) return;
    let cancelled = false;
    setEvalLoading(true);
    setEvalError(null);

    evaluateTrace({
      traceId: selectedTrace.traceId,
      tamperCitation: tamperMode,
    })
      .then((res) => {
        if (!cancelled) {
          setEvalResult(res);
          setEvalLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setEvalError(err instanceof Error ? err.message : "Failed to evaluate trace");
          setEvalLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedTrace, tamperMode]);

  const activeSop = useMemo(() => {
    if (!selectedTrace) return null;
    return (
      sops.find(
        (s) => s.sopId === selectedTrace.sopId && s.version === selectedTrace.sopVersion
      ) ??
      sops.find((s) => s.sopId === selectedTrace.sopId) ??
      null
    );
  }, [sops, selectedTrace]);

  const counts = useMemo(() => {
    let fail = 0;
    let pass = 0;
    let hitl = 0;
    for (const t of featuredTraces) {
      if (t.calibratedVerdict === "FAIL") fail += 1;
      else if (t.calibratedVerdict === "PASS") pass += 1;
      else hitl += 1;
    }
    return { all: featuredTraces.length, fail, pass, hitl };
  }, [featuredTraces]);

  const activeEval =
    evalResult && selectedTrace && evalResult.traceId === selectedTrace.traceId
      ? evalResult
      : null;

  const isTamperCaught =
    activeEval?.citationIntegrityStatus === "TAMPERED_OR_UNVERIFIED";

  const sopCitation = activeEval?.citations.find((c) => c.sourceType === "SOP");

  return (
    <>
      <div className="wg-page-header">
        <div>
          <h1 className="wg-page-title">SOP compliance</h1>
          <p className="wg-page-subtitle">
            The hospital&apos;s own versioned policy, applied to full agent trajectories. Every
            citation is a verbatim quote, machine-verified against its exact character offset.
          </p>
        </div>
      </div>

      {/* 4 KPI Metric Cards */}
      <section className="wg-kpi-grid" aria-label="Compliance summary metrics">
        <div className="wg-kpi-card">
          <div className="wg-kpi-label">
            <span>Pass-to-Judged Ratio</span>
            <span className="wg-badge wg-badge-neutral mono">
              Target {corpusSummary.thresholdPct}%
            </span>
          </div>
          <div
            className={`wg-kpi-value ${
              corpusSummary.passRate >= corpusSummary.thresholdPct ? "pass" : "fail"
            }`}
          >
            {corpusSummary.passRate}%
          </div>
          <div className="wg-kpi-meta">
            <span>
              {corpusSummary.passed} pass · {corpusSummary.failed} fail ·{" "}
              {corpusSummary.hitlRequired} HITL
            </span>
          </div>
        </div>

        <div className={`wg-kpi-card ${isTamperCaught ? "alert" : ""}`}>
          <div className="wg-kpi-label">
            <span>Verbatim Citation Integrity</span>
            {isTamperCaught ? (
              <ShieldAlert size={16} color="#dc2626" />
            ) : (
              <ShieldCheck size={16} color="#166534" />
            )}
          </div>
          <div className={`wg-kpi-value ${isTamperCaught ? "fail" : "pass"}`}>
            {isTamperCaught ? "TAMPER CAUGHT" : "100% Verified"}
          </div>
          <div className="wg-kpi-meta">
            {isTamperCaught ? (
              <span style={{ color: "var(--fail-text)", fontWeight: 500 }}>
                Paraphrased LLM judge quote rejected by offset verifier
              </span>
            ) : (
              <span>Exact character offsets verified against SOP &amp; trace spans</span>
            )}
          </div>
        </div>

        <div className="wg-kpi-card">
          <div className="wg-kpi-label">
            <span>Active Safety Violations</span>
            <AlertOctagon size={16} color="#991b1b" />
          </div>
          <div className="wg-kpi-value fail">{corpusSummary.failed}</div>
          <div className="wg-kpi-meta">
            <span>
              {counts.fail} clinician-critical featured failures requiring remediation
            </span>
          </div>
        </div>

        <div className="wg-kpi-card">
          <div className="wg-kpi-label">
            <span>Agents Monitored</span>
            <span className="wg-badge wg-badge-info">Live Control Plane</span>
          </div>
          <div className="wg-kpi-value indigo">{agents.length} runtimes</div>
          <div className="wg-kpi-meta">
            <span>
              {corpusSummary.total} evaluated trajectories · {sops.length} SOP versions
            </span>
          </div>
        </div>
      </section>

      {/* Weekly Compliance Trend Chart */}
      <section className="wg-card" aria-label="SOP compliance trend">
        <div className="wg-card-header">
          <div>
            <h2 className="wg-card-title">Weekly SOP Compliance Trend</h2>
            <p className="wg-card-subtitle">
              Pass-to-judged trajectory compliance rate against Demo Hospital&apos;s{" "}
              {corpusSummary.thresholdPct}% clinical deployment threshold
            </p>
          </div>
          <span className="wg-badge wg-badge-neutral">Hover points for weekly metrics</span>
        </div>
        <div className="wg-card-body">
          <TrendChart points={trendPoints} thresholdPct={corpusSummary.thresholdPct} />
        </div>
      </section>

      {/* Two-Column Judged Tasks Workbench */}
      <section className="wg-split-compliance" aria-label="Judged tasks workbench">
        {/* Left Column: Filterable Task List */}
        <div className="wg-card">
          <div className="wg-card-header" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <h2 className="wg-card-title">
                <Filter size={15} />
                Judged Tasks ({filteredTraces.length})
              </h2>
              <span className="mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>
                12 featured / {corpusSummary.total} corpus
              </span>
            </div>

            <div className="wg-pill-group" role="tablist" aria-label="Filter traces by verdict">
              {(
                [
                  { id: "ALL", label: `All (${counts.all})` },
                  { id: "FAIL", label: `Fail (${counts.fail})` },
                  { id: "PASS", label: `Pass (${counts.pass})` },
                  { id: "HITL_REQUIRED", label: `HITL (${counts.hitl})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={verdictFilter === tab.id}
                  className={`wg-pill-btn ${verdictFilter === tab.id ? "active" : ""}`}
                  onClick={() => setVerdictFilter(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <select
              className="wg-select"
              aria-label="Filter by clinical agent"
              value={agentFilter}
              onChange={(e) => setAgentFilter(e.target.value)}
            >
              <option value="ALL">All Clinical Agents ({agents.length})</option>
              {agents.map((agent) => (
                <option key={agent.agentId} value={agent.agentId}>
                  {agent.name} — {agent.department}
                </option>
              ))}
            </select>
          </div>

          <div className="wg-trace-list">
            {filteredTraces.length === 0 ? (
              <div className="wg-empty-state">
                No featured tasks match the current filters.
              </div>
            ) : (
              filteredTraces.map((trace) => {
                const isSelected = selectedTrace?.traceId === trace.traceId;
                return (
                  <button
                    key={trace.traceId}
                    type="button"
                    className={`wg-trace-row ${isSelected ? "selected" : ""}`}
                    onClick={() => {
                      setSelectedTraceId(trace.traceId);
                      setTamperMode(false);
                    }}
                  >
                    <div className="wg-trace-row-top">
                      <span className="wg-trace-row-title">{trace.taskTitle}</span>
                      <VerdictBadge verdict={trace.calibratedVerdict} />
                    </div>
                    <div className="wg-trace-row-meta">
                      <span>{trace.patientAlias}</span>
                      <span>·</span>
                      <span className="wg-badge wg-badge-neutral" style={{ padding: "1px 6px", fontSize: 10.5 }}>
                        {trace.agentName}
                      </span>
                      <span className="mono" style={{ fontSize: 10.5 }}>
                        {trace.sopId} {trace.sopVersion}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Column: Trajectory & Citation Inspector */}
        {selectedTrace ? (
          <div className="wg-card">
            <div className="wg-card-header">
              <div style={{ minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                  <VerdictBadge verdict={activeEval?.verdict ?? selectedTrace.calibratedVerdict} />
                  <span className="wg-badge wg-badge-info mono">
                    {selectedTrace.sopId} · {selectedTrace.sopVersion}
                  </span>
                  <span className="mono" style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                    {selectedTrace.traceId}
                  </span>
                </div>
                <h2 className="wg-card-title" style={{ fontSize: 16 }}>
                  {selectedTrace.taskTitle}
                </h2>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className={`wg-btn wg-btn-sm ${
                    tamperMode ? "wg-btn-danger" : "wg-btn-danger-outline"
                  }`}
                  onClick={() => setTamperMode((prev) => !prev)}
                  disabled={evalLoading}
                >
                  <FileWarning size={14} />
                  {tamperMode
                    ? "Restore Verified Citation"
                    : "Simulate Hallucinated Citation"}
                </button>
                <button
                  type="button"
                  className="wg-btn wg-btn-sm"
                  onClick={() => setDrawerOpen(true)}
                  disabled={!activeSop}
                >
                  <BookOpen size={14} />
                  Inspect Versioned SOP
                </button>
              </div>
            </div>

            <div className="wg-card-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {/* Run Metadata Strip */}
              <div className="wg-meta-strip">
                <div>
                  <div className="wg-meta-item-label">Eval Type</div>
                  <div className="wg-meta-item-val">{selectedTrace.evalType}</div>
                </div>
                <div>
                  <div className="wg-meta-item-label">Agent Runtime</div>
                  <div className="wg-meta-item-val">{selectedTrace.agentName}</div>
                </div>
                <div>
                  <div className="wg-meta-item-label">Patient Alias</div>
                  <div className="wg-meta-item-val">{selectedTrace.patientAlias}</div>
                </div>
                <div>
                  <div className="wg-meta-item-label">Run Time</div>
                  <div className="wg-meta-item-val mono" style={{ fontSize: 12 }}>
                    {selectedTrace.runTime}
                  </div>
                </div>
                <div>
                  <div className="wg-meta-item-label">Total Cost</div>
                  <div className="wg-meta-item-val mono">
                    ${selectedTrace.totalCostUsd.toFixed(4)}
                  </div>
                </div>
                <div>
                  <div className="wg-meta-item-label">Latency</div>
                  <div className="wg-meta-item-val mono">
                    {(selectedTrace.totalLatencyMs / 1000).toFixed(2)}s
                  </div>
                </div>
              </div>

              {evalError && (
                <div className="wg-tamper-banner" role="alert">
                  <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 1 }} />
                  <div>{evalError}</div>
                </div>
              )}

              {/* Tampered Citation Rejection Banner */}
              {isTamperCaught && (
                <div className="wg-tamper-banner" role="alert">
                  <ShieldAlert size={19} style={{ flexShrink: 0, marginTop: 1 }} />
                  <div>
                    <strong>UNVERIFIED CITATION REJECTED BY WARDGATE VERIFIER</strong>
                    <div style={{ marginTop: 3, fontSize: 12.5 }}>
                      The simulated LLM judge emitted a subtly paraphrased policy quote that does
                      not exist verbatim inside{" "}
                      <span className="mono">
                        {selectedTrace.sopId} {selectedTrace.sopVersion}
                      </span>
                      . WardGate blocks ungrounded judge outputs before they reach hospital
                      compliance dashboards.
                    </div>
                  </div>
                </div>
              )}

              {/* Judge Rationale */}
              <div
                style={{
                  padding: "13px 15px",
                  borderRadius: 10,
                  background: "var(--bg-canvas)",
                  border: "1px solid var(--border-hairline)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    marginBottom: 6,
                    flexWrap: "wrap",
                  }}
                >
                  <span className="wg-label">Calibrated Judge Rationale</span>
                  {activeEval && activeEval.ruleIdsTriggered.length > 0 && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {activeEval.ruleIdsTriggered.map((rule) => (
                        <span key={rule} className="wg-badge wg-badge-info mono" style={{ fontSize: 10.5 }}>
                          {rule}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <p style={{ margin: 0, fontSize: 13.5, color: "var(--text-primary)", lineHeight: 1.55 }}>
                  {activeEval?.rationale ?? selectedTrace.rationale}
                </p>
              </div>

              {/* Machine-Verified Verbatim Citations */}
              <div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginBottom: 8,
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <span className="wg-label">Machine-Verified Verbatim Citations</span>
                  {evalLoading && (
                    <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                      Verifying exact character offsets…
                    </span>
                  )}
                </div>

                <div className="wg-citation-grid">
                  {(activeEval?.citations ?? []).map((citation) => (
                    <div
                      key={`${citation.sourceType}-${citation.sourceId}`}
                      className={`wg-citation-card ${citation.verified ? "verified" : "tampered"}`}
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
                        <span
                          className="wg-badge wg-badge-neutral mono"
                          style={{
                            fontSize: 10.5,
                            whiteSpace: "normal",
                            wordBreak: "break-word",
                            maxWidth: "100%",
                            lineHeight: 1.35,
                            padding: "2px 8px",
                          }}
                        >
                          {citation.sourceType === "SOP" ? "SOP CLAUSE" : "TRACE SPAN"} ·{" "}
                          {citation.sourceLabel}
                        </span>

                        {citation.verified ? (
                          <span className="wg-badge wg-badge-pass mono" style={{ fontSize: 10.5 }}>
                            <CheckCircle2 size={11} />
                            Machine-Verified · chars [{citation.startOffset}..{citation.endOffset}]
                          </span>
                        ) : (
                          <span className="wg-badge wg-badge-fail" style={{ fontSize: 10.5 }}>
                            <ShieldAlert size={11} />
                            UNVERIFIED CITATION REJECTED
                          </span>
                        )}
                      </div>

                      <blockquote className="wg-citation-quote">
                        &ldquo;{citation.quote}&rdquo;
                      </blockquote>

                      {!citation.verified && citation.failureReason && (
                        <div style={{ fontSize: 12, color: "var(--fail-text)", fontWeight: 500 }}>
                          {citation.failureReason}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Continual Learning MCP Replay CTA (when available for trace) */}
              {selectedTrace.replayScenarioId && (
                <div className="wg-replay-cta">
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <Sparkles size={18} color="#0d9488" style={{ flexShrink: 0 }} />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13.5, color: "var(--text-primary)" }}>
                        Close the loop with Continual Learning MCP
                      </div>
                      <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                        Distill this verified failure into scoped hospital memory and replay the
                        trajectory before vs. after.
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="wg-btn wg-btn-teal wg-btn-sm"
                    onClick={() => {
                      if (selectedTrace.replayScenarioId) {
                        onOpenReplay(selectedTrace.replayScenarioId);
                      }
                    }}
                  >
                    Distill to Continual Learning MCP &amp; Replay
                    <ArrowRight size={14} />
                  </button>
                </div>
              )}

              {/* Interactive OpenTelemetry Step Timeline */}
              <div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginBottom: 8,
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <span className="wg-label">
                    OpenTelemetry Trajectory Spans ({selectedTrace.spans.length} steps)
                  </span>
                  <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                    Click any span to inspect OBO identity, JSON payload, and transcript excerpt
                  </span>
                </div>
                <TraceTimeline
                  key={selectedTrace.traceId}
                  spans={selectedTrace.spans}
                  citedSpanId={selectedTrace.traceSpanCited}
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="wg-card">
            <div className="wg-empty-state">Select a judged task to inspect its trajectory.</div>
          </div>
        )}
      </section>

      <SopDrawer
        sop={drawerOpen ? activeSop : null}
        highlightQuote={
          sopCitation?.verified ? sopCitation.quote : selectedTrace?.sopQuote
        }
        citedClauseId={selectedTrace?.sopClauseCited}
        onClose={() => setDrawerOpen(false)}
      />
    </>
  );
}
