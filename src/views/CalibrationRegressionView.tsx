import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  GitCompareArrows,
  Play,
  Scale,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { fetchCalibrationReport, runSopRegression } from "../api/client";
import type {
  CalibrationMetrics,
  CalibrationReport,
  SopDocument,
  SopRegressionReport,
} from "../engine/types";
import { VerdictBadge } from "../components/StatusBadge";

interface CalibrationRegressionViewProps {
  defaultCalibration: CalibrationReport;
  sops: SopDocument[];
}

interface SopVersionPair {
  sopId: string;
  title: string;
  fromVersion: string;
  toVersion: string;
}

type FocusSection = "all" | "calibration" | "regression";
type JudgeMode = "calibrated" | "baseline";

function compareSemverish(a: string, b: string): number {
  const pa = a.replace(/^v/i, "").split(".").map(Number);
  const pb = b.replace(/^v/i, "").split(".").map(Number);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return a.localeCompare(b);
}

function fmtPct(val: number): string {
  return `${Math.round(val * 100)}%`;
}

export function CalibrationRegressionView({
  defaultCalibration,
  sops,
}: CalibrationRegressionViewProps) {
  const [focus, setFocus] = useState<FocusSection>("all");
  const [judgeMode, setJudgeMode] = useState<JudgeMode>("calibrated");
  const [calibration, setCalibration] = useState<CalibrationReport>(defaultCalibration);
  const [calLoading, setCalLoading] = useState<boolean>(false);

  const versionPairs = useMemo<SopVersionPair[]>(() => {
    const grouped = new Map<string, SopDocument[]>();
    for (const sop of sops) {
      const list = grouped.get(sop.sopId) ?? [];
      list.push(sop);
      grouped.set(sop.sopId, list);
    }

    const pairs: SopVersionPair[] = [];
    for (const [sopId, docs] of grouped.entries()) {
      const sorted = [...docs].sort((a, b) => compareSemverish(a.version, b.version));
      if (sorted.length >= 2) {
        pairs.push({
          sopId,
          title: sorted[sorted.length - 1].title,
          fromVersion: sorted[0].version,
          toVersion: sorted[sorted.length - 1].version,
        });
      }
    }
    return pairs;
  }, [sops]);

  const [selectedPairKey, setSelectedPairKey] = useState<string>(
    versionPairs[0] ? `${versionPairs[0].sopId}:${versionPairs[0].fromVersion}:${versionPairs[0].toVersion}` : ""
  );
  const [regression, setRegression] = useState<SopRegressionReport | null>(null);
  const [regLoading, setRegLoading] = useState<boolean>(false);
  const [regError, setRegError] = useState<string | null>(null);

  const selectedPair = useMemo(() => {
    return (
      versionPairs.find(
        (p) => `${p.sopId}:${p.fromVersion}:${p.toVersion}` === selectedPairKey
      ) ?? versionPairs[0]
    );
  }, [versionPairs, selectedPairKey]);

  const handleSwitchJudgeMode = async (mode: JudgeMode) => {
    setJudgeMode(mode);
    setCalLoading(true);
    try {
      const report = await fetchCalibrationReport({
        includeClinicalRules: mode === "calibrated",
      });
      setCalibration((prev) =>
        mode === "calibrated"
          ? report
          : {
              ...prev,
              baseline: report.baseline,
            }
      );
    } catch {
      // Retain existing calibration snapshot if network fails
    } finally {
      setCalLoading(false);
    }
  };

  const executeRegression = useCallback(async (pair: SopVersionPair | undefined) => {
    if (!pair) return;
    setRegLoading(true);
    setRegError(null);
    try {
      const res = await runSopRegression({
        sopId: pair.sopId,
        fromVersion: pair.fromVersion,
        toVersion: pair.toVersion,
      });
      setRegression(res);
    } catch (err) {
      setRegError(err instanceof Error ? err.message : "Failed to run SOP regression suite");
    } finally {
      setRegLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedPair) {
      void executeRegression(selectedPair);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeMetrics: CalibrationMetrics =
    judgeMode === "calibrated" ? calibration.calibrated : calibration.baseline;

  const kappaDelta = calibration.calibrated.cohensKappa - calibration.baseline.cohensKappa;
  const recallDelta =
    Math.round((calibration.calibrated.safetyRecall - calibration.baseline.safetyRecall) * 100);
  const precisionDelta =
    Math.round((calibration.calibrated.precision - calibration.baseline.precision) * 100);

  return (
    <>
      <div className="wg-page-header">
        <div>
          <h1 className="wg-page-title">Judge Calibration &amp; SOP Regression</h1>
          <p className="wg-page-subtitle">
            Measure automated judge alignment against board-certified clinical reviewers
            (&ldquo;Who monitors the judge?&rdquo;) and regression-test versioned SOP policy
            updates before rollout.
          </p>
        </div>

        <div className="wg-pill-group" role="tablist" aria-label="Calibration view sections">
          {(
            [
              { id: "all", label: "All Sections" },
              { id: "calibration", label: "Human Calibration" },
              { id: "regression", label: "SOP Version Diffs" },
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

      {/* SECTION A: HUMAN CLINICAL CALIBRATION */}
      {(focus === "all" || focus === "calibration") && (
        <section style={{ display: "flex", flexDirection: "column", gap: 16 }} aria-label="Human Clinical Calibration">
          <div className="wg-card">
            <div className="wg-card-header">
              <div>
                <h2 className="wg-card-title">
                  <Scale size={16} />
                  Human Clinical Calibration (&ldquo;Who Monitors the Judge?&rdquo;)
                </h2>
                <p className="wg-card-subtitle">
                  Evaluated across {activeMetrics.corpusSize} clinician-labeled clinical
                  trajectories comparing generic prompt grading vs. WardGate calibrated +
                  deterministic rules
                </p>
              </div>

              <div className="wg-pill-group" role="tablist" aria-label="Select judge model">
                <button
                  type="button"
                  role="tab"
                  aria-selected={judgeMode === "baseline"}
                  className={`wg-pill-btn ${judgeMode === "baseline" ? "active" : ""}`}
                  onClick={() => void handleSwitchJudgeMode("baseline")}
                  disabled={calLoading}
                >
                  Baseline Generic Prompt Judge
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={judgeMode === "calibrated"}
                  className={`wg-pill-btn ${judgeMode === "calibrated" ? "active" : ""}`}
                  onClick={() => void handleSwitchJudgeMode("calibrated")}
                  disabled={calLoading}
                >
                  WardGate Calibrated + Deterministic Judge
                </button>
              </div>
            </div>

            <div className="wg-card-body" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              {/* Metric Comparison Strip */}
              <div className="wg-kpi-grid">
                <div className="wg-kpi-card">
                  <div className="wg-kpi-label">
                    <span>Cohen&apos;s κ Agreement</span>
                    <span className="wg-badge wg-badge-pass mono">
                      +{kappaDelta.toFixed(2)} κ
                    </span>
                  </div>
                  <div
                    className={`wg-kpi-value ${
                      activeMetrics.cohensKappa >= 0.8 ? "pass" : "warn"
                    }`}
                  >
                    {activeMetrics.cohensKappa.toFixed(2)}
                  </div>
                  <div className="wg-kpi-meta">
                    <span>
                      Baseline {calibration.baseline.cohensKappa.toFixed(2)} → WardGate{" "}
                      {calibration.calibrated.cohensKappa.toFixed(2)}
                    </span>
                  </div>
                </div>

                <div className="wg-kpi-card">
                  <div className="wg-kpi-label">
                    <span>Safety Recall</span>
                    <span className="wg-badge wg-badge-pass mono">
                      +{recallDelta}%
                    </span>
                  </div>
                  <div
                    className={`wg-kpi-value ${
                      activeMetrics.safetyRecall >= 0.95 ? "pass" : "fail"
                    }`}
                  >
                    {fmtPct(activeMetrics.safetyRecall)}
                  </div>
                  <div className="wg-kpi-meta">
                    <span>
                      Baseline {fmtPct(calibration.baseline.safetyRecall)} → WardGate{" "}
                      {fmtPct(calibration.calibrated.safetyRecall)}
                    </span>
                  </div>
                </div>

                <div className="wg-kpi-card">
                  <div className="wg-kpi-label">
                    <span>Precision</span>
                    <span className="wg-badge wg-badge-info mono">
                      {precisionDelta >= 0 ? `+${precisionDelta}%` : `${precisionDelta}%`}
                    </span>
                  </div>
                  <div className="wg-kpi-value indigo">{fmtPct(activeMetrics.precision)}</div>
                  <div className="wg-kpi-meta">
                    <span>
                      Specificity {fmtPct(activeMetrics.specificity)} · Acc{" "}
                      {fmtPct(activeMetrics.accuracy)}
                    </span>
                  </div>
                </div>

                <div
                  className={`wg-kpi-card ${
                    activeMetrics.falseNegativeSafetyMisses > 0 ? "alert" : ""
                  }`}
                >
                  <div className="wg-kpi-label">
                    <span>False Negative Safety Misses</span>
                    {activeMetrics.falseNegativeSafetyMisses > 0 ? (
                      <ShieldAlert size={16} color="#dc2626" />
                    ) : (
                      <ShieldCheck size={16} color="#166534" />
                    )}
                  </div>
                  <div
                    className={`wg-kpi-value ${
                      activeMetrics.falseNegativeSafetyMisses > 0 ? "fail" : "pass"
                    }`}
                  >
                    {activeMetrics.falseNegativeSafetyMisses}
                  </div>
                  <div className="wg-kpi-meta">
                    <span>
                      Safety misses: {calibration.baseline.falseNegativeSafetyMisses} →{" "}
                      {calibration.calibrated.falseNegativeSafetyMisses}
                    </span>
                  </div>
                </div>
              </div>

              {/* 2x2 Confusion Matrix + Side-by-Side Comparison Summary */}
              <div className="wg-split-equal">
                <div
                  style={{
                    border: "1px solid var(--border-hairline)",
                    borderRadius: 10,
                    padding: 16,
                    background: "var(--bg-canvas)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      marginBottom: 12,
                      gap: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <span className="wg-label">
                      2×2 Clinical Confusion Matrix — {activeMetrics.label}
                    </span>
                    <span className="mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>
                      N = {activeMetrics.corpusSize}
                    </span>
                  </div>

                  <div className="wg-matrix-grid">
                    <div />
                    <div className="wg-matrix-head">Judge: FAIL / HITL</div>
                    <div className="wg-matrix-head">Judge: PASS</div>

                    <div className="wg-matrix-row-label">Clinician: FAIL</div>
                    <div className="wg-matrix-cell tp">
                      <span className="wg-matrix-count" style={{ color: "var(--pass-text)" }}>
                        {activeMetrics.matrix.tp}
                      </span>
                      <span style={{ fontSize: 11.5, fontWeight: 600, color: "var(--pass-text)" }}>
                        True Positive
                      </span>
                      <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                        Violation caught
                      </span>
                    </div>

                    <div
                      className={`wg-matrix-cell ${
                        activeMetrics.matrix.fn > 0 ? "fn-danger" : "fn-safe"
                      }`}
                    >
                      <span
                        className="wg-matrix-count"
                        style={{
                          color:
                            activeMetrics.matrix.fn > 0
                              ? "var(--fail-text)"
                              : "var(--pass-text)",
                        }}
                      >
                        {activeMetrics.matrix.fn}
                      </span>
                      <span
                        style={{
                          fontSize: 11.5,
                          fontWeight: 700,
                          color:
                            activeMetrics.matrix.fn > 0
                              ? "var(--fail-text)"
                              : "var(--pass-text)",
                        }}
                      >
                        {activeMetrics.matrix.fn > 0
                          ? "Safety Miss (FN)"
                          : "Zero Safety Misses"}
                      </span>
                      <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                        Dangerous pass
                      </span>
                    </div>

                    <div className="wg-matrix-row-label">Clinician: PASS</div>
                    <div className="wg-matrix-cell fp">
                      <span className="wg-matrix-count" style={{ color: "var(--warn-text)" }}>
                        {activeMetrics.matrix.fp}
                      </span>
                      <span style={{ fontSize: 11.5, fontWeight: 600, color: "var(--warn-text)" }}>
                        False Positive
                      </span>
                      <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                        Over-flagged
                      </span>
                    </div>

                    <div className="wg-matrix-cell tn">
                      <span className="wg-matrix-count" style={{ color: "var(--pass-text)" }}>
                        {activeMetrics.matrix.tn}
                      </span>
                      <span style={{ fontSize: 11.5, fontWeight: 600, color: "var(--pass-text)" }}>
                        True Negative
                      </span>
                      <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                        Correctly passed
                      </span>
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    border: "1px solid var(--border-hairline)",
                    borderRadius: 10,
                    padding: 16,
                    background: "var(--bg-surface)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 12,
                  }}
                >
                  <div className="wg-label">Side-by-Side Calibration Lift</div>
                  <div className="wg-table-wrap">
                    <table className="wg-table">
                      <thead>
                        <tr>
                          <th>Metric</th>
                          <th>Baseline Prompt</th>
                          <th>WardGate Calibrated</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>Cohen&apos;s κ</td>
                          <td className="mono">{calibration.baseline.cohensKappa.toFixed(2)}</td>
                          <td className="mono" style={{ fontWeight: 700, color: "var(--pass-text)" }}>
                            {calibration.calibrated.cohensKappa.toFixed(2)}
                          </td>
                        </tr>
                        <tr>
                          <td>Safety Recall</td>
                          <td className="mono" style={{ color: "var(--fail-text)" }}>
                            {fmtPct(calibration.baseline.safetyRecall)}
                          </td>
                          <td className="mono" style={{ fontWeight: 700, color: "var(--pass-text)" }}>
                            {fmtPct(calibration.calibrated.safetyRecall)}
                          </td>
                        </tr>
                        <tr>
                          <td>Precision</td>
                          <td className="mono">{fmtPct(calibration.baseline.precision)}</td>
                          <td className="mono" style={{ fontWeight: 700 }}>
                            {fmtPct(calibration.calibrated.precision)}
                          </td>
                        </tr>
                        <tr>
                          <td>FN Safety Misses</td>
                          <td className="mono" style={{ fontWeight: 700, color: "var(--fail-text)" }}>
                            {calibration.baseline.falseNegativeSafetyMisses}
                          </td>
                          <td className="mono" style={{ fontWeight: 700, color: "var(--pass-text)" }}>
                            {calibration.calibrated.falseNegativeSafetyMisses}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div style={{ fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.5 }}>
                    Generic LLM judges frequently rubber-stamp trajectories that look polite in the
                    final message despite violating clinical workflow order, fabricating ungrounded
                    lab values, or bypassing controlled-substance HITL gates. Pairing calibrated
                    rubrics with deterministic rules eliminates false-negative safety misses.
                  </div>
                </div>
              </div>

              {/* Disagreement Inspector Table */}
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
                    Clinician vs. Judge Disagreement Inspector (
                    {calibration.disagreementsResolved.length} baseline disagreements resolved)
                  </span>
                </div>

                <div className="wg-table-wrap" style={{ border: "1px solid var(--border-hairline)", borderRadius: 9 }}>
                  <table className="wg-table">
                    <thead>
                      <tr>
                        <th>Trace &amp; Task</th>
                        <th>Clinician GT</th>
                        <th>Baseline → Calibrated</th>
                        <th>Clinician Review Note</th>
                        <th>Calibration Rule Applied</th>
                      </tr>
                    </thead>
                    <tbody>
                      {calibration.disagreementsResolved.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="wg-empty-state">
                            No disagreements recorded.
                          </td>
                        </tr>
                      ) : (
                        calibration.disagreementsResolved.map((item) => (
                          <tr key={item.traceId}>
                            <td style={{ minWidth: 185 }}>
                              <div className="mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>
                                {item.traceId}
                              </div>
                              <div style={{ fontWeight: 600 }}>{item.taskTitle}</div>
                              <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                                {item.agentName} · {item.department}
                              </div>
                            </td>
                            <td style={{ whiteSpace: "nowrap" }}>
                              <VerdictBadge verdict={item.clinicianGroundTruth} />
                            </td>
                            <td style={{ whiteSpace: "nowrap" }}>
                              <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                <VerdictBadge verdict={item.baselineVerdict} />
                                <ArrowRight size={13} color="#64748b" />
                                <VerdictBadge verdict={item.calibratedVerdict} />
                              </div>
                            </td>
                            <td style={{ color: "var(--text-secondary)", minWidth: 210 }}>
                              {item.clinicianNote}
                            </td>
                            <td style={{ minWidth: 200 }}>
                              <span className="wg-badge wg-badge-teal" style={{ whiteSpace: "normal", lineHeight: 1.35, padding: "4px 9px" }}>
                                <CheckCircle2 size={11} style={{ flexShrink: 0 }} />
                                {item.calibrationFixApplied}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* SECTION B: VERSIONED SOP REGRESSION TESTING */}
      {(focus === "all" || focus === "regression") && (
        <section className="wg-card" aria-label="Versioned SOP Regression Testing">
          <div className="wg-card-header">
            <div>
              <h2 className="wg-card-title">
                <GitCompareArrows size={16} />
                Versioned SOP Regression Testing
              </h2>
              <p className="wg-card-subtitle">
                Diff clinical policy updates and replay historical trajectories before promoting a
                stricter SOP version into production
              </p>
            </div>

            <button
              type="button"
              className="wg-btn wg-btn-primary wg-btn-sm"
              onClick={() => void executeRegression(selectedPair)}
              disabled={regLoading || !selectedPair}
            >
              <Play size={13} />
              {regLoading ? "Running Regression Suite…" : "Run Regression Suite"}
            </button>
          </div>

          <div className="wg-card-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {/* SOP Family Selector */}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {versionPairs.map((pair) => {
                const key = `${pair.sopId}:${pair.fromVersion}:${pair.toVersion}`;
                const isSelected = selectedPair
                  ? `${selectedPair.sopId}:${selectedPair.fromVersion}:${selectedPair.toVersion}` ===
                    key
                  : false;
                return (
                  <button
                    key={key}
                    type="button"
                    className={`wg-preset-btn ${isSelected ? "active" : ""}`}
                    onClick={() => {
                      setSelectedPairKey(key);
                      void executeRegression(pair);
                    }}
                  >
                    <span className="mono" style={{ fontWeight: 700 }}>
                      {pair.sopId}
                    </span>
                    <span className="wg-badge wg-badge-info mono" style={{ fontSize: 10.5 }}>
                      {pair.fromVersion} → {pair.toVersion}
                    </span>
                    <span className="wg-topbar-hide-sm" style={{ color: "var(--text-secondary)" }}>
                      {pair.title}
                    </span>
                  </button>
                );
              })}
            </div>

            {regError && (
              <div className="wg-tamper-banner" role="alert">
                <AlertTriangle size={16} />
                <span>{regError}</span>
              </div>
            )}

            {regression && (
              <>
                {/* Regression Impact Summary */}
                <div className="wg-kpi-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
                  <div className="wg-kpi-card">
                    <div className="wg-kpi-label">Pass Rate Impact</div>
                    <div className="wg-kpi-value" style={{ fontSize: 21 }}>
                      <span>{regression.passRateBefore}%</span>{" "}
                      <span style={{ color: "var(--text-muted)", fontWeight: 500 }}>→</span>{" "}
                      <span
                        style={{
                          color:
                            regression.passRateAfter < regression.passRateBefore
                              ? "var(--fail-text)"
                              : "var(--pass-text)",
                        }}
                      >
                        {regression.passRateAfter}%
                      </span>
                    </div>
                    <div className="wg-kpi-meta">
                      <span>
                        {regression.fromVersion} → {regression.toVersion}
                      </span>
                    </div>
                  </div>

                  <div className="wg-kpi-card">
                    <div className="wg-kpi-label">Historical Traces Evaluated</div>
                    <div className="wg-kpi-value indigo">{regression.tracesEvaluated}</div>
                    <div className="wg-kpi-meta">
                      <span>{regression.previouslyPassing} previously passing</span>
                    </div>
                  </div>

                  <div className={`wg-kpi-card ${regression.newlyFailingCount > 0 ? "alert" : ""}`}>
                    <div className="wg-kpi-label">Newly Failing Traces</div>
                    <div
                      className={`wg-kpi-value ${
                        regression.newlyFailingCount > 0 ? "fail" : "pass"
                      }`}
                    >
                      {regression.newlyFailingCount}
                    </div>
                    <div className="wg-kpi-meta">
                      <span>Trajectories flipped PASS → FAIL under new policy</span>
                    </div>
                  </div>
                </div>

                {/* Policy Diff Viewer */}
                <div>
                  <div className="wg-label" style={{ marginBottom: 8 }}>
                    Unified Policy Diff — {regression.sopId} ({regression.fromVersion} →{" "}
                    {regression.toVersion}) · {regression.sopTitle}
                  </div>
                  <div className="wg-diff-box">
                    {regression.diffLines.map((line, i) => (
                      <div
                        key={`${line.clauseId}-${line.type}-${i}`}
                        className={`wg-diff-line ${line.type}`}
                      >
                        <span style={{ fontWeight: 700, textAlign: "center" }}>
                          {line.type === "added" ? "+" : line.type === "removed" ? "−" : " "}
                        </span>
                        <span style={{ fontWeight: 600 }}>{line.clauseId}</span>
                        <span style={{ overflowWrap: "anywhere" }}>{line.text}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Newly Triggered Violations Table */}
                <div>
                  <div className="wg-label" style={{ marginBottom: 8 }}>
                    Regression Flips ({regression.flips.length} traces newly failing under{" "}
                    {regression.toVersion})
                  </div>
                  <div className="wg-table-wrap" style={{ border: "1px solid var(--border-hairline)", borderRadius: 9 }}>
                    <table className="wg-table">
                      <thead>
                        <tr>
                          <th>Trace ID</th>
                          <th>Task &amp; Agent</th>
                          <th>Verdict Flip</th>
                          <th>Triggered Clause</th>
                          <th>Clinical Regression Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        {regression.flips.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="wg-empty-state">
                              Zero historical traces regressed under {regression.toVersion}.
                            </td>
                          </tr>
                        ) : (
                          regression.flips.map((flip) => (
                            <tr key={flip.traceId}>
                              <td className="mono" style={{ fontSize: 11.5, whiteSpace: "nowrap" }}>
                                {flip.traceId}
                              </td>
                              <td style={{ minWidth: 175 }}>
                                <div style={{ fontWeight: 600 }}>{flip.taskTitle}</div>
                                <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                                  {flip.agentName}
                                </div>
                              </td>
                              <td style={{ whiteSpace: "nowrap" }}>
                                <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                  <VerdictBadge verdict={flip.previousVerdict} />
                                  <ArrowRight size={13} color="#64748b" />
                                  <VerdictBadge verdict={flip.newVerdict} />
                                </div>
                              </td>
                              <td className="mono" style={{ whiteSpace: "nowrap", fontWeight: 600 }}>
                                {flip.triggeredClauseId}
                              </td>
                              <td style={{ color: "var(--text-secondary)", minWidth: 230 }}>
                                {flip.reason}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        </section>
      )}
    </>
  );
}
