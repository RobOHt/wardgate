import {
  Activity,
  BrainCircuit,
  FileCheck2,
  GitCompareArrows,
  Shield,
  SlidersHorizontal,
  X,
} from "lucide-react";

export type NavTabId =
  | "compliance"
  | "gateway"
  | "monitors"
  | "calibration"
  | "finops";

export interface NavItemDef {
  id: NavTabId;
  label: string;
  shortDesc: string;
}

export const NAV_ITEMS: NavItemDef[] = [
  { id: "compliance", label: "SOP Compliance", shortDesc: "Trajectory & Verbatim Citations" },
  { id: "gateway", label: "MCP Gateway", shortDesc: "Deterministic Guardrails" },
  { id: "monitors", label: "Bespoke Monitors", shortDesc: "FDE Field Studio" },
  { id: "calibration", label: "Calibration & Diffs", shortDesc: "Judge QA & SOP Regression" },
  { id: "finops", label: "Memory & FinOps", shortDesc: "Replay & Unit Economics" },
];

interface SidebarProps {
  activeTab: NavTabId;
  onSelectTab: (tab: NavTabId) => void;
  failingTraceCount: number;
  killSwitchActive: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

function NavIcon({ id }: { id: NavTabId }) {
  switch (id) {
    case "compliance":
      return <FileCheck2 size={17} />;
    case "gateway":
      return <Shield size={17} />;
    case "monitors":
      return <SlidersHorizontal size={17} />;
    case "calibration":
      return <GitCompareArrows size={17} />;
    case "finops":
      return <BrainCircuit size={17} />;
  }
}

export function Sidebar({
  activeTab,
  onSelectTab,
  failingTraceCount,
  killSwitchActive,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  return (
    <>
      <div
        className={`wg-sidebar-backdrop ${mobileOpen ? "open" : ""}`}
        onClick={onCloseMobile}
        aria-hidden="true"
      />
      <aside className={`wg-sidebar ${mobileOpen ? "open" : ""}`} aria-label="Primary navigation">
        <div className="wg-sidebar-header">
          <div className="wg-brand">
            <div className="wg-brand-mark" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                <path
                  d="M12 2.5L4.5 5.8V11.8C4.5 16.6 7.7 20.9 12 22C16.3 20.9 19.5 16.6 19.5 11.8V5.8L12 2.5Z"
                  stroke="#FFFFFF"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
                <path
                  d="M9 12.2L11.1 14.3L15.4 9.7"
                  stroke="#99F6E4"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <div style={{ minWidth: 0 }}>
              <div className="wg-brand-title">WardGate</div>
              <div className="wg-brand-sub">Demo Hospital · Control Plane</div>
            </div>
          </div>

          <button
            type="button"
            className="wg-sidebar-close"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
          >
            <X size={16} />
          </button>
        </div>

        <div className="wg-nav-section-label">Clinical Control Plane</div>

        <nav className="wg-nav-list">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`wg-nav-item ${isActive ? "active" : ""}`}
                onClick={() => {
                  onSelectTab(item.id);
                  onCloseMobile();
                }}
                aria-current={isActive ? "page" : undefined}
              >
                <NavIcon id={item.id} />
                <span className="wg-nav-item-label">{item.label}</span>
                {item.id === "compliance" && failingTraceCount > 0 && (
                  <span className="wg-nav-badge fail" title={`${failingTraceCount} failing traces`}>
                    {failingTraceCount}
                  </span>
                )}
                {item.id === "gateway" && killSwitchActive && (
                  <span className="wg-nav-badge kill" title="Kill switch engaged">
                    KILL
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="wg-sidebar-footer">
          <div className="wg-sidebar-footer-tag">
            <Activity size={12} />
            <span>Sandbox Scope</span>
          </div>
          <div>
            Synthetic de-identified hospital traces · Local policy &amp; MCP enforcement sandbox
          </div>
        </div>
      </aside>
    </>
  );
}
