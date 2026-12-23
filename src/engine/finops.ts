import type {
  ClinicalSettingId,
  FinOpsSimulationInput,
  FinOpsSimulationReport,
  SettingEconomics,
} from "./types.ts";

export const DEFAULT_FINOPS_INPUT: FinOpsSimulationInput = {
  enableFastModelRouting: false,
  enableContinualLearningRetryReduction: false,
  clinicianHourlyRateUsd: 140,
};

interface SettingBaselineProfile {
  settingId: ClinicalSettingId;
  settingName: string;
  agentName: string;
  monthlyTasks: number;
  baseModelCostPerTask: number;
  fastModelMultiplier: number;
  baseRetryCostPerTask: number;
  retryReductionMultiplier: number;
  baseClinicianReviewMinutesPerTask: number;
  reviewReductionMultiplier: number;
  staffMinutesSavedPerTask: number;
}

const SETTING_PROFILES: SettingBaselineProfile[] = [
  {
    settingId: "primary-care-portal",
    settingName: "Primary Care Portal Triage",
    agentName: "Patient Portal Triage v1",
    monthlyTasks: 18500,
    baseModelCostPerTask: 0.22,
    fastModelMultiplier: 0.41,
    baseRetryCostPerTask: 0.09,
    retryReductionMultiplier: 0.22,
    baseClinicianReviewMinutesPerTask: 0.45,
    reviewReductionMultiplier: 0.78,
    staffMinutesSavedPerTask: 1.8,
  },
  {
    settingId: "specialty-clinic-portal",
    settingName: "Specialty Clinic Portal & Ambient Notes",
    agentName: "Ambient Chart Summarizer / Specialty Triage",
    monthlyTasks: 4200,
    baseModelCostPerTask: 2.45,
    fastModelMultiplier: 0.4,
    baseRetryCostPerTask: 1.15,
    retryReductionMultiplier: 0.22,
    baseClinicianReviewMinutesPerTask: 1.45,
    reviewReductionMultiplier: 0.65,
    staffMinutesSavedPerTask: 2.4,
  },
  {
    settingId: "med-surg-discharge",
    settingName: "Med-Surg Inpatient Discharge Planner",
    agentName: "Discharge Planner v2",
    monthlyTasks: 2800,
    baseModelCostPerTask: 1.35,
    fastModelMultiplier: 0.46,
    baseRetryCostPerTask: 0.95,
    retryReductionMultiplier: 0.2,
    baseClinicianReviewMinutesPerTask: 2.6,
    reviewReductionMultiplier: 0.71,
    staffMinutesSavedPerTask: 6.5,
  },
  {
    settingId: "oncology-prior-auth",
    settingName: "Oncology Prior Auth & Diagnostic Imaging",
    agentName: "Prior Auth Imaging v1",
    monthlyTasks: 1900,
    baseModelCostPerTask: 2.1,
    fastModelMultiplier: 0.44,
    baseRetryCostPerTask: 1.65,
    retryReductionMultiplier: 0.2,
    baseClinicianReviewMinutesPerTask: 3.3,
    reviewReductionMultiplier: 0.64,
    staffMinutesSavedPerTask: 5.2,
  },
];

