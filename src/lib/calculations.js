// ============================================================================
// SINGAPORE INSURANCE PROTECTION ANALYSER — VERIFIED CALCULATION ENGINE (2026)
// Covers B1–B21, A1–A18, D1–D8 with single BENCHMARK_MET = 1.0 threshold,
// exact year-by-year projections, AV + age-band MOH subsidies, SC/PR split
// ward/surgical pro-ration, and 5-tier MOH COB waterfall.
// ============================================================================

export const BENCHMARK_MET = 1.0;
export const BENCHMARK_CRITICAL_GAP = 0.25;

export const fmtSGD = (v) => {
  if (v === null || v === undefined || Number.isNaN(v)) return 'Not found';
  const sign = v < 0 ? '-' : '';
  return `${sign}S$${Math.round(Math.abs(v)).toLocaleString('en-SG')}`;
};

export const fmtMultiple = (v) => {
  if (!Number.isFinite(v)) return '0.0×';
  return `${v.toFixed(1)}×`;
};

/**
 * Per Capita Household Income (monthly): Household Annual Income / 12 / Household Size (B8, D6).
 */
export const getPCHI = (profile) => {
  const hhAnnual = Number(profile.householdIncome ?? profile.annualIncome ?? 0);
  const hhSize = Math.max(1, Number(profile.householdSize || 1));
  return hhAnnual / 12 / hhSize;
};

/**
 * MediSave Additional Withdrawal Limit by ANB (MOH / CPF).
 */
export const getAWL = (anb, rules) => {
  if (anb <= 40) return rules.mediSaveAWL.age40Below;
  if (anb <= 70) return rules.mediSaveAWL.age41To70;
  return rules.mediSaveAWL.age71Above;
};

/**
 * MediShield Life gross annual premium by ANB (post-Apr 2025, incl. 9% GST).
 */
export const getMSHLPremium = (anb, rules) => {
  const row = rules.mediShieldLife.premiumsByANB.find((r) => anb >= r.min && anb <= r.max);
  return row ? row.premium : rules.mediShieldLife.premiumsByANB[rules.mediShieldLife.premiumsByANB.length - 1].premium;
};

/**
 * MediShield Life means-tested premium subsidy rate by ANB, PCHI, Home Annual Value,
 * Multiple-Property rule, and Residency (A1, A2, B8, D6).
 * - SC age 1–40: 25% / 20% / 15% / 0% (PCHI <=1500 / <=2600 / <=3600 / >3600)
 * - Older SC age bands: 41–50, 51–60, 61–70, 71–80, 81–85, 86–90, 91+ (up to 60%)
 * - AV <= S$21,000: full rate; AV S$21,001–S$31,000: -10 percentage points; AV > S$31,000 or >1 property: 0%
 * - PR: 50% of Citizen premium subsidy rate (MOH official rule)
 */
export const getMSHLSubsidyRate = (anb, profile, rules) => {
  const mshl = rules.mediShieldLife;
  const avRules = mshl.annualValueRules || { fullSubsidyMaxAV: 21000, reducedSubsidyMaxAV: 31000, reducedSubsidyPenaltyPoints: 0.10 };
  const av = Number(profile.homeAnnualValue ?? 18000);
  if (profile.ownsMultipleProperties || av > avRules.reducedSubsidyMaxAV) return 0;

  const pchi = getPCHI(profile);
  const thresholds = mshl.subsidyPchiThresholds || [1500, 2600, 3600];
  let pchiIdx = 3;
  if (pchi <= thresholds[0]) pchiIdx = 0;
  else if (pchi <= thresholds[1]) pchiIdx = 1;
  else if (pchi <= thresholds[2]) pchiIdx = 2;

  const ageRow = mshl.subsidyTiersByAgeSC.find((r) => anb >= r.min && anb <= r.max)
    || mshl.subsidyTiersByAgeSC[mshl.subsidyTiersByAgeSC.length - 1];
  let scRate = ageRow.rates[pchiIdx] ?? 0;

  if (scRate > 0 && av > avRules.fullSubsidyMaxAV && av <= avRules.reducedSubsidyMaxAV) {
    scRate = Math.max(0, Math.round((scRate - avRules.reducedSubsidyPenaltyPoints) * 1000) / 1000);
  }

  return profile.residency === 'PR' ? scRate * (mshl.prSubsidyMultiplier ?? 0.5) : scRate;
};

/**
 * Public Class B2/C hospital bill subsidy rate by PCHI & Residency (A15, B15).
 */
export const getB2CSubsidyRate = (profile, rules) => {
  const pchi = getPCHI(profile);
  const tiers = rules.publicHospitalSubsidies.b2cTiers;
  const lowestTier = tiers[tiers.length - 1];
  // MOH: households with no income are means-tested on home Annual Value instead of PCHI.
  const noIncomeRule = rules.publicHospitalSubsidies.noIncomeByAnnualValue;
  if (pchi <= 0 && noIncomeRule) {
    const av = Number(profile.homeAnnualValue ?? 0);
    const tier = av <= noIncomeRule.maxAVForTopTier ? tiers[0] : lowestTier;
    return profile.residency === 'PR' ? tier.prRate : tier.scRate;
  }
  const tier = tiers.find((t) => pchi <= t.maxPCHI) || lowestTier;
  return profile.residency === 'PR' ? tier.prRate : tier.scRate;
};

/**
 * Dependants' Protection Scheme schedule by Age Last Birthday (ALB).
 */
export const getDPSSchedule = (alb, rules) => {
  if (alb < 21) return { premium: 0, sumAssured: 0 };
  const row = rules.dps.scheduleByALB.find((r) =>
    r.maxALB !== undefined ? alb <= r.maxALB : (alb >= r.min && alb <= r.max)
  );
  return row || { premium: 0, sumAssured: 0 };
};

/**
 * Linearly interpolate between age anchors in premiumsByAge (B11) so intermediate ages
 * (e.g. ANB 37 or 55) never jump abruptly to the next milestone.
 */
export const getInterpolatedAgePremium = (plan, anb) => {
  const pba = plan?.premiumsByAge || {};
  const adq = plan?.ageDataQuality || {};
  const exactKey = String(anb);

  if (exactKey in pba && pba[exactKey] !== null && pba[exactKey] !== undefined) {
    const q = adq[exactKey] || (plan.isEstimate ? 'estimate' : 'published');
    return { value: pba[exactKey], quality: q, interpolated: false };
  }

  const numericKeys = Object.keys(pba)
    .map((k) => Number(k))
    .filter((k) => Number.isFinite(k) && pba[String(k)] !== null && pba[String(k)] !== undefined)
    .sort((a, b) => a - b);

  if (numericKeys.length === 0) {
    if (plan?.annualPremium !== null && plan?.annualPremium !== undefined) {
      return { value: plan.annualPremium, quality: plan.isEstimate ? 'estimate' : 'published', interpolated: false };
    }
    return { value: null, quality: 'not_found', interpolated: false };
  }

  if (anb <= numericKeys[0]) {
    const k0 = String(numericKeys[0]);
    const q0 = adq[k0] || (plan.isEstimate ? 'estimate' : 'published');
    return { value: pba[k0], quality: q0, interpolated: anb < numericKeys[0] };
  }

  const lastKey = numericKeys[numericKeys.length - 1];
  if (anb >= lastKey) {
    const kLast = String(lastKey);
    const qLast = adq[kLast] || (plan.isEstimate ? 'estimate' : 'published');
    return { value: pba[kLast], quality: anb > lastKey && pba[kLast] > 0 ? 'estimate' : qLast, interpolated: anb > lastKey };
  }

  // Find bracketing anchors a1 < anb < a2
  let a1 = numericKeys[0];
  let a2 = lastKey;
  for (let i = 0; i < numericKeys.length - 1; i++) {
    if (anb > numericKeys[i] && anb < numericKeys[i + 1]) {
      a1 = numericKeys[i];
      a2 = numericKeys[i + 1];
      break;
    }
  }

  const v1 = pba[String(a1)];
  const v2 = pba[String(a2)];

  // For expiring term/DI/maternity policies (v2 === 0), stay at level v1 up to expiry cutoff (or 0 past mid-band expiry)
  if (v2 === 0 && v1 > 0) {
    // Expiry occurs at a2 (e.g. age 65/70 for Term/DI, age 45/50 for Maternity)
    const expiryCutoff = plan.category === 'Female & Maternity' ? 45 : 65;
    const val = anb <= expiryCutoff ? v1 : 0;
    return { value: val, quality: plan.isEstimate ? 'estimate' : 'published', interpolated: true };
  }

  const ratio = (anb - a1) / (a2 - a1);
  const val = Math.round((v1 + ratio * (v2 - v1)) * 100) / 100;
  const q1 = adq[String(a1)] || (plan.isEstimate ? 'estimate' : 'published');
  const q2 = adq[String(a2)] || (plan.isEstimate ? 'estimate' : 'published');
  const quality = q1 === 'estimate' || q2 === 'estimate' ? 'estimate' : 'published';
  return { value: val, quality, interpolated: true };
};

/**
 * CareShield Life stop age: age 67 OR 10 years after joining, whichever is later (A16, B10).
 */
export const getCareShieldStopAge = (profile, rules) => {
  const baseStop = rules.careShieldLife.payUntilAge ?? 67;
  const joinAge = Number(profile.careShieldJoinAge ?? 30);
  const minYrs = rules.careShieldLife.minPaymentYearsAfterJoining ?? 10;
  return Math.max(baseStop, joinAge + minYrs);
};

/**
 * Compute annual premium split (MediSave, Cash, CPF OA, Single Cash) at any ANB.
 * Rounds each funding bucket ONCE and sums rounded parts so totals never drift by S$1 (B18).
 * Applies smoker & gender loadings transparently to Term, CI, DI, Whole Life (B12, D7).
 */
