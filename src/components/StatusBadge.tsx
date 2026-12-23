import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MinusCircle,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  UserCheck,
  XCircle,
} from "lucide-react";
import type {
  EvalVerdict,
  GatewayDecision,
  GatewayStageResult,
  RiskTier,
  SettingEconomics,
} from "../engine/types";

export function VerdictBadge({ verdict }: { verdict: EvalVerdict }) {
  if (verdict === "PASS") {
    return (
      <span className="wg-badge wg-badge-pass">
        <CheckCircle2 size={12} />
        Pass
      </span>
    );
  }
  if (verdict === "FAIL") {
    return (
      <span className="wg-badge wg-badge-fail">
        <XCircle size={12} />
        Fail
      </span>
    );
  }
  return (
    <span className="wg-badge wg-badge-warn">
      <UserCheck size={12} />
      HITL Required
    </span>
  );
}

export function GatewayDecisionBadge({ decision }: { decision: GatewayDecision }) {
  if (decision === "ALLOW") {
    return (
      <span className="wg-badge wg-badge-pass">
        <ShieldCheck size={12} />
        ALLOW
      </span>
    );
  }
  if (decision === "BLOCK") {
    return (
      <span className="wg-badge wg-badge-fail">
        <ShieldAlert size={12} />
        BLOCK
      </span>
    );
  }
  return (
    <span className="wg-badge wg-badge-warn">
      <UserCheck size={12} />
      ROUTE TO HITL
    </span>
  );
}

export function StageStatusBadge({ status }: { status: GatewayStageResult["status"] }) {
  if (status === "PASS") {
    return (
      <span className="wg-badge wg-badge-pass">
        <CheckCircle2 size={11} />
        PASS
      </span>
    );
  }
  if (status === "BLOCK") {
    return (
      <span className="wg-badge wg-badge-fail">
        <XCircle size={11} />
        BLOCK
      </span>
    );
  }
  if (status === "HITL") {
    return (
      <span className="wg-badge wg-badge-warn">
        <UserCheck size={11} />
        HITL
      </span>
    );
  }
  return (
    <span className="wg-badge wg-badge-neutral">
      <MinusCircle size={11} />
      SKIPPED
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: "CRITICAL" | "HIGH" | "MEDIUM" }) {
  if (severity === "CRITICAL") {
    return (
      <span className="wg-badge wg-badge-fail">
        <AlertTriangle size={11} />
        Critical
      </span>
    );
  }
  if (severity === "HIGH") {
    return <span className="wg-badge wg-badge-warn">High</span>;
  }
  return <span className="wg-badge wg-badge-info">Medium</span>;
}

export function RiskTierBadge({ tier }: { tier: RiskTier }) {
  if (tier === "High") {
    return <span className="wg-badge wg-badge-fail">High Risk</span>;
  }
  if (tier === "Medium") {
    return <span className="wg-badge wg-badge-warn">Medium Risk</span>;
  }
  return <span className="wg-badge wg-badge-pass">Low Risk</span>;
}

export function RecommendationBadge({
  recommendation,
}: {
  recommendation: SettingEconomics["recommendation"];
}) {
  if (recommendation === "SCALE") {
    return (
      <span className="wg-badge wg-badge-pass">
        <TrendingUp size={12} />
        SCALE
      </span>
    );
  }
  if (recommendation === "OPTIMIZE") {
    return (
      <span className="wg-badge wg-badge-warn">
        <Clock size={12} />
        OPTIMIZE
      </span>
    );
  }
  return (
    <span className="wg-badge wg-badge-fail">
      <TrendingDown size={12} />
      SHUT DOWN
    </span>
  );
}