function computeSettings(input: FinOpsSimulationInput): SettingEconomics[] {
  const ratePerMin = input.clinicianHourlyRateUsd / 60;

  return SETTING_PROFILES.map((profile) => {
    const effectiveModelCostPerTask = Number(
      (
        profile.baseModelCostPerTask *
        (input.enableFastModelRouting ? profile.fastModelMultiplier : 1)
      ).toFixed(4)
    );

    const effectiveRetryCostPerTask = Number(
      (
        profile.baseRetryCostPerTask *
        (input.enableContinualLearningRetryReduction
          ? profile.retryReductionMultiplier
          : 1)
      ).toFixed(4)
    );

    const clinicianReviewMinutesPerTask = Number(
      (
        profile.baseClinicianReviewMinutesPerTask *
        (input.enableContinualLearningRetryReduction
          ? profile.reviewReductionMultiplier
          : 1)
      ).toFixed(3)
    );

    const clinicianReviewCostPerTask = Number(
      (clinicianReviewMinutesPerTask * ratePerMin).toFixed(4)
    );

    const totalCostPerTask = Number(
      (
        effectiveModelCostPerTask +
        effectiveRetryCostPerTask +
        clinicianReviewCostPerTask
      ).toFixed(4)
    );

    const grossValuePerTask = Number(
      (profile.staffMinutesSavedPerTask * ratePerMin).toFixed(4)
    );

    const netValuePerTask = Number((grossValuePerTask - totalCostPerTask).toFixed(4));
    const monthlyNetImpactUsd = Number(
      (netValuePerTask * profile.monthlyTasks).toFixed(2)
    );
    const roiPct =
      totalCostPerTask > 0
        ? Number(((netValuePerTask / totalCostPerTask) * 100).toFixed(1))
        : 0;

    let recommendation: SettingEconomics["recommendation"];
    let rationale: string;

    if (netValuePerTask < 0) {
      recommendation = "SHUT_DOWN";
      rationale = `Value-negative ($${netValuePerTask.toFixed(2)}/task, $${monthlyNetImpactUsd.toLocaleString()}/mo): frontier model spend + retry waste + clinician re-review exceed staff time saved. Enable fast-model routing and continual-learning retry elimination before scaling.`;
    } else if (roiPct < 30) {
      recommendation = "OPTIMIZE";
      rationale = `Borderline positive ROI (+${roiPct.toFixed(1)}%, $${netValuePerTask.toFixed(2)}/task): vulnerable to payer retry spikes and clinician review load. Apply tiered routing & MCP memory to widen margin.`;
    } else {
      recommendation = "SCALE";
      rationale = `Strong net clinical ROI (+${roiPct.toFixed(1)}%, +$${monthlyNetImpactUsd.toLocaleString()}/mo): unit economics cleanly justify expanding deployment across clinics.`;
    }

    return {
      settingId: profile.settingId,
      settingName: profile.settingName,
      agentName: profile.agentName,
      monthlyTasks: profile.monthlyTasks,
      baseModelCostPerTask: profile.baseModelCostPerTask,
      effectiveModelCostPerTask,
      baseRetryCostPerTask: profile.baseRetryCostPerTask,
      effectiveRetryCostPerTask,
      clinicianReviewMinutesPerTask,
      clinicianReviewCostPerTask,
      totalCostPerTask,
      staffMinutesSavedPerTask: profile.staffMinutesSavedPerTask,
      grossValuePerTask,
      netValuePerTask,
      monthlyNetImpactUsd,
      roiPct,
      recommendation,
      rationale,
    };
  });
}

export function simulateFinOps(input: FinOpsSimulationInput): FinOpsSimulationReport {
  const settings = computeSettings(input);

  const baselineSettings = computeSettings({
    enableFastModelRouting: false,
    enableContinualLearningRetryReduction: false,
    clinicianHourlyRateUsd: input.clinicianHourlyRateUsd,
  });

  const totalMonthlyCostUsd = Number(
    settings
      .reduce((acc, s) => acc + s.totalCostPerTask * s.monthlyTasks, 0)
      .toFixed(2)
  );
  const totalMonthlyGrossValueUsd = Number(
    settings
      .reduce((acc, s) => acc + s.grossValuePerTask * s.monthlyTasks, 0)
      .toFixed(2)
  );
  const totalMonthlyNetImpactUsd = Number(
    settings.reduce((acc, s) => acc + s.monthlyNetImpactUsd, 0).toFixed(2)
  );

  const baselineNetImpact = baselineSettings.reduce(
    (acc, s) => acc + s.monthlyNetImpactUsd,
    0
  );
  const monthlySavingsVsBaselineUsd = Number(
    (totalMonthlyNetImpactUsd - baselineNetImpact).toFixed(2)
  );

  return {
    input,
    settings,
    totalMonthlyCostUsd,
    totalMonthlyGrossValueUsd,
    totalMonthlyNetImpactUsd,
    monthlySavingsVsBaselineUsd,
  };
}