export const getPlanPremiumAtAge = (plan, anb, profile, rules) => {
  if (!plan) {
    return { total: 0, medisave: 0, cash: 0, cpfOA: 0, singleCash: 0, notFound: false, quality: 'published', interpolated: false, loadingApplied: 1 };
  }

  if (plan.id === 'mshl_base') {
    const gross = getMSHLPremium(anb, rules);
    const sub = getMSHLSubsidyRate(anb, profile, rules);
    const net = Math.round(gross * (1 - sub));
    return { total: net, medisave: net, cash: 0, cpfOA: 0, singleCash: 0, notFound: false, quality: 'published', interpolated: false, loadingApplied: 1, grossMSHL: gross, subsidyRate: sub };
  }

  if (plan.id === 'dps_statutory') {
    const alb = Math.max(16, anb - 1);
    const dps = getDPSSchedule(alb, rules);
    const p = Math.round(dps.premium);
    return { total: p, medisave: 0, cash: 0, cpfOA: p, singleCash: 0, notFound: false, quality: 'published', interpolated: false, loadingApplied: 1 };
  }

  if (plan.id === 'hps_statutory') {
    if (anb > 65) return { total: 0, medisave: 0, cash: 0, cpfOA: 0, singleCash: 0, notFound: false, quality: 'published', interpolated: false, loadingApplied: 1 };
    const loan = Math.max(0, Number(profile.hpsLoanShare ?? 250000) || 0);
    const ratePer10k = profile.gender === 'Male' ? (rules.hps?.estRatePer10kMale || 9.8) : (rules.hps?.estRatePer10kFemale || 8.0);
    const ageFactor = anb <= 35 ? 1.0 : anb <= 45 ? 1.25 : anb <= 55 ? 1.65 : 2.1;
    const est = Math.round((loan / 10000) * ratePer10k * ageFactor);
    return { total: est, medisave: 0, cash: 0, cpfOA: est, singleCash: 0, notFound: false, quality: 'estimate', interpolated: false, loadingApplied: 1 };
  }

  if (plan.id === 'ltc_csl_base') {
    const stopAge = getCareShieldStopAge(profile, rules);
    if (anb > stopAge) {
      return { total: 0, medisave: 0, cash: 0, cpfOA: 0, singleCash: 0, notFound: false, quality: 'published', interpolated: false, loadingApplied: 1 };
    }
    const table = profile.gender === 'Male'
      ? rules.careShieldLife.estimatedMalePremiumByAge
      : rules.careShieldLife.estimatedFemalePremiumByAge;
    const interp = getInterpolatedAgePremium({ premiumsByAge: table, ageDataQuality: {}, isEstimate: true, category: 'Long-Term Care' }, Math.min(anb, 67));
    const val = Math.round(interp.value || 0);
    return { total: val, medisave: val, cash: 0, cpfOA: 0, singleCash: 0, notFound: false, quality: 'estimate', interpolated: interp.interpolated, loadingApplied: 1 };
  }

  const interp = getInterpolatedAgePremium(plan, anb);
  if (interp.value === null || interp.value === undefined) {
    return { total: null, medisave: 0, cash: 0, cpfOA: 0, singleCash: 0, notFound: true, quality: 'not_found', interpolated: false, loadingApplied: 1 };
  }

  // Apply Smoker & Gender loadings on Term, CI, DI, Whole Life (B12, D7)
  let loading = 1.0;
  const smokerMults = rules.tierDefaults?.smokerMultipliers || {};
  const maleMults = rules.tierDefaults?.maleMultipliers || {};
  if (profile.smoker && smokerMults[plan.category]) {
    loading *= smokerMults[plan.category];
  }
  if (profile.gender === 'Male' && maleMults[plan.category]) {
    loading *= maleMults[plan.category];
  }

  const raw = Math.round(interp.value * loading);
  const quality = loading !== 1.0 ? 'estimate' : interp.quality;

  if (plan.paymentMode === 'single_cash') {
    return { total: raw, medisave: 0, cash: 0, cpfOA: 0, singleCash: raw, notFound: false, quality, interpolated: interp.interpolated, loadingApplied: loading };
  }

  if (plan.paymentMode === 'medisave_awl') {
    const awl = getAWL(anb, rules);
    const ms = Math.min(raw, awl);
    const cash = Math.max(0, raw - ms);
    return { total: ms + cash, medisave: ms, cash, cpfOA: 0, singleCash: 0, notFound: false, quality, interpolated: interp.interpolated, loadingApplied: loading };
  }

  if (plan.paymentMode === 'medisave_cap600') {
    const cap = rules.mediSaveAWL.careShieldSupplementCap;
    const ms = Math.min(raw, cap);
    const cash = Math.max(0, raw - ms);
    return { total: ms + cash, medisave: ms, cash, cpfOA: 0, singleCash: 0, notFound: false, quality, interpolated: interp.interpolated, loadingApplied: loading };
  }

  if (plan.paymentMode === 'medisave_full') {
    return { total: raw, medisave: raw, cash: 0, cpfOA: 0, singleCash: 0, notFound: false, quality, interpolated: interp.interpolated, loadingApplied: loading };
  }

  return { total: raw, medisave: 0, cash: raw, cpfOA: 0, singleCash: 0, notFound: false, quality, interpolated: interp.interpolated, loadingApplied: loading };
};

/**
 * Exact year-by-year lifetime projection from startAnb to endAge (B4, D4, D5).
 * Sums EVERY single integer policy year, applies optional medical inflation to medical plans,
 * and tracks CPF MediSave balance sustainability through endAge.
 */
export const computeYearByYearLifetime = (planIds, planById, startAnb, endAge, profile, rules, inflationPct = 0) => {
  const years = [];
  let cumTotal = 0;
  let cumCash = 0;
  let cumMediSave = 0;
  let msvBalance = Number(profile.mediSaveBalance ?? 45000);
  let msvDepletionAge = null;

  const contribRate = rules.tierDefaults?.mediSaveAnnualContributionEstRate ?? 0.08;
  const interestRate = rules.tierDefaults?.mediSaveInterestRate ?? 0.04;
  const bhs = rules.tierDefaults?.bhs2026 ?? 79000;
  const annualWageCapped = Math.min(Number(profile.annualIncome || 0), 102000);

  for (let age = startAnb; age <= endAge; age++) {
    const yrsElapsed = age - startAnb;
    const medInfl = inflationPct > 0 ? Math.pow(1 + inflationPct / 100, yrsElapsed) : 1;

    let yrTotal = 0;
    let yrCash = 0;
    let yrMSV = 0;
    let yrOA = 0;
    let anyEst = false;

    for (const id of planIds) {
      const p = planById[id];
      if (!p) continue;
      const calc = getPlanPremiumAtAge(p, age, profile, rules);
      if (calc.quality === 'estimate') anyEst = true;

      const isMedical = p.category === 'Hospitalisation (IP)' || p.category === 'IP Rider (Post-1 Apr 2026)';
      if (isMedical && medInfl !== 1) {
        const inflatedRaw = Math.round((calc.medisave + calc.cash) * medInfl);
        if (p.id === 'mshl_base') {
          yrMSV += inflatedRaw;
          yrTotal += inflatedRaw;
        } else if (p.paymentMode === 'medisave_awl') {
          const awl = getAWL(age, rules);
          const ms = Math.min(inflatedRaw, awl);
          const ca = Math.max(0, inflatedRaw - ms);
          yrMSV += ms;
          yrCash += ca;
          yrTotal += ms + ca;
        } else {
          yrCash += inflatedRaw;
          yrTotal += inflatedRaw;
        }
      } else {
        yrMSV += calc.medisave;
        yrCash += calc.cash;
        yrOA += calc.cpfOA;
        yrTotal += calc.medisave + calc.cash + calc.cpfOA;
      }
    }

    cumTotal += yrTotal;
    cumCash += yrCash;
    cumMediSave += yrMSV;

    // MediSave balance evolution (working contributions up to age 65, 4% p.a. interest, BHS cap)
    const workingContrib = age <= 65 ? Math.round(annualWageCapped * contribRate) : 0;
    msvBalance = Math.min(bhs * Math.pow(1.03, Math.min(yrsElapsed, 15)), Math.round(msvBalance * (1 + interestRate) + workingContrib)) - yrMSV;
    if (msvBalance < 0 && msvDepletionAge === null) {
      msvDepletionAge = age;
    }

    years.push({
      age,
      annualTotal: yrTotal,
      annualCash: yrCash,
      annualMediSave: yrMSV,
      annualCpfOA: yrOA,
      cumulativeTotal: cumTotal,
      cumulativeCash: cumCash,
      cumulativeMediSave: cumMediSave,
      mediSaveBalanceEnd: Math.round(msvBalance),
      isEstimate: anyEst
    });
  }

  return {
    years,
    totalCumulative: cumTotal,
    totalCash: cumCash,
    totalMediSave: cumMediSave,
    mediSaveDepletionAge: msvDepletionAge,
    endingMediSaveBalance: years.length ? years[years.length - 1].mediSaveBalanceEnd : msvBalance
  };
};

/**
 * Describe whether an entry-level (Standard B1 / Public A) IP's private premium fits within the
 * MediSave AWL at this ANB, computed from actual plan premiums rather than asserted.
 */
export const describeEntryIpMediSaveFit = (anb, profile, rules, planById) => {
  const candidates = Object.values(planById || {})
    .filter((p) => p.category === 'Hospitalisation (IP)' && !p.isStatutory && ['Standard B1', 'Public A'].includes(p.wardTier))
    .map((p) => getPlanPremiumAtAge(p, anb, profile, rules))
    .filter((c) => !c.notFound && c.total > 0);
  if (candidates.length === 0) return '';
  const cheapestCash = Math.min(...candidates.map((c) => c.cash));
  return cheapestCash === 0
    ? `At age ${profile.age}, at least one Standard B1 / Class A IP is fully MediSave-payable (within the ${fmtSGD(getAWL(anb, rules))} AWL).`
    : `At age ${profile.age}, even the cheapest Standard B1 / Class A IP needs about ${fmtSGD(cheapestCash)}/yr cash above the ${fmtSGD(getAWL(anb, rules))} MediSave AWL.`;
};

/**
 * Evaluate Portfolio Financials, Adequacy Ratios & Anatomical Coverage (B1, B2, B18, B20, C5).
 * Enforces ONE unified benchmark threshold (BENCHMARK_MET = 1.0) across score, regions & alerts.
 */
