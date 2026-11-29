import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { validateDashboardData, sanitizeUrl } from '../src/lib/validation.js';
import {
  BENCHMARK_MET,
  getPCHI,
  getAWL,
  getMSHLSubsidyRate,
  getPlanPremiumAtAge,
  getCareShieldStopAge,
  computeYearByYearLifetime,
  evaluatePortfolio,
  computeRankedPlans,
  simulateHospitalBill
} from '../src/lib/calculations.js';

const rawJson = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'public/data.json'), 'utf8')
);
const validated = validateDashboardData(rawJson);
const data = validated.data;
const rules = data.singaporeRules;
const planById = Object.fromEntries(data.plans.map((p) => [p.id, p]));

describe('Schema Validation & Safe Links (F2, B16, B17)', () => {
  it('validates public/data.json cleanly with 104 plans and all 7 Standard IPs', () => {
    expect(validated.ok).toBe(true);
    expect(data.plans.length).toBe(104);
    const stdPlans = data.plans.filter((p) => p.wardTier === 'Standard B1');
    expect(stdPlans.length).toBe(7);
  });

  it('rejects empty/malformed JSON objects safely without crashing (B16)', () => {
    const bad = validateDashboardData({ plans: [], singaporeRules: {} });
    expect(bad.ok).toBe(false);
    expect(bad.error).toContain('Invalid data schema');
  });

  it('blocks javascript: and data: URLs while allowing http/https (B17)', () => {
    expect(sanitizeUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeUrl('https://www.moh.gov.sg/newipriders/')).toBe('https://www.moh.gov.sg/newipriders/');
  });
});

describe('A1 & A2: MOH MediShield Life Subsidies by Age Band, PCHI & Home Annual Value', () => {
  it('computes exact default age-32 (ANB 33) net premiums: S$465 PR and S$428 Citizen', () => {
    const prProfile = { ...data.defaultProfile, residency: 'PR', age: 32, householdIncome: 84000, householdSize: 2, homeAnnualValue: 18000 };
    const scProfile = { ...prProfile, residency: 'SC' };

    expect(getPCHI(prProfile)).toBe(3500);
    expect(getMSHLSubsidyRate(33, scProfile, rules)).toBeCloseTo(0.15, 4);
    expect(getMSHLSubsidyRate(33, prProfile, rules)).toBeCloseTo(0.075, 4);

    const prCalc = getPlanPremiumAtAge(planById.mshl_base, 33, prProfile, rules);
    const scCalc = getPlanPremiumAtAge(planById.mshl_base, 33, scProfile, rules);
    expect(prCalc.total).toBe(465);
    expect(scCalc.total).toBe(428);
  });

  it('applies Home Annual Value S$21k–31k (-10 pts) and >S$31k / multi-property (0%) rules', () => {
    const scMidAV = { ...data.defaultProfile, residency: 'SC', householdIncome: 84000, householdSize: 2, homeAnnualValue: 25000 };
    expect(getMSHLSubsidyRate(33, scMidAV, rules)).toBeCloseTo(0.05, 4);
    expect(getPlanPremiumAtAge(planById.mshl_base, 33, scMidAV, rules).total).toBe(478);

    const scHighAV = { ...scMidAV, homeAnnualValue: 35000 };
    expect(getMSHLSubsidyRate(33, scHighAV, rules)).toBe(0);
    expect(getPlanPremiumAtAge(planById.mshl_base, 33, scHighAV, rules).total).toBe(503);

    const multiProp = { ...scMidAV, homeAnnualValue: 15000, ownsMultipleProperties: true };
    expect(getMSHLSubsidyRate(33, multiProp, rules)).toBe(0);
  });

  it('uses age-band tables for ages 41+ up to 91+ (A2)', () => {
    const lowSC = { ...data.defaultProfile, residency: 'SC', householdIncome: 24000, householdSize: 2, homeAnnualValue: 15000 };
    expect(getMSHLSubsidyRate(33, lowSC, rules)).toBe(0.25);
    expect(getMSHLSubsidyRate(45, lowSC, rules)).toBe(0.30);
    expect(getMSHLSubsidyRate(55, lowSC, rules)).toBe(0.35);
    expect(getMSHLSubsidyRate(65, lowSC, rules)).toBe(0.40);
    expect(getMSHLSubsidyRate(75, lowSC, rules)).toBe(0.45);
    expect(getMSHLSubsidyRate(83, lowSC, rules)).toBe(0.50);
    expect(getMSHLSubsidyRate(88, lowSC, rules)).toBe(0.55);
    expect(getMSHLSubsidyRate(92, lowSC, rules)).toBe(0.60);
  });
});

