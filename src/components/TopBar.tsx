import { ChevronRight, Database, Menu, OctagonAlert } from "lucide-react";
import type { ApiTelemetry } from "../api/client";
import { NAV_ITEMS, type NavTabId } from "./Sidebar";

interface TopBarProps {
  activeTab: NavTabId;
  telemetry: ApiTelemetry;
  corpusTotal: number;
  sopCount: number;
  globalKillSwitch: boolean;
  onOpenMobileMenu: () => void;
  onJumpToGateway: () => void;
}

export function TopBar({
  activeTab,
  telemetry,
  corpusTotal,
  sopCount,
  globalKillSwitch,
  onOpenMobileMenu,
  onJumpToGateway,
}: TopBarProps) {
  const currentLabel = NAV_ITEMS.find((item) => item.id === activeTab)?.label ?? "SOP Compliance";

  return (
    <header className="wg-topbar">
      <div className="wg-topbar-left">
        <button
          type="button"
          className="wg-hamburger"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
        >
          <Menu size={18} />
        </button>

        <div className="wg-breadcrumb" aria-label="Breadcrumb">
          <span className="wg-topbar-hide-sm">Demo Hospital</span>
          <ChevronRight size={14} className="wg-topbar-hide-sm" />
          <span className="wg-topbar-hide-sm">Agents</span>
          <ChevronRight size={14} className="wg-topbar-hide-sm" />
          <span className="wg-breadcrumb-current">{currentLabel}</span>
        </div>
      </div>

      <div className="wg-topbar-right">
        {globalKillSwitch && (
          <button
            type="button"
            className="wg-status-pill kill-alert"
            onClick={onJumpToGateway}
            title="Global MCP Kill Switch is engaged — click to manage"
          >
            <OctagonAlert size={13} />
            <span>Kill Switch Active</span>
          </button>
        )}

        <div className="wg-status-pill wg-topbar-hide-sm" title="Loaded de-identified clinical evaluation corpus">
          <Database size={12} />
          <span>
            {corpusTotal} traces · {sopCount} SOP versions
          </span>
        </div>

        <div
          className={`wg-status-pill ${telemetry.online ? "edge" : "edge-offline"}`}
          title={
            telemetry.lastEndpoint
              ? `Last Edge Worker call: ${telemetry.lastEndpoint} (${telemetry.lastLatencyMs ?? 0} ms)`
              : "Cloudflare Edge Worker API status"
          }
        >
          <span className={`wg-live-dot ${telemetry.online ? "" : "offline"}`} />
          <span className="mono" style={{ fontSize: 11.5 }}>
            {telemetry.online
              ? `Edge API · ${telemetry.lastLatencyMs !== null ? `${telemetry.lastLatencyMs} ms` : "ready"}`
              : "Edge API · offline"}
          </span>
        </div>
      </div>
    </header>
  );
}