export const evaluatePortfolio = (selectedPlans, portfolio, profile, rules, planById) => {
  const anb = Number(profile.age) + 1;
  const alb = Number(profile.age);

  let cash = 0;
  let medisave = 0;
  let cpfOA = 0;
  let singleCash = 0;
  let notFoundPlans = [];
  let estimatePlans = [];

  const breakdown = selectedPlans.map((p) => {
    const calc = getPlanPremiumAtAge(p, anb, profile, rules);
    if (calc.notFound) notFoundPlans.push(p.planName);
    if (calc.quality === 'estimate') estimatePlans.push(p.planName);
    cash += calc.cash;
    medisave += calc.medisave;
    cpfOA += calc.cpfOA;
    singleCash += calc.singleCash;
    return { plan: p, ...calc };
  });

  // B18: Every bucket is already integer-rounded; sum rounded buckets directly!
  const recurringTotal = cash + medisave + cpfOA;

  const ipPlan = portfolio.ip && portfolio.ip !== 'none' ? planById[portfolio.ip] : null;
  const riderPlan = portfolio.rider && portfolio.rider !== 'none' ? planById[portfolio.rider] : null;
  const ciPlan = portfolio.ci && portfolio.ci !== 'none' ? planById[portfolio.ci] : null;
  const termPlan = portfolio.term && portfolio.term !== 'none' ? planById[portfolio.term] : null;
  const wlPlan = portfolio.wholeLife && portfolio.wholeLife !== 'none' ? planById[portfolio.wholeLife] : null;
  const diPlan = portfolio.di && portfolio.di !== 'none' ? planById[portfolio.di] : null;
  const ltcSuppPlan = portfolio.ltcSupp && portfolio.ltcSupp !== 'none' ? planById[portfolio.ltcSupp] : null;
  const paPlan = portfolio.pa && portfolio.pa !== 'none' ? planById[portfolio.pa] : null;
  const femalePlan = portfolio.female && portfolio.female !== 'none' ? planById[portfolio.female] : null;

  const dpsSA = profile.hasDPS ? getDPSSchedule(alb, rules).sumAssured : 0;
  const hpsSA = profile.hasHPS ? Number(profile.hpsLoanShare || 0) : 0;
  const employerTermSA = profile.hasEmployerTermCI ? Number(profile.employerTermAmount || 0) : 0;
  const totalDeathTPD = dpsSA + hpsSA + (termPlan?.sumAssuredNumeric || 0) + (wlPlan?.sumAssuredNumeric || 0);
  const totalCI = ciPlan?.sumAssuredNumeric || 0;
  const hospitalLimit = ipPlan ? (ipPlan.sumAssuredNumeric || 0) : (profile.hasMediShieldLife ? rules.mediShieldLife.annualLimit : 0);
  const monthlyDI = diPlan?.monthlyBenefit || 0;
  const monthlyLTC = (profile.hasCareShieldLife ? rules.careShieldLife.baseMonthlyPayout2026 : 0)
    + (ltcSuppPlan
      ? (ltcSuppPlan.id === 'ltc_income_cspro'
        ? Math.max(0, (ltcSuppPlan.monthlyBenefit || 0) - rules.careShieldLife.baseMonthlyPayout2026)
        : (ltcSuppPlan.monthlyBenefit || 0))
      : 0);
  const totalPA = paPlan?.sumAssuredNumeric || 0;

  const annualIncome = Math.max(0, Number(profile.annualIncome || 0));
  const monthlyIncome = annualIncome / 12;
  const liaDeathTarget = profile.dependants === 'none' ? 0 : Math.round(annualIncome * rules.liaBenchmarks.mortalityMultiple);
  const liaDeathTargetMax = profile.dependants === 'none' ? 0 : Math.round(annualIncome * (rules.liaBenchmarks.mortalityMultipleMax || 10));
  const liaCITarget = Math.round(annualIncome * rules.liaBenchmarks.ciMultiple);
  const diTargetMonthly = Math.round(monthlyIncome * (rules.liaBenchmarks.diTargetPctIncome || 0.75));

  // B1 & B2: Exact adequacy ratios & actual income multiples
  const ciAdequacy = liaCITarget > 0 ? totalCI / liaCITarget : 1;
  const deathAdequacy = liaDeathTarget > 0 ? totalDeathTPD / liaDeathTarget : 1;
  const diAdequacy = diTargetMonthly > 0 ? monthlyDI / diTargetMonthly : 1;
  const ciMultipleActual = annualIncome > 0 ? totalCI / annualIncome : 0;
  const deathMultipleActual = annualIncome > 0 ? totalDeathTPD / annualIncome : 0;
  const diPctIncomeActual = monthlyIncome > 0 ? (monthlyDI / monthlyIncome) * 100 : 0;

  const cashPctIncome = annualIncome > 0 ? (cash / annualIncome) * 100 : 0;
  const totalPctIncome = annualIncome > 0 ? (recurringTotal / annualIncome) * 100 : 0;
  const annualBudget = Number(profile.monthlyBudget || 0) * 12;

  const financials = {
    breakdown, cash, medisave, cpfOA, singleCash, recurringTotal,
    notFoundPlans, estimateCount: estimatePlans.length, estimatePlans, totalPlanCount: selectedPlans.length,
    ipPlan, riderPlan, ciPlan, termPlan, wlPlan, diPlan, ltcSuppPlan, paPlan, femalePlan,
    dpsSA, hpsSA, totalDeathTPD, employerTermSA, totalCI, hospitalLimit, monthlyDI, monthlyLTC, totalPA,
    liaDeathTarget, liaDeathTargetMax, liaCITarget, diTargetMonthly,
    ciAdequacy, deathAdequacy, diAdequacy, ciMultipleActual, deathMultipleActual, diPctIncomeActual,
    cashPctIncome, totalPctIncome, annualBudget
  };

  // Evaluate all 9 anatomical regions using explicit fields (B20) + adequacy caps (B1, B2)
  const hasMSHL = Boolean(profile.hasMediShieldLife);
  const hasIP = Boolean(ipPlan && !ipPlan.isStatutory);
  const hasAnyHosp = hasMSHL || hasIP;
  const hasRider = Boolean(riderPlan);
  const hasEarlyCI = Boolean(ciPlan && (ciPlan.ciType === 'early' || ciPlan.ciType === 'multipay'));
  const hasAnyCI = Boolean(ciPlan);
  const hasDI = Boolean(diPlan);
  const hasPA = Boolean(paPlan);
  const hasLTC = Boolean(profile.hasCareShieldLife);
  const hasLTCSupp = Boolean(ltcSuppPlan);
  const hasMaternity = Boolean(femalePlan && femalePlan.femaleType === 'maternity');
  const hasFemaleCancer = Boolean(femalePlan && femalePlan.femaleType === 'female_cancer');
  const planningKids = profile.dependants === 'planning_children' && profile.gender === 'Female';

  const wardMatches = !hasIP ? false : (
    profile.wardPreference === 'Private' ? ipPlan.wardTier === 'Private' :
    profile.wardPreference === 'Public A' ? (ipPlan.wardTier === 'Private' || ipPlan.wardTier === 'Public A') :
    true
  );

  // Adequacy helper: cannot be 'covered' if required adequacy ratio < BENCHMARK_MET (1.0)
  const capByAdequacy = (baseLevel, ratio) => {
    if (baseLevel === 'gap') return 'gap';
    if (ratio < BENCHMARK_CRITICAL_GAP) return 'gap';
    if (ratio < BENCHMARK_MET) return 'partial';
    return baseLevel;
  };

  const ipPayLabel = hasIP
    ? `${hasMSHL ? 'MediShield Life + ' : ''}${ipPlan.planName} (${ipPlan.sumAssuredDisplay})${hasRider ? ' + ' + riderPlan.planName : ' (No Rider — 10% co-insurance uncapped)'}`
    : hasMSHL
    ? `MediShield Life Base Only (S$200k/yr, B2/C pegged — ${profile.residency === 'PR' ? 'PR B2/C pro-rated 50% ward / 60% surgical; ' : ''}heavy pro-ration in B1/A/Private)`
    : null;

  const initHospPays = () => (ipPayLabel ? [ipPayLabel] : []);
  const addNoHospGap = (gaps) => {
    if (!hasAnyHosp) gaps.unshift('CRITICAL: No hospitalisation cover active (MediShield Life toggled OFF & no IP selected).');
    else if (!hasIP && hasMSHL) gaps.push('MediShield Life base only — heavy pro-ration on Public B1/A and Private hospital bills.');
    if (profile.hasPreExisting && hasIP) {
      gaps.push('Pre-existing condition flagged: private IP add-on may apply exclusions or moratorium (MediShield Life base remains universal fallback).');
    }
  };

  const ciShortfallMsg = hasAnyCI && ciAdequacy < BENCHMARK_MET
    ? `CI adequacy shortfall: ${fmtSGD(totalCI)} (${fmtMultiple(ciMultipleActual)} income) vs LIA ${rules.liaBenchmarks.ciMultiple}× benchmark (${fmtSGD(liaCITarget)}).`
    : null;

  const makeRegion = (id, level, headline, payingPolicies, gaps, adequacyRatio = 1) => ({
    id, level, headline, payingPolicies, gaps, adequacyRatio
  });

  const regionStatuses = {};

  // 1. Brain
  {
    const pays = initHospPays();
    const gaps = [];
    addNoHospGap(gaps);
    if (hasAnyCI) pays.push(`${ciPlan.planName} (${ciPlan.sumAssuredDisplay})`);
    else gaps.push('No Critical Illness lump sum for stroke / brain tumour recovery.');
    if (ciShortfallMsg) gaps.push(ciShortfallMsg);
    if (hasDI) pays.push(`${diPlan.planName} (${fmtSGD(diPlan.monthlyBenefit)}/mth — ${Math.round(diPctIncomeActual)}% of salary)`);
    else gaps.push('No Disability Income if neurological deficit prevents working.');
    if (hasDI && diAdequacy < BENCHMARK_MET) gaps.push(`DI (${fmtSGD(monthlyDI)}/mth) is below 75% salary target (${fmtSGD(diTargetMonthly)}/mth).`);
    if (hasLTC || hasLTCSupp) pays.push(`${hasLTC ? `CareShield Life (${fmtSGD(rules.careShieldLife.baseMonthlyPayout2026)}/mth)` : ''}${hasLTC && hasLTCSupp ? ' + ' : ''}${hasLTCSupp ? ltcSuppPlan.planName : ''}`);
    if (hasIP && !hasRider) gaps.push('Without an IP rider, neurosurgery co-insurance (10%) has no cap.');
    const rawLevel = (hasIP && wardMatches && hasEarlyCI && (hasDI || hasLTCSupp)) ? 'covered' : (hasAnyHosp || hasAnyCI) ? 'partial' : 'gap';
    // Income/ADL backup may come from DI or an LTC supplement (see rawLevel); only cap by DI adequacy when DI is the backup.
    const incomeBackupAdequacy = hasDI ? diAdequacy : hasLTCSupp ? 1 : 0.6;
    const level = capByAdequacy(rawLevel, Math.min(ciAdequacy, incomeBackupAdequacy));
    regionStatuses.brain = makeRegion('brain', level,
      level === 'covered' ? 'Acute neurosurgery, full CI target & income/ADL backup active' :
      level === 'partial' ? 'Partial cover — CI/DI adequacy shortfall or missing rider/ward match' :
      'Uninsured or severe adequacy gap — review IP, CI & DI',
      pays, gaps, ciAdequacy);
  }

  // 2. Eyes & Ears
  {
    const pays = initHospPays();
    const gaps = [];
    addNoHospGap(gaps);
    if (hasAnyCI) pays.push(`${ciPlan.planName} (Total blindness & deafness)`);
    else gaps.push('No CI payout for illness-induced blindness or deafness.');
    if (ciShortfallMsg) gaps.push(ciShortfallMsg);
    if (hasPA) pays.push(`${paPlan.planName} (Accidental eye/ear trauma & outpatient A&E)`);
    else gaps.push('No Personal Accident cover for outpatient accidental eye/ear injuries.');
    if (totalDeathTPD > 0) pays.push(`TPD Cover (${fmtSGD(totalDeathTPD)} — bilateral loss of sight)`);
    const rawLevel = (hasIP && hasAnyCI && hasPA) ? 'covered' : (hasAnyHosp || hasPA || totalDeathTPD > 0) ? 'partial' : 'gap';
    const level = capByAdequacy(rawLevel, ciAdequacy);
    regionStatuses.eyes_ears = makeRegion('eyes_ears', level,
      level === 'covered' ? 'Inpatient surgery, full CI sensory cover, TPD & PA trauma active' :
      level === 'partial' ? 'CI adequacy shortfall or outpatient PA gap remains' :
      'Uninsured gap — enable base cover, PA or CI',
      pays, gaps, ciAdequacy);
  }

  // 3. Heart
  {
    const pays = initHospPays();
    const gaps = [];
    addNoHospGap(gaps);
    if (hasEarlyCI) pays.push(`${ciPlan.planName} (Heart attack, CABG & Early angioplasty)`);
    else if (hasAnyCI) {
      pays.push(`${ciPlan.planName} (Severe heart attack / CABG only)`);
      gaps.push('Major-CI-only excludes early coronary angioplasty & minor cardiac events.');
    } else gaps.push('No Critical Illness lump sum for heart attack / bypass recovery.');
    if (ciShortfallMsg) gaps.push(ciShortfallMsg);
    if (hasIP && !hasRider) gaps.push('Private cardiac surgery (S$50k–S$120k) faces uncapped 10% co-insurance without a rider.');
    const rawLevel = (hasIP && wardMatches && hasRider && hasEarlyCI) ? 'covered' : (hasAnyHosp || hasAnyCI) ? 'partial' : 'gap';
    const level = capByAdequacy(rawLevel, ciAdequacy);
    regionStatuses.heart = makeRegion('heart', level,
      level === 'covered' ? 'Cardiac bills capped + full Early/Major CI benchmark active' :
      level === 'partial' ? 'CI sum assured below 4× target, or missing Early CI / ward match / rider' :
      'Uninsured or severe gap — no hospital or adequate CI cardiac cover',
      pays, gaps, ciAdequacy);
  }

  // 4. Lungs
  {
    const pays = initHospPays();
    const gaps = [];
    addNoHospGap(gaps);
    if (hasAnyCI) pays.push(`${ciPlan.planName} (Lung cancer & end-stage lung disease)`);
    else gaps.push('No CI lump sum for lung cancer / respiratory failure.');
    if (ciShortfallMsg) gaps.push(ciShortfallMsg);
    if (hasAnyHosp && !hasRider) gaps.push('Non-CDL targeted lung cancer immunotherapies are NOT covered on MediShield Life or base IP without a rider.');
    if (profile.smoker) gaps.push('Smoker status applies significant CI/Term loadings (estimated +50–65%) — obtain binding underwriting quote.');
    const rawLevel = (hasIP && wardMatches && hasRider && hasAnyCI && !profile.smoker) ? 'covered' : (hasAnyHosp || hasAnyCI) ? 'partial' : 'gap';
    const level = capByAdequacy(rawLevel, ciAdequacy);
    regionStatuses.lungs = makeRegion('lungs', level,
      level === 'covered' ? 'Hospital, 5× CDL + rider Non-CDL & full CI benchmark active' :
      level === 'partial' ? 'CI shortfall, Non-CDL drug exposure, or smoker underwriting review' :
      'Uninsured gap — no hospital or adequate CI respiratory cover',
      pays, gaps, ciAdequacy);
  }

  // 5. Breast & Reproductive Organs
  {
    const pays = [];
    const gaps = [];
    if (hasIP) pays.push(`${hasMSHL ? 'MediShield Life + ' : ''}${ipPlan.planName} (Inpatient female cancers, CDL & pregnancy complications AFTER 10–12mth wait)`);
    else if (hasMSHL) {
      pays.push('MediShield Life Base Only (1× CDL, B2/C pegged)');
      gaps.push('MediShield Life alone has 1× CDL limits and heavy PR pro-ration on higher wards.');
    } else {
      gaps.push('CRITICAL: No hospitalisation cover active (MediShield Life OFF & no IP).');
    }
    if (profile.hasPreExisting && hasIP) {
      gaps.push('Pre-existing condition flagged: prior breast/gynae lumps or anomalies will be excluded on new private IP/CI policies.');
    }
    if (hasEarlyCI) pays.push(`${ciPlan.planName} (Breast/cervical/ovarian cancer incl. Early Stage 0 CIS)`);
    else if (hasAnyCI) {
      pays.push(`${ciPlan.planName} (Invasive female cancer ONLY)`);
      gaps.push('CRITICAL: Major-CI-only EXCLUDES Stage 0 Carcinoma-in-Situ (CIS) breast/cervical cancer.');
    } else gaps.push('CRITICAL: No Critical Illness lump sum for breast/reproductive cancers.');
    if (ciShortfallMsg) gaps.push(ciShortfallMsg);
    if (hasFemaleCancer) pays.push(`${femalePlan.planName} (Targeted female cancer/surgery benefit)`);
    if (hasMaternity) pays.push(`${femalePlan.planName} (Lump sum for pregnancy complications & newborn congenital cover — buy Weeks 13–36)`);
    else if (planningKids) gaps.push(`Planning children in ${profile.yearsToChildren} yr(s): Add a standalone Maternity plan (Weeks 13–36) for pregnancy complications & guaranteed newborn insurability.`);
    if (hasAnyHosp && !hasRider) gaps.push('No IP rider for Non-CDL breast/ovarian cancer therapies.');

    if (profile.gender === 'Male') {
      const rawLevel = (hasIP && hasAnyCI) ? 'covered' : (hasAnyHosp || hasAnyCI) ? 'partial' : 'gap';
      regionStatuses.breast_repro = makeRegion('breast_repro', capByAdequacy(rawLevel, ciAdequacy),
        'Profile set to Male — maternity N/A; reproductive cancer via IP + CI', pays, hasAnyHosp ? (ciShortfallMsg ? [ciShortfallMsg] : []) : gaps, ciAdequacy);
    } else {
      const coveredOk = hasIP && wardMatches && hasEarlyCI && (!planningKids || hasMaternity) && hasRider;
      const rawLevel = coveredOk ? 'covered' : (hasAnyHosp && (hasEarlyCI || hasMaternity || hasFemaleCancer || hasAnyCI)) ? 'partial' : 'gap';
      const level = capByAdequacy(rawLevel, ciAdequacy);
      regionStatuses.breast_repro = makeRegion('breast_repro', level,
        level === 'covered' ? 'Early female cancers (CIS), full CI benchmark, CDL & maternity mapped' :
        level === 'partial' ? 'Partial female cover — review CI sum assured, CIS stage, Non-CDL rider or maternity' :
        'High-priority gap — missing hospital, Early CI adequacy, or maternity protection',
        pays, gaps, ciAdequacy);
    }
  }

  // 6. Kidneys & Liver
  {
    const pays = initHospPays();
    const gaps = [];
    addNoHospGap(gaps);
    if (hasAnyCI) pays.push(`${ciPlan.planName} (Kidney failure / dialysis & end-stage liver failure)`);
    else gaps.push('No CI lump sum to replace income during chronic dialysis or liver failure.');
    if (ciShortfallMsg) gaps.push(ciShortfallMsg);
    if (hasDI) pays.push(`${diPlan.planName} (${fmtSGD(diPlan.monthlyBenefit)}/mth salary replacement)`);
    const rawLevel = (hasIP && wardMatches && hasAnyCI) ? 'covered' : (hasAnyHosp || hasAnyCI) ? 'partial' : 'gap';
    const level = capByAdequacy(rawLevel, ciAdequacy);
    regionStatuses.kidneys_liver = makeRegion('kidneys_liver', level,
      level === 'covered' ? 'Dialysis/transplant bills & full CI benchmark active' :
      level === 'partial' ? 'Partial cover — CI sum assured below target or missing ward-matched IP' :
      'Uninsured gap — no hospital or adequate CI renal/liver cover',
      pays, gaps, ciAdequacy);
  }

  // 7. Bones & Limbs
  {
    const pays = initHospPays();
    const gaps = [];
    addNoHospGap(gaps);
    if (hasPA) pays.push(`${paPlan.planName} (Outpatient fractures, X-rays, physiotherapy & TCM)`);
    else gaps.push('No Personal Accident plan — outpatient fractures, A&E, sprains & TCM are NOT covered by IP.');
    if (hasDI) pays.push(`${diPlan.planName} (${fmtSGD(diPlan.monthlyBenefit)}/mth if fracture/paralysis prevents working)`);
    else gaps.push('No Disability Income for multi-month recovery from severe fracture/spine injury.');
    if (hasDI && diAdequacy < BENCHMARK_MET) gaps.push(`DI (${fmtSGD(monthlyDI)}/mth) is below 75% income benchmark (${fmtSGD(diTargetMonthly)}/mth).`);
    if (totalDeathTPD > 0) pays.push(`TPD Cover (${fmtSGD(totalDeathTPD)} — permanent paralysis / loss of limbs${hpsSA > 0 ? ', incl. HDB HPS' : ''})`);
    if (hasLTC || hasLTCSupp) pays.push(`${hasLTC ? 'CareShield Life' : ''}${hasLTC && hasLTCSupp ? ' + ' : ''}${hasLTCSupp ? 'CareShield Supplement' : ''} (Mobility / Transferring ADLs)`);
    const rawLevel = (hasIP && hasPA && hasDI && diAdequacy >= BENCHMARK_MET) ? 'covered' : (hasAnyHosp || hasPA || totalDeathTPD > 0) ? 'partial' : 'gap';
    regionStatuses.bones_limbs = makeRegion('bones_limbs', rawLevel,
      rawLevel === 'covered' ? 'Outpatient fractures (PA), surgery (IP), full DI & TPD covered' :
      rawLevel === 'partial' ? 'Outpatient fracture (PA) or DI adequacy shortfall' :
      'Uninsured gap — no hospital, PA or TPD cover',
      pays, gaps, diAdequacy);
  }

  // 8. Skin & Burns
  {
    const pays = initHospPays();
    const gaps = [];
    addNoHospGap(gaps);
    if (hasPA) pays.push(`${paPlan.planName} (Accidental burns, scalds & outpatient wound care)`);
    else gaps.push('No PA cover for minor/moderate accidental burns & outpatient burn dressings.');
    if (hasAnyCI) pays.push(`${ciPlan.planName} (Major 3rd-degree burns >=20% BSA & invasive melanoma)`);
    else gaps.push('No CI cover for major 3rd-degree burns or melanoma.');
    if (ciShortfallMsg) gaps.push(ciShortfallMsg);
    const rawLevel = (hasIP && hasPA && hasAnyCI) ? 'covered' : (hasAnyHosp || hasPA || hasAnyCI) ? 'partial' : 'gap';
    const level = capByAdequacy(rawLevel, ciAdequacy);
    regionStatuses.skin = makeRegion('skin', level,
      level === 'covered' ? 'Major burns (IP + full CI) & accidental scalds/burns (PA) covered' :
      level === 'partial' ? 'Partial — CI shortfall or missing PA outpatient burn cover' :
      'Uninsured gap — no hospital, PA or CI burn cover',
      pays, gaps, ciAdequacy);
  }

  // 9. Whole Body
  {
    const pays = initHospPays();
    const gaps = [];
    addNoHospGap(gaps);
    if (profile.hasEmployerHosp) pays.push(`Employer Group Hospitalisation (${fmtSGD(profile.employerHospLimit)} — Tier 1 first payer, non-portable)`);
    if (totalDeathTPD > 0) {
      const parts = [];
      if (dpsSA > 0) parts.push('DPS');
      if (hpsSA > 0) parts.push('HPS HDB');
      if (termPlan) parts.push('Term');
      if (wlPlan) parts.push('Whole Life');
      pays.push(`Death / TPD: ${fmtSGD(totalDeathTPD)} = ${fmtMultiple(deathMultipleActual)} income (${parts.join(' + ')})`);
    }
    if (profile.hasEmployerTermCI) pays.push(`Employer Group Term/CI: ${fmtSGD(profile.employerTermAmount)} (terminates on job exit)`);
    if (hasDI) pays.push(`Disability Income: ${fmtSGD(diPlan.monthlyBenefit)}/mth (${Math.round(diPctIncomeActual)}% of salary)`);
    else gaps.push('No Disability Income (salary protection if unable to work due to non-CI illness or injury).');
    if (hasLTC || hasLTCSupp) pays.push(`Long-Term Care: ${fmtSGD(monthlyLTC)}/mth (${hasLTC && hasLTCSupp ? 'CareShield Life + Supplement' : hasLTC ? 'CareShield Life 3/6 ADLs only' : 'Supplement only'})`);
    else gaps.push('CareShield Life is OFF & no LTC supplement selected — zero long-term ADL cover.');
    if (hasLTC && !hasLTCSupp) gaps.push('CareShield Life alone pays S$689/mth at 3/6 ADLs — consider a MediSave-funded supplement (up to S$600/yr).');
    if (hasIP && !wardMatches) gaps.push(`Selected IP tier (${ipPlan.wardTier}) does not match preferred ward (${profile.wardPreference}).`);
    // B2: Unified BENCHMARK_MET = 1.0 check with actual multiple!
    if (liaDeathTarget > 0 && deathAdequacy < BENCHMARK_MET) {
      gaps.push(`Death/TPD shortfall: ${fmtSGD(totalDeathTPD)} = ${fmtMultiple(deathMultipleActual)} income vs LIA 9–10× benchmark (${fmtSGD(liaDeathTarget)}–${fmtSGD(liaDeathTargetMax)}, met by savings + insurance).`);
    }
    if (ciShortfallMsg) gaps.push(ciShortfallMsg);
    if (hasDI && diAdequacy < BENCHMARK_MET) gaps.push(`DI shortfall: ${fmtSGD(monthlyDI)}/mth (${Math.round(diPctIncomeActual)}%) vs 75% target (${fmtSGD(diTargetMonthly)}/mth).`);

    const allBenchmarksMet = (liaDeathTarget === 0 || deathAdequacy >= BENCHMARK_MET)
      && ciAdequacy >= BENCHMARK_MET
      && diAdequacy >= BENCHMARK_MET;
    const level = (hasIP && wardMatches && hasRider && hasDI && (hasLTC || hasLTCSupp) && allBenchmarksMet)
      ? 'covered'
      : (hasAnyHosp || hasLTC || totalDeathTPD > 0) ? 'partial' : 'gap';
    regionStatuses.whole_body = makeRegion('whole_body', level,
      level === 'covered' ? 'Hospital, income, LTC, CI & dependant benchmarks all met' :
      level === 'partial' ? 'Adequacy shortfalls or systemic gaps remain — inspect list below' :
      'Critical gap — enable SG/PR statutory base schemes & core private plans',
      pays, gaps, Math.min(deathAdequacy, ciAdequacy, diAdequacy));
  }

  // Coverage score & shortfall count (B1, B2, C5)
  const regionVals = Object.values(regionStatuses);
  const rawPts = regionVals.reduce((acc, r) => acc + (r.level === 'covered' ? 1 : r.level === 'partial' ? 0.55 : 0), 0);
  const coverageScore = Math.round((rawPts / regionVals.length) * 100);

  // Portfolio Alerts — unified BENCHMARK_MET = 1.0 (B2)
  const alerts = [];
  if (profile.hasPreExisting) {
    alerts.push({
      tone: 'amber',
      title: 'Pre-Existing Conditions Active',
      text: 'New private IP, CI, Term, DI and Maternity applications will apply exclusions, loadings, or declinatures for pre-existing conditions. Universal MediShield Life & CareShield Life still cover you (with possible 30% MSHL loading for 10 yrs on serious conditions).'
    });
  }
  if (!profile.hasMediShieldLife && ipPlan && !ipPlan.isStatutory) {
    alerts.push({
      tone: 'blue',
      title: 'MediShield Life Toggled OFF With Active IP',
      text: 'For Singapore Citizens & PRs, Integrated Shield Plans always sit ON TOP of MediShield Life. Keep MediShield Life ON for accurate statutory + IP totals, or OFF only to isolate private add-on cost.'
    });
  }
  if (profile.age >= 47 && profile.hasCareShieldLife) {
    alerts.push({
      tone: 'blue',
      title: 'Pre-1980 Birth Cohort (ElderShield / Optional CareShield Life)',
      text: rules.careShieldLife.elderShieldNote
    });
  }
  if (profile.riderCohort === 'legacy_transition_2028' && riderPlan) {
    alerts.push({
      tone: 'amber',
      title: 'Mandatory 1 Apr 2028 Legacy Rider Transition',
      text: 'Riders bought between 27 Nov 2025 and 31 Mar 2026 must transition to a MOH-compliant rider (no minimum IP deductible cover; >=S$6,000 panel co-pay cap) at your first policy renewal on or after 1 Apr 2028.'
    });
  }
  if (profile.hasHPS && termPlan && (termPlan.sumAssuredNumeric || 0) >= Number(profile.hpsLoanShare || 0)) {
    alerts.push({
      tone: 'blue',
      title: 'CPF HPS Exemption Eligible',
      text: `Your private Term Life (${fmtSGD(termPlan.sumAssuredNumeric)}) covers Death, TI & TPD >= your ${fmtSGD(profile.hpsLoanShare)} HDB loan share. Apply via your insurer for an HPS exemption to avoid paying duplicate CPF OA HPS premiums.`
    });
  }
  if (!ipPlan || ipPlan.isStatutory) {
    const mediSaveNote = describeEntryIpMediSaveFit(anb, profile, rules, planById);
    const scPro = rules.mediShieldLife.proRationFactors;
    const pct = (v) => `${Math.round((v ?? 0) * 100)}%`;
    alerts.push({
      tone: 'rose',
      title: `${profile.residency} Exposure Without an Integrated Shield Plan`,
      text: profile.residency === 'PR'
        ? `PRs face lower B2/C hospital subsidies (${Math.round(getB2CSubsidyRate(profile, rules) * 100)}% vs ${Math.round(getB2CSubsidyRate({ ...profile, residency: 'SC' }, rules) * 100)}% SC) AND MediShield Life pro-rates even PR B2/C bills to ${pct(scPro.ward.PR['Public B2'])} ward / ${pct(scPro.surgical.PR['Public B2'])} surgical. ${mediSaveNote}`
        : `MediShield Life pro-rates Class B1 to ${pct(scPro.ward.SC['Public B1'])} ward / ${pct(scPro.surgical.SC['Public B1'])} surgical, Class A to ${pct(scPro.ward.SC['Public A'])} / ${pct(scPro.surgical.SC['Public A'])}, and Private to ${pct(scPro.ward.SC.Private)} / ${pct(scPro.surgical.SC.Private)}. ${mediSaveNote}`
    });
  }
  if (termPlan && wlPlan) {
    alerts.push({
      tone: 'amber',
      title: 'Overlap: Both Term & Whole Life Selected',
      text: 'You selected both Term Life and Whole Life. Most Buy-Term-and-Invest-the-Rest (BTIR) portfolios use Term Life + DPS only (Whole Life is shown for comparison).'
    });
  }
  if (ciPlan && femalePlan && femalePlan.femaleType === 'female_cancer') {
    alerts.push({
      tone: 'amber',
      title: 'Potential Overlap: Early CI + Standalone Female Cancer',
      text: 'Comprehensive Early/Multi-Pay CI already covers breast, cervical & ovarian cancers (including Stage 0 CIS). Verify exact CIS payout % before paying twice.'
    });
  }
  if (profile.hasEmployerHosp) {
    alerts.push({
      tone: 'blue',
      title: 'Tiered Hospitalisation Cascade Active (MOH COB)',
      text: `Employer Group Hosp (up to ${fmtSGD(profile.employerHospLimit)}) pays FIRST. Any excess above ${fmtSGD(profile.employerHospLimit)} cascades into ${ipPlan ? ipPlan.planName : (profile.hasMediShieldLife ? 'MediShield Life' : 'no Tier 2 cover')}. Keep your personal IP for portability on job change.`
    });
  }
  if (planningKids && !hasMaternity) {
    alerts.push({
      tone: 'rose',
      title: 'Maternity & Newborn Insurability Gap',
      text: 'Buy your IP >=12 months before conception (10–12mth waiting period for pregnancy complications) and add a standalone Maternity plan at Weeks 13–36 for guaranteed newborn insurability.'
    });
  }
  // B2: SINGLE THRESHOLD (BENCHMARK_MET = 1.0) WITH ACTUAL MULTIPLE!
  if (liaDeathTarget > 0 && deathAdequacy < BENCHMARK_MET) {
    alerts.push({
      tone: 'amber',
      title: `Death / TPD Below LIA 9–10× Benchmark (${fmtMultiple(deathMultipleActual)} vs 9–10×)`,
      text: `Personal Death/TPD is ${fmtSGD(totalDeathTPD)} (${fmtMultiple(deathMultipleActual)} income) vs LIA 9–10× guideline (${fmtSGD(liaDeathTarget)}–${fmtSGD(liaDeathTargetMax)}, met by existing savings + insurance).`
    });
  }
  if (liaCITarget > 0 && ciAdequacy < BENCHMARK_MET) {
    alerts.push({
      tone: 'amber',
      title: `Critical Illness Below LIA 4× Benchmark (${fmtMultiple(ciMultipleActual)} vs 4.0×)`,
      text: `Current CI sum assured is ${fmtSGD(totalCI)} (${fmtMultiple(ciMultipleActual)} income) vs LIA 4× guideline (${fmtSGD(liaCITarget)} for 5-yr recovery). Consider pairing Early/Multi-Pay CI with an affordable Major CI top-up.`
    });
  }
  if (!diPlan) {
    alerts.push({
      tone: 'amber',
      title: 'No Disability Income Cover',
      text: `If an injury or non-CI illness stops you working for 1–5 years, neither CI nor CareShield Life (3/6 ADLs) pays. Target up to 75% of monthly salary (${fmtSGD(diTargetMonthly)}/mth).`
    });
  } else if (diAdequacy < BENCHMARK_MET) {
    alerts.push({
      tone: 'amber',
      title: `Disability Income Below 75% Salary Target (${Math.round(diPctIncomeActual)}% vs 75%)`,
      text: `Current DI payout is ${fmtSGD(monthlyDI)}/mth vs 75% salary benchmark of ${fmtSGD(diTargetMonthly)}/mth.`
    });
  }
  if (annualBudget > 0 && cash > annualBudget) {
    alerts.push({
      tone: 'rose',
      title: 'Exceeds Monthly Cash Budget',
      text: `Annual recurring cash (${fmtSGD(cash)}/yr = ${fmtSGD(Math.round(cash / 12))}/mth) exceeds your ${fmtSGD(profile.monthlyBudget)}/mth budget by ${fmtSGD(Math.round((cash - annualBudget) / 12))}/mth.`
    });
  }

  const shortfallCount = [
    liaDeathTarget > 0 && deathAdequacy < BENCHMARK_MET,
    liaCITarget > 0 && ciAdequacy < BENCHMARK_MET,
    diTargetMonthly > 0 && diAdequacy < BENCHMARK_MET,
    !hasIP || !wardMatches,
    planningKids && !hasMaternity,
    hasLTC && !hasLTCSupp
  ].filter(Boolean).length;

  return { financials, regionStatuses, coverageScore, shortfallCount, alerts };
};