describe('A4–A8, B10, B11, B12, B18: Premium Schedules, CareShield 67/10-yr, Interpolation & Loadings', () => {
  it('uses official 1 Apr 2026 Prudential published rates at ANB 33', () => {
    expect(planById.ip_pru_prem.annualPremium).toBe(483);
    expect(planById.ip_pru_prem.isEstimate).toBe(false);
    expect(planById.rider_pru_prem_care.annualPremium).toBe(746);
    expect(planById.rider_pru_pref_care.annualPremium).toBe(316);
    expect(planById.rider_pru_plus_care.annualPremium).toBe(174);
  });

  it('keeps CareShield Life active through age 67 or joinAge + 10 whichever is later (A16, B10)', () => {
    const p30 = { ...data.defaultProfile, careShieldJoinAge: 30 };
    expect(getCareShieldStopAge(p30, rules)).toBe(67);
    expect(getPlanPremiumAtAge(planById.ltc_csl_base, 67, p30, rules).medisave).toBeGreaterThan(0);
    expect(getPlanPremiumAtAge(planById.ltc_csl_base, 68, p30, rules).medisave).toBe(0);

    const p60 = { ...data.defaultProfile, careShieldJoinAge: 60 };
    expect(getCareShieldStopAge(p60, rules)).toBe(70);
    expect(getPlanPremiumAtAge(planById.ltc_csl_base, 70, p60, rules).medisave).toBeGreaterThan(0);
    expect(getPlanPremiumAtAge(planById.ltc_csl_base, 71, p60, rules).medisave).toBe(0);
  });

  it('interpolates smoothly at intermediate ages like ANB 55 instead of jumping to age 60 (B11)', () => {
    const p50 = getPlanPremiumAtAge(planById.ip_income_adv, 50, data.defaultProfile, rules).total;
    const p55 = getPlanPremiumAtAge(planById.ip_income_adv, 55, data.defaultProfile, rules).total;
    const p60 = getPlanPremiumAtAge(planById.ip_income_adv, 60, data.defaultProfile, rules).total;
    expect(p55).toBeGreaterThan(p50);
    expect(p55).toBeLessThan(p60);
    expect(Math.abs(p55 - (p50 + p60) / 2)).toBeLessThanOrEqual(2);
  });

  it('applies smoker and gender loadings to Term/CI/DI/Whole Life while keeping IP neutral (B12)', () => {
    const nonSmoker = { ...data.defaultProfile, smoker: false, gender: 'Female' };
    const smoker = { ...nonSmoker, smoker: true };
    expect(getPlanPremiumAtAge(planById.term_singlife_elite, 33, smoker, rules).cash)
      .toBeGreaterThan(getPlanPremiumAtAge(planById.term_singlife_elite, 33, nonSmoker, rules).cash);
    expect(getPlanPremiumAtAge(planById.ip_income_adv, 33, smoker, rules).total)
      .toBe(getPlanPremiumAtAge(planById.ip_income_adv, 33, nonSmoker, rules).total);
  });

  it('enforces exact AWL caps at ages 40, 41, 70, 71 and exact integer bucket sums (B18)', () => {
    expect(getAWL(40, rules)).toBe(300);
    expect(getAWL(41, rules)).toBe(600);
    expect(getAWL(70, rules)).toBe(600);
    expect(getAWL(71, rules)).toBe(900);

    const calc = getPlanPremiumAtAge(planById.ip_pru_prem, 33, data.defaultProfile, rules);
    expect(calc.medisave).toBe(300);
    expect(calc.cash).toBe(183);
    expect(calc.total).toBe(calc.medisave + calc.cash);
  });
});

