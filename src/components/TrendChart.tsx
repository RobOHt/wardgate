import { useState } from "react";
import type { TrendPoint } from "../engine/types";

interface TrendChartProps {
  points: TrendPoint[];
  thresholdPct: number;
}

export function TrendChart({ points, thresholdPct }: TrendChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return <div className="wg-empty-state">No compliance trend points available.</div>;
  }

  const width = 820;
  const height = 205;
  const padLeft = 42;
  const padRight = 22;
  const padTop = 18;
  const padBottom = 34;

  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const minY = 30;
  const maxY = 100;

  const xForIndex = (idx: number): number => {
    if (points.length === 1) return padLeft + plotW / 2;
    return padLeft + (idx / (points.length - 1)) * plotW;
  };

  const yForValue = (val: number): number => {
    const clamped = Math.max(minY, Math.min(maxY, val));
    return padTop + ((maxY - clamped) / (maxY - minY)) * plotH;
  };

  const coords = points.map((pt, i) => ({
    x: xForIndex(i),
    y: yForValue(pt.passRate),
    pt,
  }));

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(" ");

  const baselineY = padTop + plotH;
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${baselineY.toFixed(
    1
  )} L ${coords[0].x.toFixed(1)} ${baselineY.toFixed(1)} Z`;

  const thresholdY = yForValue(thresholdPct);
  const yTicks = [40, 60, 80, 100];
  const activePoint = hoveredIdx !== null ? coords[hoveredIdx] : coords[coords.length - 1];

  return (
    <div className="wg-chart-wrap">
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          marginBottom: 8,
          fontSize: 12,
          color: "var(--text-secondary)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span
              style={{
                width: 12,
                height: 3,
                borderRadius: 2,
                background: "var(--accent-indigo)",
                display: "inline-block",
              }}
            />
            Weekly SOP Pass Rate
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span
              style={{
                width: 14,
                borderTop: "2px dashed #0d9488",
                display: "inline-block",
              }}
            />
            Hospital Target ({thresholdPct}%)
          </span>
        </div>

        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 12,
            padding: "4px 10px",
            borderRadius: 7,
            background: "var(--bg-canvas)",
            border: "1px solid var(--border-hairline)",
            fontSize: 12,
          }}
        >
          <strong style={{ color: "var(--text-primary)" }}>{activePoint.pt.dateLabel}</strong>
          <span>
            Pass rate:{" "}
            <strong
              style={{
                color:
                  activePoint.pt.passRate >= thresholdPct
                    ? "var(--pass-text)"
                    : "var(--fail-text)",
              }}
            >
              {activePoint.pt.passRate}%
            </strong>
          </span>
          <span>
            Judged: <strong className="mono">{activePoint.pt.judgedCount}</strong>
          </span>
          <span className="wg-topbar-hide-sm">
            Actions: <strong className="mono">{activePoint.pt.actionVolume}</strong>
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: "100%", height: "auto", display: "block" }}
        role="img"
        aria-label="Weekly SOP compliance pass rate trend chart"
      >
        <defs>
          <linearGradient id="wgTrendFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#4F46E5" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#4F46E5" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {yTicks.map((tick) => {
          const y = yForValue(tick);
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="#E5E7EB"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                fontSize="11"
                fill="#64748B"
                fontFamily="JetBrains Mono, monospace"
              >
                {tick}%
              </text>
            </g>
          );
        })}

        {/* Threshold dashed line */}
        <line
          x1={padLeft}
          y1={thresholdY}
          x2={width - padRight}
          y2={thresholdY}
          stroke="#0D9488"
          strokeWidth="1.5"
          strokeDasharray="5 4"
        />
        <text
          x={width - padRight - 4}
          y={thresholdY - 6}
          textAnchor="end"
          fontSize="10.5"
          fontWeight="600"
          fill="#0D9488"
        >
          {thresholdPct}% threshold
        </text>

        {/* Area & Line */}
        <path d={areaPath} fill="url(#wgTrendFill)" />
        <path
          d={linePath}
          fill="none"
          stroke="#4F46E5"
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* Data points & interactive hover columns */}
        {coords.map((c, idx) => {
          const isHovered = hoveredIdx === idx;
          const belowTarget = c.pt.passRate < thresholdPct;
          return (
            <g key={c.pt.dateLabel}>
              {isHovered && (
                <line
                  x1={c.x}
                  y1={padTop}
                  x2={c.x}
                  y2={baselineY}
                  stroke="#94A3B8"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
              )}

              <circle
                cx={c.x}
                cy={c.y}
                r={isHovered ? 6 : 4}
                fill={belowTarget ? "#DC2626" : "#4F46E5"}
                stroke="#FFFFFF"
                strokeWidth="2"
              />

              <text
                x={c.x}
                y={height - 10}
                textAnchor="middle"
                fontSize="11"
                fill={isHovered ? "#0F172A" : "#64748B"}
                fontWeight={isHovered ? "600" : "400"}
              >
                {c.pt.dateLabel}
              </text>

              {/* Generous transparent hit target */}
              <rect
                x={c.x - 28}
                y={padTop}
                width="56"
                height={plotH + 22}
                fill="transparent"
                style={{ cursor: "pointer" }}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onFocus={() => setHoveredIdx(idx)}
                onBlur={() => setHoveredIdx(null)}
                tabIndex={0}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