/**
 * Customisable Ranking Engine with DYNAMICALLY COMPUTED price scores at user's age (B19).
 */
export const computeRankedPlans = (plans, insurers, rankCategory, weights, anb, profile, rules) => {
  const totalW = Object.values(weights).reduce((a, b) => a + b, 0) || 1;
  const nw = {
    price: weights.price / totalW,
    breadth: weights.breadth / totalW,
    claimsFlexibility: weights.claimsFlexibility / totalW,
    strength: weights.strength / totalW,
    stability: weights.stability / totalW
  };

  const pool = plans.filter((p) => {
    if (rankCategory === 'Private IPs') return p.wardTier === 'Private' && p.category === 'Hospitalisation (IP)';
    if (rankCategory === 'Public A IPs') return p.wardTier === 'Public A' && p.category === 'Hospitalisation (IP)';
    if (rankCategory === 'Public B1 IPs') return p.wardTier === 'Public B1' && p.category === 'Hospitalisation (IP)';
    if (rankCategory === 'Standard IPs') return p.wardTier === 'Standard B1' && p.category === 'Hospitalisation (IP)';
    return p.category === rankCategory;
  });

  const evaluated = pool.map((p) => ({
    ...p,
    calc: getPlanPremiumAtAge(p, anb, profile, rules),
    insurerObj: insurers[p.insurerId] || {}
  }));

  const validTotals = evaluated
    .map((e) => e.calc.total)
    .filter((v) => v !== null && v !== undefined && v > 0);
  const minP = validTotals.length ? Math.min(...validTotals) : 0;
  const maxP = validTotals.length ? Math.max(...validTotals) : 1;

  return evaluated
    .map((p) => {
      const s = p.rankingScores || { price: 5, breadth: 5, claimsFlexibility: 5, strength: 5, stability: 5 };
      const total = p.calc.total;
      const hasPrice = total !== null && total !== undefined;
      // A zero premium on a non-statutory plan means it has expired / is not offered at this age.
      const unavailableAtAge = hasPrice && total <= 0 && !p.isStatutory;
      // B19: Derive price score (2.0–10.0) dynamically from computed premium at user's ANB!
      let computedPriceScore = s.price;
      if (unavailableAtAge) {
        computedPriceScore = 0;
      } else if (hasPrice && total > 0 && maxP > minP) {
        const norm = (maxP - total) / (maxP - minP);
        computedPriceScore = Math.round((2 + norm * 8) * 10) / 10;
      } else if (hasPrice && total > 0) {
        computedPriceScore = 8.5;
      }
      computedPriceScore = Math.min(10, Math.max(0, computedPriceScore));

      const dynamicScores = { ...s, price: computedPriceScore };
      const score = (
        dynamicScores.price * nw.price +
        dynamicScores.breadth * nw.breadth +
        dynamicScores.claimsFlexibility * nw.claimsFlexibility +
        dynamicScores.strength * nw.strength +
        dynamicScores.stability * nw.stability
      ) * 10;

      return {
        ...p,
        dynamicScores,
        unavailableAtAge,
        weightedScore: Math.round(score * 10) / 10
      };
    })
    .sort((a, b) => (Number(a.unavailableAtAge) - Number(b.unavailableAtAge)) || (b.weightedScore - a.weightedScore));
};

