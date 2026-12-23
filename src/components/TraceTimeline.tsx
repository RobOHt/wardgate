import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  DollarSign,
  Quote,
  User,
} from "lucide-react";
import type { TraceSpan } from "../engine/types";

interface TraceTimelineProps {
  spans: TraceSpan[];
  citedSpanId?: string;
}

function SpanStatusPill({ status }: { status: TraceSpan["status"] }) {
  if (status === "ok") {
    return <span className="wg-badge wg-badge-pass">OK</span>;
  }
  if (status === "rejected") {
    return <span className="wg-badge wg-badge-fail">REJECTED</span>;
  }
  if (status === "blocked") {
    return <span className="wg-badge wg-badge-fail">BLOCKED</span>;
  }
  return <span className="wg-badge wg-badge-warn">HITL PENDING</span>;
}

function SpanKindPill({ kind }: { kind: TraceSpan["kind"] }) {
  const labels: Record<TraceSpan["kind"], string> = {
    read: "READ",
    verify: "VERIFY",
    write: "WRITE",
    notify: "NOTIFY",
    llm_step: "LLM",
  };
  return (
    <span className="wg-badge wg-badge-neutral mono" style={{ fontSize: 10.5 }}>
      {labels[kind]}
    </span>
  );
}

export function TraceTimeline({ spans, citedSpanId }: TraceTimelineProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    if (citedSpanId) {
      initial[citedSpanId] = true;
    } else if (spans[0]) {
      initial[spans[0].spanId] = true;
    }
    return initial;
  });

  const toggle = (spanId: string) => {
    setExpandedIds((prev) => ({ ...prev, [spanId]: !prev[spanId] }));
  };

  return (
    <div className="wg-timeline">
      {spans.map((span) => {
        const isExpanded = Boolean(expandedIds[span.spanId]);
        const isCited = Boolean(citedSpanId && span.spanId === citedSpanId);
        const isError = span.status === "rejected" || span.status === "blocked";

        return (
          <div
            key={span.spanId}
            className={`wg-span-card ${isCited ? "cited" : ""} ${isError ? "rejected" : ""}`}
          >
            <button
              type="button"
              className="wg-span-header"
              onClick={() => toggle(span.spanId)}
              aria-expanded={isExpanded}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 9, flexWrap: "wrap" }}>
                <span className="wg-span-index">{span.stepIndex}</span>
                <span className="mono" style={{ fontWeight: 600, fontSize: 12.5 }}>
                  {span.toolName}
                </span>
                <SpanStatusPill status={span.status} />
                <SpanKindPill kind={span.kind} />
                {isCited && (
                  <span className="wg-badge wg-badge-info">
                    <Quote size={10} />
                    Cited Span
                  </span>
                )}
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  fontSize: 11.5,
                  color: "var(--text-muted)",
                  flexWrap: "wrap",
                }}
              >
                {span.oboClinician && (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <User size={12} />
                    {span.oboClinician}
                  </span>
                )}
                <span className="mono" style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                  <Clock size={11} />
                  {span.latencyMs}ms
                </span>
                <span className="mono" style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
                  <DollarSign size={11} />
                  {span.costUsd.toFixed(4)}
                </span>
                {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </div>
            </button>

            {isExpanded && (
              <div className="wg-span-body">
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 14,
                    flexWrap: "wrap",
                    paddingTop: 10,
                    fontSize: 11.5,
                    color: "var(--text-muted)",
                  }}
                >
                  <span className="mono">span_id: {span.spanId}</span>
                  <span className="mono">ts: {span.timestamp}</span>
                  <span className="mono" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <Cpu size={11} />
                    in {span.tokensIn} / out {span.tokensOut} tok
                  </span>
                </div>

                <div>
                  <div className="wg-label" style={{ marginBottom: 4 }}>
                    Raw Transcript Excerpt
                  </div>
                  <pre className="wg-code-light">{span.rawTranscriptExcerpt}</pre>
                </div>

                <div className="wg-split-equal" style={{ gap: 10 }}>
                  <div>
                    <div className="wg-label" style={{ marginBottom: 4 }}>
                      Tool Input (JSON)
                    </div>
                    <pre className="wg-code-block">{JSON.stringify(span.input, null, 2)}</pre>
                  </div>
                  <div>
                    <div className="wg-label" style={{ marginBottom: 4 }}>
                      Tool Output (JSON)
                    </div>
                    <pre className="wg-code-block">{JSON.stringify(span.output, null, 2)}</pre>
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
