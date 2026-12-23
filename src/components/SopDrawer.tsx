import { useEffect } from "react";
import { CheckCircle2, FileText, X } from "lucide-react";
import type { SopDocument } from "../engine/types";
import { SeverityBadge } from "./StatusBadge";

interface SopDrawerProps {
  sop: SopDocument | null;
  highlightQuote?: string;
  citedClauseId?: string;
  onClose: () => void;
}

function renderHighlightedFullText(fullText: string, quote?: string) {
  if (!quote) return fullText;
  const idx = fullText.indexOf(quote);
  if (idx === -1) return fullText;

  const before = fullText.slice(0, idx);
  const match = fullText.slice(idx, idx + quote.length);
  const after = fullText.slice(idx + quote.length);

  return (
    <>
      {before}
      <mark className="wg-sop-highlight">{match}</mark>
      {after}
    </>
  );
}

export function SopDrawer({ sop, highlightQuote, citedClauseId, onClose }: SopDrawerProps) {
  useEffect(() => {
    if (!sop) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sop, onClose]);

  if (!sop) return null;

  const quoteIdx = highlightQuote ? sop.fullText.indexOf(highlightQuote) : -1;

  return (
    <div
      className="wg-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Versioned SOP ${sop.sopId} ${sop.version}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="wg-drawer">
        <div className="wg-drawer-header">
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span className="wg-badge wg-badge-info mono">
                <FileText size={11} />
                {sop.sopId} · {sop.version}
              </span>
              <span className="wg-badge wg-badge-neutral">{sop.department}</span>
            </div>
            <h3 style={{ margin: "8px 0 3px", fontSize: 17, fontWeight: 700, lineHeight: 1.3 }}>
              {sop.title}
            </h3>
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
              Owner: {sop.owner} · Effective {sop.effectiveDate}
            </div>
          </div>

          <button
            type="button"
            className="wg-btn wg-btn-sm"
            onClick={onClose}
            aria-label="Close SOP drawer"
          >
            <X size={15} />
            Close
          </button>
        </div>

        <div className="wg-drawer-body">
          <div
            style={{
              padding: "11px 13px",
              borderRadius: 9,
              background: "var(--bg-canvas)",
              border: "1px solid var(--border-hairline)",
              fontSize: 13,
              color: "var(--text-secondary)",
            }}
          >
            {sop.summary}
          </div>

          {highlightQuote && quoteIdx !== -1 && (
            <div
              style={{
                padding: "10px 13px",
                borderRadius: 9,
                background: "#f0fdf4",
                border: "1px solid #bbf7d0",
                color: "#166534",
                fontSize: 12.5,
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <CheckCircle2 size={15} style={{ flexShrink: 0 }} />
              <span>
                Verbatim citation located at exact byte/character offset{" "}
                <strong className="mono">
                  [{quoteIdx}..{quoteIdx + highlightQuote.length}]
                </strong>{" "}
                in {sop.sopId} {sop.version}.
              </span>
            </div>
          )}

          <div>
            <div className="wg-label" style={{ marginBottom: 8 }}>
              Structured Policy Clauses ({sop.clauses.length})
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {sop.clauses.map((clause) => {
                const isCited = citedClauseId === clause.clauseId;
                return (
                  <div
                    key={clause.clauseId}
                    style={{
                      padding: "11px 13px",
                      borderRadius: 9,
                      border: isCited
                        ? "1.5px solid var(--accent-indigo)"
                        : "1px solid var(--border-hairline)",
                      background: isCited ? "#f5f7ff" : "var(--bg-surface)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        marginBottom: 5,
                        flexWrap: "wrap",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                        <span className="mono" style={{ fontWeight: 700, fontSize: 12 }}>
                          {clause.clauseId}
                        </span>
                        <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                          {clause.sectionTitle}
                        </span>
                      </div>
                      <SeverityBadge severity={clause.severity} />
                    </div>
                    <div style={{ fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.55 }}>
                      {clause.text}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <div className="wg-label" style={{ marginBottom: 8 }}>
              Canonical Versioned SOP Document (Verbatim Offset Source)
            </div>
            <pre
              className="wg-code-light"
              style={{
                whiteSpace: "pre-wrap",
                lineHeight: 1.65,
                fontSize: 12,
                maxHeight: 340,
                overflowY: "auto",
              }}
            >
              {renderHighlightedFullText(sop.fullText, highlightQuote)}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