/**
 * Full 5-Tier MOH Coordination of Benefits (COB) Bill & Claim Simulator (Section H).
 * Fixes A3, A12, A13, A14, B5, B6, B7, B9, B13, B14, D1, D2.
 * Strict Conservation Invariant: govSubsidy + employerPaid + insurerPayout + mediSavePaid + cashOOP === grossBill
 */
export const simulateHospitalBill = (simScenario, tierConfig, profile, rules, financials) => {
  const s = simScenario;
  const gross = Math.max(0, Number(s.billAmount || 0));
  const ward = s.ward;
  const anb = Number(profile.age) + 1;
  const isB2C = ward === 'Public B2' || ward === 'Public C';
  const b2cSubRate = isB2C ? getB2CSubsidyRate(profile, rules) : 0;
  const scB2cSubRate = isB2C ? getB2CSubsidyRate({ ...profile, residency: 'SC' }, rules) : 0;
  const useEmp = Boolean(profile.hasEmployerHosp);
  const empCap = useEmp ? Math.max(0, Number(profile.employerHospLimit || 0)) : 0;
  const cobMode = tierConfig.cobMode || 'standard_cob';
  const simIpExcl = Boolean(tierConfig.simulateIpExclusion);
  const useMSV = Boolean(tierConfig.useMediSave);

  // Rules Effective Date: 2026-11 vs 2027-04 Phase 2 Class C deductible increase (A14, D2)
  const rulesDateKey = profile.rulesAsOf === '2027-04' ? '2027-04' : '2026-11';
  const mshlDedTable = (rules.mediShieldLife.deductiblesByDate?.[rulesDateKey]
    || rules.mediShieldLife.deductiblesByDate?.['2026-11']
  )?.[anb > 80 ? 'age81Above' : 'age80Below'] || { 'Public C': 2000, 'Public B2': 2500, 'Public B1': 2500, 'Public A': 3500, Private: 3500, Outpatient: 500 };

  const cohortCfg = rules.apr2026RiderReform.legacyCohorts?.[profile.riderCohort || 'post_apr_2026']
    || { coversDeductible: false, coPayCapPanel: rules.apr2026RiderReform.minAnnualCoPayCapPanel };

  // B14: Rescale outpatient cancer split proportionally when billAmount is edited
  const baseCdlDrug = Number(s.cdlDrugBill ?? Math.round(gross * 0.675));
  const baseCdlServ = Number(s.cdlServicesBill ?? Math.round(gross * 0.125));
  const baseNonCdl = Number(s.nonCdlPortion ?? Math.max(0, gross - baseCdlDrug - baseCdlServ));
  const origCancerSum = baseCdlDrug + baseCdlServ + baseNonCdl;
  const scaleFactor = (s.treatmentType === 'outpatient_cancer' && origCancerSum > 0 && Math.abs(origCancerSum - gross) > 1)
    ? (gross / origCancerSum)
    : 1;
  const effNonCdlTotal = s.treatmentType === 'outpatient_cancer' ? Math.round(baseNonCdl * scaleFactor) : 0;
  const effCdlDrugTotal = s.treatmentType === 'outpatient_cancer' ? Math.round(baseCdlDrug * scaleFactor) : 0;
  const effCdlServTotal = s.treatmentType === 'outpatient_cancer' ? Math.max(0, gross - effCdlDrugTotal - effNonCdlTotal) : 0;

  // Compute MOH Apr 2025 MediSave Withdrawal Cap + breakdown string (C7)
  const msvRules = rules.hospitalisationTiering?.mediSaveWithdrawalLimitsApr2025 || {
    inpatientFirst2DaysPerDay: 1130, inpatientDay3OnwardsPerDay: 400, outpatientCdlDrugMonthlyMin: 600, outpatientCancerServicesAnnual: 600
  };
  let msvCap = 0;
  let msvBreakdown = 'MediSave OFF';
  if (useMSV) {
    if (s.treatmentType === 'outpatient_cancer') {
      const months = Math.max(1, Number(s.cdlMonths || 12));
      const drugPart = Math.min(effCdlDrugTotal, msvRules.outpatientCdlDrugMonthlyMin * months);
      const servPart = msvRules.outpatientCancerServicesAnnual;
      msvCap = drugPart + servPart;
      msvBreakdown = `CDL ${months}mth × S$${msvRules.outpatientCdlDrugMonthlyMin} + S$${servPart} scans`;
    } else {
      const days = Math.max(1, Number(tierConfig.stayDays ?? s.stayDays ?? 4));
      const d12 = Math.min(days, 2);
      const d3p = Math.max(0, days - 2);
      const dailyCap = (d12 * msvRules.inpatientFirst2DaysPerDay) + (d3p * msvRules.inpatientDay3OnwardsPerDay);
      const surgCap = Math.max(0, Number(tierConfig.surgicalLimit ?? s.surgicalLimit ?? 2540));
      msvCap = dailyCap + surgCap;
      msvBreakdown = `${d12}d × S$${msvRules.inpatientFirst2DaysPerDay}${d3p > 0 ? ` + ${d3p}d × S$${msvRules.inpatientDay3OnwardsPerDay}` : ''}${surgCap > 0 ? ` + TOSP S$${surgCap.toLocaleString('en-SG')}` : ''}`;
    }
  }

  // Helper: compute Tier 2 (MediShield Life OR distinct IP tier + Rider) on a given bill base
  const calcTier2OnBase = (billBase, spec, effPanel) => {
    // CDL drug/services split is defined on the gross bill; scale it to whatever base this tier sees
    // (post-subsidy and/or post-employer residual) so eligible amounts never exceed billBase.
    const cdlRatio = gross > 0 ? Math.min(1, billBase / gross) : 0;
    if (spec.kind === 'none' || billBase <= 0) {
      return { deductible: 0, coPay: 0, nonCovered: billBase, insurerPayout: 0, capHit: false, proRationDesc: '', note: '' };
    }

    const isMSHL = spec.kind === 'mshl';
    const hasRider = Boolean(spec.hasRider);
    const panelCoPayRate = spec.panelCoPayRate ?? rules.apr2026RiderReform.minCoPayRate;
    const nonPanelCoPayRate = spec.nonPanelCoPayRate ?? rules.apr2026RiderReform.defaultNonPanelCoPayRate;
    const riderCoversDed = hasRider && cohortCfg.coversDeductible;
    const riderCapPanel = cohortCfg.coPayCapPanel;

    if (s.treatmentType === 'outpatient_cancer') {
      const cdlDrug = Math.round(effCdlDrugTotal * cdlRatio);
      const cdlServ = Math.round(effCdlServTotal * cdlRatio);
      const nonCdl = Math.max(0, billBase - cdlDrug - cdlServ);
      const months = Math.max(1, Number(s.cdlMonths || 12));

      // B13: Read all CDL caps from data.json!
      const mshlDrugCap = (rules.cancerDrugList.defaultIllustrativeMshlDrugMonthly || 1200) * months;
      const mshlServCap = rules.cancerDrugList.mshlServicesAnnual;
      const ipMult = spec.cdlMultiple || (isMSHL ? 1 : (rules.cancerDrugList.ipDefaultCdlMultiple || 5));
      const drugCap = mshlDrugCap * ipMult;
      const servCap = mshlServCap * ipMult;

      const eligibleDrug = Math.min(cdlDrug, drugCap);
      const eligibleServ = Math.min(cdlServ, servCap);
      const eligibleNonCdl = hasRider ? nonCdl : 0;
      const uncovered = (cdlDrug - eligibleDrug) + (cdlServ - eligibleServ) + (nonCdl - eligibleNonCdl);
      const eligibleTotal = eligibleDrug + eligibleServ + eligibleNonCdl;

      // B6: MSHL uses mshlDedTable.Outpatient (S$500 eff. 1 Jun 2026); IP uses IP deductible
      const rawDed = isMSHL ? (mshlDedTable.Outpatient ?? 500) : (rules.apr2026RiderReform.minDeductiblesByWard[ward] ?? 3500);
      const ded = riderCoversDed ? 0 : Math.min(rawDed, eligibleTotal);
      const afterDed = Math.max(0, eligibleTotal - ded);

      let coPay = 0;
      if (isMSHL || !hasRider) coPay = Math.round(afterDed * 0.10);
      else if (effPanel) coPay = Math.min(riderCapPanel, Math.round(afterDed * panelCoPayRate));
      else coPay = Math.round(afterDed * nonPanelCoPayRate); // B9: non-panel forfeits cap for ALL tiers!

      const rawPayout = Math.max(0, eligibleTotal - ded - coPay);
      const capHit = rawPayout > spec.annualLimit;
      const insurerPayout = Math.min(rawPayout, spec.annualLimit);
      const note = !hasRider && nonCdl > 0
        ? `Non-CDL drugs (${fmtSGD(nonCdl)}) excluded without rider; CDL capped at ${ipMult}× MSHL.`
        : hasRider && effPanel
        ? `${cohortCfg.label}: Rider bridges Non-CDL & caps ${Math.round(panelCoPayRate * 100)}% co-pay at ${fmtSGD(riderCapPanel)} (panel).`
        : `Non-panel claim forfeits ${fmtSGD(riderCapPanel)} cap (${Math.round(nonPanelCoPayRate * 100)}% uncapped co-pay).`;

      return { deductible: ded, coPay, nonCovered: uncovered + (rawPayout - insurerPayout), insurerPayout, capHit, proRationDesc: '', note };
    }

    // Standard Inpatient / Surgery / Pregnancy Complication
    // B6: MSHL uses mediShieldLife.deductiblesByDate[rulesDateKey]; IP uses apr2026RiderReform.minDeductiblesByWard!
    const rawDed = isMSHL
      ? (mshlDedTable[ward] ?? 3500)
      : (rules.apr2026RiderReform.minDeductiblesByWard[ward] ?? 3500);

    // A3 & B7: Split Ward vs Surgical pro-ration by Residency for MediShield Life;
    // B5: Use plan-specific proRationByWard for distinct Standard B1 / Public B1 / Public A / Private IP tiers!
    let proRatedBill = billBase;
    let proRationDesc = '100%';
    if (isMSHL) {
      const res = profile.residency === 'PR' ? 'PR' : 'SC';
      const wardFactor = rules.mediShieldLife.proRationFactors.ward[res][ward] ?? 0.16;
      const surgFactor = rules.mediShieldLife.proRationFactors.surgical[res][ward] ?? 0.10;
      const surgShare = Number(s.surgicalShare ?? rules.mediShieldLife.proRationFactors.defaultSurgicalShareInpatient ?? 0.45);
      const wardPortion = Math.round(billBase * (1 - surgShare));
      const surgPortion = billBase - wardPortion;
      proRatedBill = Math.round(wardPortion * wardFactor) + Math.round(surgPortion * surgFactor);
      proRationDesc = `${res} ${Math.round(wardFactor * 100)}% ward / ${Math.round(surgFactor * 100)}% surgical`;
    } else {
      const ipFactor = spec.proRationByWard?.[ward] ?? 1.0;
      proRatedBill = Math.round(billBase * ipFactor);
      proRationDesc = `${Math.round(ipFactor * 100)}%`;
    }

    const proRationGap = Math.max(0, billBase - proRatedBill);
    const deductible = riderCoversDed ? 0 : Math.min(proRatedBill, rawDed);
    const claimableAfterDed = Math.max(0, proRatedBill - deductible);

    let coPay = 0;
    let note = '';
    if (isMSHL) {
      // MediShield Life progressive co-insurance: 10% first 5k (incl ded), 5% next 5k, 3% above 10k
      const tier1 = Math.max(0, Math.min(proRatedBill, 5000) - deductible);
      const tier2 = Math.max(0, Math.min(proRatedBill, 10000) - Math.max(5000, deductible));
      const tier3 = Math.max(0, proRatedBill - Math.max(10000, deductible));
      coPay = Math.round(tier1 * 0.10 + tier2 * 0.05 + tier3 * 0.03);
      note = `MediShield Life (${rulesDateKey} ded ${fmtSGD(rawDed)}, ${proRationDesc}, S$200k/yr cap).`;
    } else if (!hasRider) {
      coPay = Math.round(claimableAfterDed * 0.10);
      note = proRationGap > 0
        ? `Ward pro-ration (${proRationDesc}) + ${fmtSGD(deductible)} deductible + 10% uncapped co-insurance.`
        : `Base IP (${spec.wardTier}, integrates MSHL): ${fmtSGD(deductible)} deductible + 10% uncapped co-insurance.`;
    } else if (effPanel) {
      // B9: Panel cap applies ONLY when panel/pre-authorised across ALL ward tiers (Private, Public A, Public B1)
      coPay = Math.min(riderCapPanel, Math.round(claimableAfterDed * panelCoPayRate));
      note = proRationGap > 0
        ? `Pro-rated (${proRationDesc}) because IP tier (${spec.wardTier}) is below ${ward}.`
        : riderCoversDed
        ? `${cohortCfg.label}: Deductible covered + ${Math.round(panelCoPayRate * 100)}% co-pay capped at ${fmtSGD(riderCapPanel)} (panel).`
        : `Post-1 Apr 2026 Rider (Panel): ${fmtSGD(deductible)} deductible NOT covered + ${Math.round(panelCoPayRate * 100)}% co-pay capped at ${fmtSGD(riderCapPanel)}.`;
    } else {
      coPay = Math.round(claimableAfterDed * nonPanelCoPayRate);
      note = `Non-Panel / No Pre-Auth: ${fmtSGD(riderCapPanel)} co-pay cap forfeited (${Math.round(nonPanelCoPayRate * 100)}% uncapped co-pay)!`;
    }

    const rawPayout = Math.max(0, proRatedBill - deductible - coPay);
    const capHit = rawPayout > spec.annualLimit;
    const insurerPayout = Math.min(rawPayout, spec.annualLimit);
    const capOverflow = rawPayout - insurerPayout;
    if (capHit) note += ` ANNUAL LIMIT HIT (${fmtSGD(spec.annualLimit)}/yr) — MediShield Life CANNOT stack on top of an exhausted IP!`;

    return { deductible, coPay, nonCovered: proRationGap + capOverflow, insurerPayout, capHit, proRationDesc, note };
  };

  const defaultPro = rules.tierDefaults.defaultIpProRationByTier;
  const defaultLim = rules.tierDefaults.annualLimitsByTier;

  const evalSpec = (label, specIn, highlight = false, isSelected = false) => {
    const govSubsidy = Math.round(gross * b2cSubRate);
    const netBillAfterSub = Math.max(0, gross - govSubsidy);

    let bonusLumpSum = 0;
    if (isSelected) {
      if (s.triggersCI && financials.ciPlan) bonusLumpSum += financials.ciPlan.sumAssuredNumeric || 0;
      if (s.triggersMaternity && financials.femalePlan?.femaleType === 'maternity') bonusLumpSum += 10000;
      if (s.triggersPA && financials.paPlan) bonusLumpSum += 2000;
    }

    let spec = { ...specIn };
    let fellBackToMSHL = false;
    let tier2Name = spec.tier2Name || label;

    // Simulate Private IP Pre-Existing Exclusion -> MediShield Life universal fallback
    if (simIpExcl && spec.kind === 'ip') {
      if (profile.hasMediShieldLife || !isSelected) {
        spec = {
          kind: 'mshl',
          wardTier: 'Public B2/C',
          hasRider: false,
          annualLimit: defaultLim.mshl,
          cdlMultiple: 1
        };
        fellBackToMSHL = true;
        tier2Name = 'MediShield Life Universal Fallback (Private IP Excluded Pre-Existing)';
      } else {
        spec = { kind: 'none', annualLimit: 0 };
        tier2Name = 'None (Private IP Excluded & MediShield Life OFF)';
      }
    }

    const employerPaid = (useEmp && empCap > 0) ? Math.min(netBillAfterSub, empCap) : 0;
    const employerExhausted = useEmp && empCap > 0 && netBillAfterSub > empCap;
    const overflowAfterEmployer = Math.max(0, netBillAfterSub - employerPaid);

    // Maternity waiting period check
    if (s.treatmentType === 'pregnancy_complication' && !s.policyOver12Months) {
      const mediSavePaid = Math.min(overflowAfterEmployer, msvCap);
      const cashOOP = Math.max(0, overflowAfterEmployer - mediSavePaid);
      return {
        label, highlight, tier2Name, govSubsidy, employerPaid, employerExhausted, overflowAfterEmployer,
        deductible: 0, coPay: 0, nonCovered: overflowAfterEmployer,
        insurerPayout: 0, totalInsurancePaid: employerPaid,
        oop: overflowAfterEmployer, mediSavePaid, cashOOP, msvCap, msvBreakdown,
        bonusLumpSum, fellBackToMSHL: false, capHit: false,
        note: 'EXCLUDED by IP: Pregnancy complications carry a 10–12 month IP waiting period! (Maternity lump sum pays if bought Weeks 13–36 before diagnosis.)'
      };
    }

    if (spec.kind === 'none') {
      const mediSavePaid = Math.min(overflowAfterEmployer, msvCap);
      const cashOOP = Math.max(0, overflowAfterEmployer - mediSavePaid);
      return {
        label, highlight, tier2Name, govSubsidy, employerPaid, employerExhausted, overflowAfterEmployer,
        deductible: 0, coPay: 0, nonCovered: overflowAfterEmployer,
        insurerPayout: 0, totalInsurancePaid: employerPaid,
        oop: overflowAfterEmployer, mediSavePaid, cashOOP, msvCap, msvBreakdown,
        bonusLumpSum, fellBackToMSHL: false, capHit: false,
        note: employerPaid > 0
          ? `Employer GHS paid ${fmtSGD(employerPaid)} first, but NO Tier 2 cover is active (MediShield Life OFF & no IP) for the ${fmtSGD(overflowAfterEmployer)} overflow.`
          : 'NO hospitalisation insurance active (MediShield Life OFF & no IP) — 100% of net bill is out-of-pocket.'
      };
    }

    const effPanel = spec.forceNonPanel ? false : Boolean(s.panelPreAuth);
    let tier2Calc;
    let tier2Payout = 0;

    if (overflowAfterEmployer === 0) {
      tier2Calc = { deductible: 0, coPay: 0, nonCovered: 0, insurerPayout: 0, capHit: false, proRationDesc: '', note: '' };
      tier2Payout = 0;
    } else if (employerPaid > 0 && cobMode === 'standard_cob') {
      tier2Calc = calcTier2OnBase(netBillAfterSub, spec, effPanel);
      tier2Payout = Math.min(overflowAfterEmployer, tier2Calc.insurerPayout);
    } else {
      tier2Calc = calcTier2OnBase(overflowAfterEmployer, spec, effPanel);
      tier2Payout = Math.min(overflowAfterEmployer, tier2Calc.insurerPayout);
    }

    const remainingBeforeMSV = Math.max(0, overflowAfterEmployer - tier2Payout);
    const msvEligibleRemaining = s.treatmentType === 'outpatient_cancer'
      ? Math.max(0, remainingBeforeMSV - (!spec.hasRider ? effNonCdlTotal : 0))
      : remainingBeforeMSV;
    const mediSavePaid = Math.min(msvEligibleRemaining, msvCap);
    const cashOOP = Math.max(0, remainingBeforeMSV - mediSavePaid);

    let note = tier2Calc.note;
    if (fellBackToMSHL) {
      note = `FALLBACK TO MEDISHIELD LIFE: Private IP excluded pre-existing condition, so universal MediShield Life stepped in (${tier2Calc.proRationDesc}, S$200k/yr cap).`;
    } else if (employerPaid > 0) {
      if (overflowAfterEmployer === 0) {
        note = `Employer GHS absorbed 100% (${fmtSGD(employerPaid)}) — Tier 2 untouched (protects IP claims record).`;
      } else if (cobMode === 'standard_cob') {
        note = `Tier 1 Employer GHS exhausted (${fmtSGD(employerPaid)}) → ${fmtSGD(overflowAfterEmployer)} cascaded to Tier 2 (MOH COB offset deductible/co-pay; Tier 2 paid ${fmtSGD(tier2Payout)}).`;
      } else {
        note = `Tier 1 Employer GHS exhausted (${fmtSGD(employerPaid)}) → Conservative COB applied Tier 2 deductible/co-pay on ${fmtSGD(overflowAfterEmployer)} residual (Tier 2 paid ${fmtSGD(tier2Payout)}).`;
      }
    }

    return {
      label, highlight, tier2Name, govSubsidy, employerPaid, employerExhausted, overflowAfterEmployer,
      deductible: tier2Calc.deductible, coPay: tier2Calc.coPay, nonCovered: tier2Calc.nonCovered,
      insurerPayout: tier2Payout, totalInsurancePaid: employerPaid + tier2Payout,
      oop: remainingBeforeMSV, mediSavePaid, cashOOP, msvCap, msvBreakdown,
      bonusLumpSum, fellBackToMSHL, capHit: tier2Calc.capHit, note
    };
  };

  // Build selected portfolio spec cleanly using exact plan proRationByWard & wardTier (B5!)
  const selIp = financials.ipPlan;
  const selRider = financials.riderPlan;
  let selectedSpec;
  if (!selIp || selIp.isStatutory) {
    selectedSpec = profile.hasMediShieldLife
      ? { kind: 'mshl', wardTier: 'Public B2/C', hasRider: false, annualLimit: defaultLim.mshl, cdlMultiple: 1, tier2Name: 'MediShield Life Only (S$200k/yr)' }
      : { kind: 'none', annualLimit: 0, tier2Name: 'None (No Hospitalisation Cover)' };
  } else {
    selectedSpec = {
      kind: 'ip',
      wardTier: selIp.wardTier,
      hasRider: Boolean(selRider),
      panelCoPayRate: selRider?.panelCoPayRate ?? rules.apr2026RiderReform.minCoPayRate,
      nonPanelCoPayRate: selRider?.nonPanelCoPayRate ?? rules.apr2026RiderReform.defaultNonPanelCoPayRate,
      proRationByWard: selIp.proRationByWard || defaultPro[selIp.wardTier] || defaultPro['Public A'],
      annualLimit: selIp.sumAssuredNumeric || defaultLim.pub_a,
      cdlMultiple: selIp.wardTier === 'Standard B1' ? 3 : rules.cancerDrugList.ipDefaultCdlMultiple,
      tier2Name: `${selIp.planName}${selRider ? ' + ' + selRider.planName : ' (No Rider)'}`
    };
  }

  return [
    evalSpec('Your Selected Portfolio', selectedSpec, true, true),
    evalSpec('MediShield Life Only (S$200k/yr)', { kind: 'mshl', wardTier: 'Public B2/C', hasRider: false, annualLimit: defaultLim.mshl, cdlMultiple: 1 }),
    evalSpec('Standard IP (MOH B1, No Rider)', { kind: 'ip', wardTier: 'Standard B1', hasRider: false, proRationByWard: defaultPro['Standard B1'], annualLimit: defaultLim.standard_b1, cdlMultiple: 3 }),
    evalSpec('Public B1 IP (No Rider)', { kind: 'ip', wardTier: 'Public B1', hasRider: false, proRationByWard: defaultPro['Public B1'], annualLimit: defaultLim.pub_b1, cdlMultiple: 5 }),
    evalSpec('Public Class A IP (No Rider)', { kind: 'ip', wardTier: 'Public A', hasRider: false, proRationByWard: defaultPro['Public A'], annualLimit: defaultLim.pub_a, cdlMultiple: 5 }),
    evalSpec('Public Class A IP + Rider', { kind: 'ip', wardTier: 'Public A', hasRider: true, proRationByWard: defaultPro['Public A'], annualLimit: defaultLim.pub_a, cdlMultiple: 5 }),
    evalSpec('Private IP (No Rider)', { kind: 'ip', wardTier: 'Private', hasRider: false, proRationByWard: defaultPro['Private'], annualLimit: defaultLim.private, cdlMultiple: 5 }),
    evalSpec('Private IP + Rider (Panel)', { kind: 'ip', wardTier: 'Private', hasRider: true, proRationByWard: defaultPro['Private'], annualLimit: defaultLim.private, cdlMultiple: 5 }),
    evalSpec('Private IP + Rider (Non-Panel)', { kind: 'ip', wardTier: 'Private', hasRider: true, forceNonPanel: true, proRationByWard: defaultPro['Private'], annualLimit: defaultLim.private, cdlMultiple: 5 })
  ];
};