describe('B1, B2, B4, B19: Adequacy Scoring, Year-by-Year Lifetime Sums & Dynamic Price Ranking', () => {
  it('never reports 100/100 when CI or Death/TPD is below BENCHMARK_MET = 1.0 (B1, B2)', () => {
    const portfolio = {
      ip: 'ip_income_adv', rider: 'rider_income_ess_pubA', ci: 'ci_singlife_multipay',
      term: 'term_singlife_elite', wholeLife: 'none', di: 'di_singlife',
      ltcSupp: 'ltc_ge_careshield', pa: 'pa_income_classic', female: 'fem_maternity_360'
    };
    const selected = [
      planById.mshl_base, planById.ip_income_adv, planById.rider_income_ess_pubA,
      planById.ci_singlife_multipay, planById.dps_statutory, planById.term_singlife_elite,
      planById.di_singlife, planById.ltc_csl_base, planById.ltc_ge_careshield,
      planById.pa_income_classic, planById.fem_maternity_360
    ];
    const res = evaluatePortfolio(selected, portfolio, data.defaultProfile, rules, planById);
    // Default CI S$100k vs S$336k target (1.2x vs 4.0x) and Death S$570k vs S$756k (6.8x vs 9.0x)
    expect(BENCHMARK_MET).toBe(1.0);
    expect(res.coverageScore).toBeLessThan(100);
    expect(res.shortfallCount).toBeGreaterThanOrEqual(2);
    expect(res.alerts.some((a) => a.title.includes('6.8×'))).toBe(true);
    expect(res.alerts.some((a) => a.title.includes('1.2×'))).toBe(true);
  });

  it('sums every single year from startAnb to endAge without age-70 10x distortion (B4, D4, D5)', () => {
    const life70 = computeYearByYearLifetime(
      ['mshl_base', 'ip_income_adv', 'rider_income_ess_pubA'],
      planById, 33, 70, data.defaultProfile, rules, 0
    );
    const manualSum = life70.years.reduce((acc, y) => acc + y.annualTotal, 0);
    expect(life70.years.length).toBe(38); // 33..70 inclusive
    expect(life70.totalCumulative).toBe(manualSum);
    expect(life70.totalCumulative).toBeGreaterThan(45000);
    expect(life70.totalCumulative).toBeLessThan(65000);

    const lifePriv70 = computeYearByYearLifetime(
      ['mshl_base', 'ip_income_pref', 'rider_income_ess_priv'],
      planById, 33, 70, data.defaultProfile, rules, 0
    );
    expect(lifePriv70.totalCumulative).toBeGreaterThan(life70.totalCumulative);

    const life90 = computeYearByYearLifetime(
      ['mshl_base', 'ip_income_adv', 'rider_income_ess_pubA'],
      planById, 33, 90, data.defaultProfile, rules, 3
    );
    expect(life90.years.length).toBe(58);
    expect(life90.totalCumulative).toBeGreaterThan(life70.totalCumulative * 2);
  });

  it('computes ranking price score dynamically from computed premiums at user age (B19)', () => {
    const ranked = computeRankedPlans(
      data.plans, data.insurers, 'Standard IPs',
      { price: 100, breadth: 0, claimsFlexibility: 0, strength: 0, stability: 0 },
      33, data.defaultProfile, rules
    );
    // GREAT SupremeHealth STANDARD (S$53.99) is cheapest among the 7 Standard IPs at ANB 33
    expect(ranked[0].id).toBe('ip_ge_std');
    expect(ranked[0].dynamicScores.price).toBe(10);
  });
});

