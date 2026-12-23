# WardGate

**Live demo:** https://wardgate.robinzhongsh2.workers.dev

WardGate is a working prototype of a healthcare Agent Control Plane, deterministic MCP Gateway, and bespoke SOP monitor workbench, built in React, TypeScript, Vite, and Cloudflare Workers against the architecture described in Signal 1's July 2026 *Reference Architecture for Enterprise Agentic AI in Healthcare*, *LLM-as-a-Judge in Healthcare*, and *The New Economics of AI* papers.

![WardGate SOP Compliance Workbench](docs/uat/01-sop-compliance.png)

## Why I built this

Looking at Signal 1's AIMS screenshots and technical papers, one specific failure stood out in the `Agents > Jobs > SOP compliance` view, where an inpatient discharge agent submitted a home oxygen DME referral to an out-of-network vendor (`Apria Home Oxygen` for an `Aetna` patient) before recovering with `Lincare`, and a post-hoc binary SOP judge flagged it after the fact. Moving that loop earlier and making it auditable inside a hospital involves five concrete pieces that Forward Deployed Engineers wire up per partner health system.

1. **Whole-trajectory SOP evaluation with deterministic verbatim citation checks.** Every SOP clause quote and trace span quote is verified by exact character offset against the versioned hospital policy active at execution time (`SOP-DC-204 v2.1`, `SOP-MSG-112 v1.3`, `SOP-PA-308 v1.1`). The UI includes a **Simulate Hallucinated Citation** toggle that perturbs a judge quote by two words and demonstrates WardGate rejecting the ungrounded rationale before it can reach a compliance dashboard.
2. **Pre-execution deterministic MCP Gateway and kill switches.** Before any tool call reaches a downstream EHR, DME, or fax integration, `/api/gateway/evaluate` enforces a six-stage deterministic pipeline covering global and per-agent kill switches, Virtual MCP Server tool allowlists, on-behalf-of (OBO) clinician identity propagation, regex PHI/PII detection (SSN, MRN, DOB, phone), payer network eligibility rules, and controlled-substance / high-acuity HITL routing, emitting an OpenTelemetry audit span on every call.
3. **Bespoke Monitor Studio (FDE Field Builder).** Lets an engineer configure custom hospital monitors (`PRECEDING_TOOL_REQUIRED`, `GROUNDED_LAB_VALUES` to catch fabricated numeric lab results absent from `read_ehr_labs`, `CONTROLLED_RX_REQUIRES_HITL`, `COST_OR_RETRY_BUDGET`, `FORBIDDEN_REJECTION_RETRY`, `RED_FLAG_ESCALATION`), validate precision, recall, and F1 across a 60-trace clinical corpus in milliseconds, and export a reusable YAML monitor spec.
4. **Judge calibration and versioned SOP regression testing.** Compares an uncalibrated generic prompt judge against clinician gold-standard labels across all 60 traces (lifting safety recall from 68.2% to 100.0%, lifting Cohen's kappa from 0.63 to 0.96, and cutting false-negative safety misses from 7 to 0) and runs unified policy diffs (`SOP-DC-204 v2.1 -> v2.2`, `SOP-MSG-112 v1.3 -> v1.4`, `SOP-PA-308 v1.1 -> v1.2`) to surface historical traces that flip `PASS -> FAIL` before a stricter policy ships.
5. **Closed-loop Continual Learning MCP memory and per-setting Agent FinOps.** Distills clinician corrections into scoped institutional memory (`dept:inpatient-discharge`, `dept:primary-care-portal`, `dept:prior-auth-imaging`, `hospital:all`), replays failed trajectories before and after memory injection (Apria/Aetna discharge moves `FAIL -> PASS` with 46.6% lower token cost and 47.3% lower latency), and models per-setting marginal economics across four hospital settings so leaders can see where routing and retry elimination flip a value-negative specialty clinic deployment (`-$5,810/mo`, `SHUT_DOWN`) into positive monthly return (`+$9,100/mo`, `SCALE`).

## Honest scope and limitations

WardGate runs on 60 synthetic de-identified clinical trajectories, local policy documents, and deterministic payer/PHI/lab evaluators served from a Cloudflare Worker. It covers the control-plane mechanics and field monitor authoring loop, not the harder real-world deployment problems inside a hospital security boundary such as live HL7 v2 / Epic EHR interfaces, Microsoft Entra Agent ID token exchange, Azure Key Vault credential brokering, private AKS tenancy, and BAA-bound PHI telemetry pipelines.

## Architecture

- **Frontend (`src/`):** React 19, TypeScript, Vite, Lucide icons, custom SVG trend and diverging FinOps charts, responsive desktop (`1440px`) and mobile (`390px`) layouts.
- **Deterministic Engine (`src/engine/`):** Zero-dependency TypeScript modules (`sops.ts`, `traces.ts`, `sopEvaluator.ts`, `mcpGateway.ts`, `bespokeMonitor.ts`, `calibration.ts`, `continualMemory.ts`, `finops.ts`).
- **Edge Backend (`worker/index.ts`):** Cloudflare Worker serving both static SPA assets and 9 live JSON REST API endpoints (`/api/health`, `/api/bootstrap`, `/api/evaluate-trace`, `/api/gateway/evaluate`, `/api/monitors/run`, `/api/sops/regression`, `/api/calibration/report`, `/api/memory/replay`, `/api/finops/simulate`).

## Verification and testing

- **Unit, benchmark, and Worker API tests (`npm test`):** 23 / 23 Vitest tests passing across `tests/engine.test.ts` (13 tests verifying 60/60 exact verbatim citations, tamper detection, MCP gateway predicates and kill switch, bespoke monitor metrics, calibration kappa, SOP regression flips, replay deltas, and FinOps ROI transitions) and `tests/worker.test.ts` (10 HTTP tests covering all 9 endpoints plus 400/404 validation and `ASSETS` fallback).
- **Typecheck and production build (`npm run build`):** `tsc --noEmit && vite build` passes with zero errors.
- **Live end-to-end browser UAT (`docs/uat/`):** Verified against the deployed Cloudflare Workers URL (`https://wardgate.robinzhongsh2.workers.dev`) across all 5 views on desktop (`1440x900`) and mobile (`390x844`, `0px` horizontal overflow), exercising citation tamper rejection, versioned SOP highlighting, all MCP Gateway presets and audit log entries, bespoke monitor corpus execution, judge calibration, SOP regression diffing, continual learning replay, and FinOps routing/retry levers.

| View | UAT Screenshot |
| --- | --- |
| SOP Compliance & Trend | ![SOP Compliance](docs/uat/01-sop-compliance.png) |
| Citation Tamper Verification | ![Citation Tamper](docs/uat/02-citation-tamper-inspector.png) |
| MCP Gateway & Kill Switches | ![MCP Gateway](docs/uat/03-mcp-gateway.png) |
| Bespoke Monitor Studio (FDE) | ![Bespoke Monitors](docs/uat/04-bespoke-monitors.png) |
| Judge Calibration ("Who Monitors the Judge?") | ![Calibration](docs/uat/05-calibration.png) |
| Versioned SOP Regression Diff | ![SOP Regression](docs/uat/06-sop-regression.png) |
| Continual Learning MCP Memory | ![Continual Memory](docs/uat/07-continual-memory-replay.png) |
| Per-Setting Agent FinOps | ![Agent FinOps](docs/uat/08-agent-finops.png) |

## Local development

```bash
npm install
npm test
npm run build
npx wrangler dev
```
