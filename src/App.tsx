import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import {
  fetchBootstrap,
  getApiTelemetry,
  subscribeApiTelemetry,
  type ApiTelemetry,
  type BootstrapPayload,
} from "./api/client";
import { Sidebar, type NavTabId } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { BespokeMonitorView } from "./views/BespokeMonitorView";
import { CalibrationRegressionView } from "./views/CalibrationRegressionView";
import { McpGatewayView } from "./views/McpGatewayView";
import { MemoryFinopsView } from "./views/MemoryFinopsView";
import { SopComplianceView } from "./views/SopComplianceView";

export function App() {
  const [activeTab, setActiveTab] = useState<NavTabId>("compliance");
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<ApiTelemetry>(() => getApiTelemetry());

  const [globalKillSwitch, setGlobalKillSwitch] = useState<boolean>(false);
  const [agentKillSwitches, setAgentKillSwitches] = useState<Record<string, boolean>>({});
  const [deepLinkScenarioId, setDeepLinkScenarioId] = useState<string | null>(null);

  useEffect(() => {
    return subscribeApiTelemetry(setTelemetry);
  }, []);

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchBootstrap();
      setBootstrap(data);
      const initialKills: Record<string, boolean> = {};
      for (const agent of data.agents) {
        initialKills[agent.agentId] = agent.killSwitchEngaged;
      }
      setAgentKillSwitches(initialKills);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to connect to WardGate Edge Worker API."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  const handleOpenReplay = (scenarioId: string) => {
    setDeepLinkScenarioId(scenarioId);
    setActiveTab("finops");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleToggleAgentKillSwitch = (agentId: string) => {
    setAgentKillSwitches((prev) => ({
      ...prev,
      [agentId]: !prev[agentId],
    }));
  };

  const anyKillSwitchActive =
    globalKillSwitch || Object.values(agentKillSwitches).some(Boolean);

  if (loading && !bootstrap) {
    return (
      <div className="wg-loading-screen" role="status" aria-live="polite">
        <div className="wg-spinner" />
        <div style={{ fontWeight: 600, fontSize: 15, color: "var(--text-primary)" }}>
          Initializing WardGate Clinical Control Plane…
        </div>
        <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
          Loading versioned hospital SOPs, 60-trace evaluation corpus, and MCP guardrails
        </div>
      </div>
    );
  }

  if (!bootstrap) {
    return (
      <div className="wg-loading-screen" role="alert">
        <AlertTriangle size={28} color="#dc2626" />
        <div style={{ fontWeight: 700, fontSize: 16, color: "var(--text-primary)" }}>
          WardGate Edge API Unavailable
        </div>
        <div style={{ fontSize: 13, maxWidth: 420 }}>
          {error ?? "Could not bootstrap the WardGate control plane."}
        </div>
        <button type="button" className="wg-btn wg-btn-primary" onClick={() => void loadBootstrap()}>
          <RefreshCw size={14} />
          Retry Connection
        </button>
      </div>
    );
  }

  return (
    <div className="wg-shell">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          window.scrollTo({ top: 0, behavior: "instant" });
        }}
        failingTraceCount={bootstrap.corpusSummary.failed}
        killSwitchActive={anyKillSwitchActive}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="wg-main-column">
        <TopBar
          activeTab={activeTab}
          telemetry={telemetry}
          corpusTotal={bootstrap.corpusSummary.total}
          sopCount={bootstrap.sops.length}
          globalKillSwitch={globalKillSwitch}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onJumpToGateway={() => setActiveTab("gateway")}
        />

        <main className="wg-content">
          {activeTab === "compliance" && (
            <SopComplianceView
              agents={bootstrap.agents}
              sops={bootstrap.sops}
              featuredTraces={bootstrap.featuredTraces}
              corpusSummary={bootstrap.corpusSummary}
              trendPoints={bootstrap.trendPoints}
              onOpenReplay={handleOpenReplay}
            />
          )}

          {activeTab === "gateway" && (
            <McpGatewayView
              agents={bootstrap.agents}
              presets={bootstrap.presets}
              globalKillSwitch={globalKillSwitch}
              onToggleGlobalKillSwitch={() => setGlobalKillSwitch((prev) => !prev)}
              agentKillSwitches={agentKillSwitches}
              onToggleAgentKillSwitch={handleToggleAgentKillSwitch}
            />
          )}

          {activeTab === "monitors" && (
            <BespokeMonitorView
              agents={bootstrap.agents}
              defaultMonitors={bootstrap.defaultMonitors}
            />
          )}

          {activeTab === "calibration" && (
            <CalibrationRegressionView
              defaultCalibration={bootstrap.defaultCalibration}
              sops={bootstrap.sops}
            />
          )}

          {activeTab === "finops" && (
            <MemoryFinopsView
              memories={bootstrap.memories}
              replayScenarios={bootstrap.replayScenarios}
              defaultFinops={bootstrap.defaultFinops}
              initialScenarioId={deepLinkScenarioId}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