describe('A3, B5, B6, B7, B9, D1, D2: Bill Simulator & 5-Tier MOH COB Waterfall', () => {
  const defaultTier = { cobMode: 'standard_cob', simulateIpExclusion: false, useMediSave: true, stayDays: 4, surgicalLimit: 2540 };

  it('does NOT wrongly pro-rate a Public Class A IP without rider in a Public Class A ward (B5)', () => {
    const scen = { ...data.scenarios[0], billAmount: 30000, ward: 'Public A', treatmentType: 'inpatient_surgery', surgicalShare: 0.45, panelPreAuth: true, policyOver12Months: true };
    const fin = { ipPlan: planById.ip_income_adv, riderPlan: null, ciPlan: null, femalePlan: null, paPlan: null };
    const rows = simulateHospitalBill(scen, defaultTier, data.defaultProfile, rules, fin);
    const sel = rows[0];
    // 100% pro-ration! Deductible S$3,500, 10% co-insurance on S$26,500 = S$2,650, payout = S$23,850
    expect(sel.nonCovered).toBe(0);
    expect(sel.deductible).toBe(3500);
    expect(sel.coPay).toBe(2650);
    expect(sel.insurerPayout).toBe(23850);
  });

  it('applies CPF split Ward/Surgical PR pro-ration (50%/60%) & MSHL deductible table on B2/C bills (A3, B6, B7, D2)', () => {
    const scenB2 = { ...data.scenarios[0], billAmount: 20000, ward: 'Public B2', treatmentType: 'inpatient_surgery', surgicalShare: 0.50, panelPreAuth: true, policyOver12Months: true };
    const fin = { ipPlan: null, riderPlan: null, ciPlan: null, femalePlan: null, paPlan: null };
    const prRows = simulateHospitalBill(scenB2, defaultTier, { ...data.defaultProfile, residency: 'PR', rulesAsOf: '2026-11' }, rules, fin);
    const scRows = simulateHospitalBill(scenB2, defaultTier, { ...data.defaultProfile, residency: 'SC', rulesAsOf: '2026-11' }, rules, fin);

    // MSHL B2 deductible is S$2,500 (not S$2,000 IP minimum!)
    expect(prRows[0].deductible).toBe(2500);
    expect(scRows[0].deductible).toBe(2500);
    // PR B2 gets 50% ward / 60% surgical pro-ration -> nonCovered > 0, whereas SC gets 100% -> nonCovered === 0
    expect(prRows[0].nonCovered).toBeGreaterThan(0);
    expect(scRows[0].nonCovered).toBe(0);

    // Phase 2 Apr 2027 raises Class C deductible from S$2,000 -> S$2,500
    const scenC = { ...scenB2, ward: 'Public C' };
    const c2026 = simulateHospitalBill(scenC, defaultTier, { ...data.defaultProfile, residency: 'SC', rulesAsOf: '2026-11' }, rules, fin)[0];
    const c2027 = simulateHospitalBill(scenC, defaultTier, { ...data.defaultProfile, residency: 'SC', rulesAsOf: '2027-04' }, rules, fin)[0];
    expect(c2026.deductible).toBe(2000);
    expect(c2027.deductible).toBe(2500);
  });

  it('applies panel toggle to Public A riders — non-panel forfeits S$6,000 cap (B9)', () => {
    const bigPubA = { ...data.scenarios[0], billAmount: 200000, ward: 'Public A', treatmentType: 'inpatient_surgery', surgicalShare: 0.45, policyOver12Months: true };
    const fin = { ipPlan: planById.ip_income_adv, riderPlan: planById.rider_income_opt_pubA, ciPlan: null, femalePlan: null, paPlan: null };
    const panelRow = simulateHospitalBill({ ...bigPubA, panelPreAuth: true }, defaultTier, data.defaultProfile, rules, fin)[0];
    const nonPanelRow = simulateHospitalBill({ ...bigPubA, panelPreAuth: false }, defaultTier, data.defaultProfile, rules, fin)[0];
    expect(panelRow.coPay).toBe(6000);
    expect(nonPanelRow.coPay).toBeGreaterThan(6000);
  });

  it('conserves 100% of gross bill dollars across all 5 tiers in Employer GHS Cascade & Exclusion Fallback', () => {
    const scen = data.scenarios.find((s) => s.id === 'scen_employer_cascade');
    const fin = { ipPlan: planById.ip_income_adv, riderPlan: planById.rider_income_ess_pubA, ciPlan: null, femalePlan: null, paPlan: null };
    const empProfile = { ...data.defaultProfile, hasEmployerHosp: true, employerHospLimit: 20000 };

    for (const cobMode of ['standard_cob', 'residual_only']) {
      for (const simulateIpExclusion of [false, true]) {
        const rows = simulateHospitalBill(scen, { ...defaultTier, cobMode, simulateIpExclusion }, empProfile, rules, fin);
        for (const r of rows) {
          const sum = r.govSubsidy + r.employerPaid + r.insurerPayout + r.mediSavePaid + r.cashOOP;
          expect(sum).toBe(scen.billAmount);
        }
      }
    }
  });
});
