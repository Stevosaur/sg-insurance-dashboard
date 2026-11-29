import { z } from 'zod';

/**
 * Strictly allow only http:// or https:// URLs to prevent javascript: or data: injection (B17).
 */
export function sanitizeUrl(url) {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!/^https?:\/\/[^\s]+$/i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

const PlanSchema = z.object({
  id: z.string().min(1),
  category: z.string().min(1),
  subCategory: z.string().default(''),
  insurerId: z.string().min(1),
  planName: z.string().min(1),
  wardTier: z.string().default('N/A'),
  isStatutory: z.boolean().optional(),
  ciType: z.enum(['early', 'major', 'multipay']).nullable().optional(),
  femaleType: z.enum(['maternity', 'female_cancer']).nullable().optional(),
  sumAssuredDisplay: z.string().default(''),
  sumAssuredNumeric: z.number().nullable().optional(),
  monthlyBenefit: z.number().nullable().optional(),
  paymentMode: z.string().min(1),
  annualPremium: z.number().nullable().optional(),
  isEstimate: z.boolean().optional(),
  estimateRange: z.string().nullable().optional(),
  premiumsByAge: z.record(z.string(), z.number().nullable()),
  ageDataQuality: z.record(z.string(), z.string()).optional(),
  proRationByWard: z.record(z.string(), z.number()).optional(),
  panelCoPayRate: z.number().optional(),
  nonPanelCoPayRate: z.number().optional(),
  ncdNote: z.string().optional(),
  sourceName: z.string().optional(),
  sourceUrl: z.string().optional(),
  asOf: z.string().optional()
}).passthrough();

const ScenarioSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  billAmount: z.number().nonnegative(),
  ward: z.string().min(1),
  treatmentType: z.enum(['inpatient_surgery', 'outpatient_cancer', 'pregnancy_complication']),
  surgicalShare: z.number().min(0).max(1).optional(),
  cdlDrugBill: z.number().optional(),
  cdlServicesBill: z.number().optional(),
  nonCdlPortion: z.number().optional(),
  cdlMonths: z.number().optional(),
  stayDays: z.number().optional(),
  surgicalLimit: z.number().optional(),
  panelPreAuth: z.boolean().default(true),
  policyOver12Months: z.boolean().default(true),
  triggersCI: z.boolean().optional(),
  triggersMaternity: z.boolean().optional(),
  triggersPA: z.boolean().optional(),
  autoEnableEmployer: z.boolean().optional()
}).passthrough();

const DashboardDataSchema = z.object({
  meta: z.object({
    title: z.string().min(1),
    lastResearched: z.string().min(1),
    disclaimer: z.string().min(1)
  }).passthrough(),
  defaultProfile: z.object({
    age: z.number().min(18).max(85),
    gender: z.enum(['Female', 'Male']),
    residency: z.enum(['PR', 'SC']),
    annualIncome: z.number().nonnegative()
  }).passthrough(),
  singaporeRules: z.object({
    apr2026RiderReform: z.object({
      minDeductiblesByWard: z.record(z.string(), z.number()),
      minCoPayRate: z.number(),
      minAnnualCoPayCapPanel: z.number()
    }).passthrough(),
    mediShieldLife: z.object({
      annualLimit: z.number().positive(),
      premiumsByANB: z.array(z.object({ min: z.number(), max: z.number(), premium: z.number() })).min(1),
      deductiblesByDate: z.record(z.string(), z.any()),
      proRationFactors: z.object({
        ward: z.object({ SC: z.record(z.string(), z.number()), PR: z.record(z.string(), z.number()) }),
        surgical: z.object({ SC: z.record(z.string(), z.number()), PR: z.record(z.string(), z.number()) })
      }).passthrough(),
      subsidyTiersByAgeSC: z.array(z.object({ min: z.number(), max: z.number(), rates: z.array(z.number()).length(4) })).min(1)
    }).passthrough(),
    mediSaveAWL: z.object({
      age40Below: z.number(),
      age41To70: z.number(),
      age71Above: z.number(),
      careShieldSupplementCap: z.number()
    }).passthrough(),
    publicHospitalSubsidies: z.object({
      b2cTiers: z.array(z.object({ maxPCHI: z.number(), scRate: z.number(), prRate: z.number() })).min(1)
    }).passthrough(),
    careShieldLife: z.object({
      baseMonthlyPayout2026: z.number(),
      payUntilAge: z.number(),
      minPaymentYearsAfterJoining: z.number()
    }).passthrough(),
    dps: z.object({
      scheduleByALB: z.array(z.any()).min(1)
    }).passthrough(),
    liaBenchmarks: z.object({
      mortalityMultiple: z.number(),
      ciMultiple: z.number()
    }).passthrough(),
    cancerDrugList: z.object({
      mshlServicesAnnual: z.number(),
      defaultIllustrativeMshlDrugMonthly: z.number(),
      ipDefaultCdlMultiple: z.number()
    }).passthrough(),
    tierDefaults: z.object({
      annualLimitsByTier: z.record(z.string(), z.number()),
      defaultIpProRationByTier: z.record(z.string(), z.record(z.string(), z.number()))
    }).passthrough()
  }).passthrough(),
  insurers: z.record(z.string(), z.any()),
  anatomicalRegions: z.array(z.object({ id: z.string(), label: z.string(), shortLabel: z.string() }).passthrough()).min(1),
  plans: z.array(PlanSchema).min(1),
  scenarios: z.array(ScenarioSchema).min(1),
  sources: z.array(z.object({ id: z.string(), title: z.string(), url: z.string() }).passthrough()).min(1),
  assumptions: z.array(z.string())
}).passthrough();

/**
 * Validate raw JSON data against schema (B16, F2). Never crashes the UI.
 */
export function validateDashboardData(raw) {
  const result = DashboardDataSchema.safeParse(raw);
  if (!result.success) {
    const firstIssues = result.error.issues
      .slice(0, 4)
      .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
      .join('; ');
    return { ok: false, error: `Invalid data schema — ${firstIssues}` };
  }
  return { ok: true, data: result.data };
}
