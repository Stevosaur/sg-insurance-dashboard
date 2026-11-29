import React, { useState, useEffect, useMemo, useRef } from 'react';
import BodySilhouetteSVG from './components/BodySilhouetteSVG.jsx';
import ProjectionChartSVG from './components/ProjectionChartSVG.jsx';
import DraftNumberInput from './components/DraftNumberInput.jsx';
import { validateDashboardData, sanitizeUrl } from './lib/validation.js';
import {
  fmtSGD,
  fmtMultiple,
  getPCHI,
  getAWL,
  getB2CSubsidyRate,
  getDPSSchedule,
  getCareShieldStopAge,
  getPlanPremiumAtAge,
  computeYearByYearLifetime,
  evaluatePortfolio,
  computeRankedPlans,
  simulateHospitalBill
} from './lib/calculations.js';

const Badge = ({ children, tone = 'slate', className = '' }) => {
  const tones = {
    slate: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
    teal: 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-200',
    emerald: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200',
    amber: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
    rose: 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200',
    blue: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200',
    indigo: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200'
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${tones[tone] || tones.slate} ${className}`}>
      {children}
    </span>
  );
};

const DataTag = ({ quality }) => {
  if (quality === 'published') return <Badge tone="emerald">PUB</Badge>;
  if (quality === 'estimate') return <Badge tone="amber">EST</Badge>;
  return <Badge tone="rose">Not found</Badge>;
};

const StatusPill = ({ level }) => {
  if (level === 'covered') return <Badge tone="emerald">Covered</Badge>;
  if (level === 'partial') return <Badge tone="amber">Partial / Shortfall</Badge>;
  return <Badge tone="rose">Gap</Badge>;
};

const SafeLink = ({ href, children, className = '' }) => {
  const safe = sanitizeUrl(href);
  if (!safe) return <span className="text-slate-500">{children}</span>;
  return (
    <a href={safe} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  );
};

const DEFAULT_PORTFOLIO = {
  ip: 'ip_income_adv',
  rider: 'rider_income_ess_pubA',
  ci: 'ci_singlife_multipay',
  term: 'term_singlife_elite',
  wholeLife: 'none',
  di: 'di_singlife',
  ltcSupp: 'ltc_ge_careshield',
  pa: 'pa_income_classic',
  female: 'fem_maternity_360'
};

const TABS = [
  { id: 'overview', label: '1. Body Map & Portfolio' },
  { id: 'matrix', label: '2. Coverage Matrix' },
  { id: 'ranking', label: '3. Ranking' },
  { id: 'projections', label: '4. Projections' },
  { id: 'simulator', label: '5. Bill Simulator' },
  { id: 'practices', label: '6. Best Practices' },
  { id: 'sources', label: '7. Sources & Audit' }
];

export default function App() {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [profile, setProfile] = useState(null);
  const [portfolio, setPortfolio] = useState(DEFAULT_PORTFOLIO);
  const [activeTab, setActiveTab] = useState('overview');
  const [selectedRegionId, setSelectedRegionId] = useState('breast_repro');
  const [darkMode, setDarkMode] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );
  const [showProfileBar, setShowProfileBar] = useState(true);
  const [showJsonModal, setShowJsonModal] = useState(false);
  const [jsonDraft, setJsonDraft] = useState('');
  const [jsonError, setJsonError] = useState('');

  // Tab 2 Matrix filters
  const [matrixSearch, setMatrixSearch] = useState('');
  const [matrixCat, setMatrixCat] = useState('ALL');
  const [matrixInsurer, setMatrixInsurer] = useState('ALL');
  const [matrixDataFilter, setMatrixDataFilter] = useState('ALL');
  const [matrixSort, setMatrixSort] = useState('cat');
  const [expandedPlanId, setExpandedPlanId] = useState(null);

  // Tab 3 Ranking
  const [rankCategory, setRankCategory] = useState('Private IPs');
  const [weights, setWeights] = useState({
    price: 25,
    breadth: 25,
    claimsFlexibility: 20,
    strength: 15,
    stability: 15
  });

  // Tab 4 Projections (D4, D5)
  const [projMetric, setProjMetric] = useState('annual'); // annual | cash | cumulative
  const [projEndAge, setProjEndAge] = useState(85);       // 70 | 85 | 95 | 99
  const [projInflation, setProjInflation] = useState(0);  // 0..8 %

  // Tab 5 Bill Simulator (B14, D1, D2)
  const [simScenario, setSimScenario] = useState(null);
  const [tierConfig, setTierConfig] = useState({
    cobMode: 'standard_cob',
    simulateIpExclusion: false,
    useMediSave: true,
    stayDays: 4,
    surgicalLimit: 2540
  });

  // Tab 6 BTIR calculator
  const [btirSaving, setBtirSaving] = useState(2650);
  const [btirYears, setBtirYears] = useState(30);
  const [btirReturn, setBtirReturn] = useState(6);

  const tabRefs = useRef([]);
  const jsonModalRef = useRef(null);
  const jsonModalReturnFocusRef = useRef(null);
  const [loadAttempt, setLoadAttempt] = useState(0);

  // Fetch & Zod-validate /data.json at startup (F2, B16)
  useEffect(() => {
    let active = true;
    setLoadError('');
    fetch('/data.json', { cache: 'no-cache' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`The server returned HTTP ${res.status} for /data.json.`);
        try {
          return await res.json();
        } catch {
          throw new Error('The dataset file /data.json is not valid JSON (the deployment may be serving an HTML page instead).');
        }
      })
      .then((raw) => {
        if (!active) return;
        const checked = validateDashboardData(raw);
        if (!checked.ok) {
          setLoadError(checked.error);
          return;
        }
        setData(checked.data);
        setProfile({ ...checked.data.defaultProfile });
        setSimScenario({ ...checked.data.scenarios[0] });
      })
      .catch((err) => {
        if (!active) return;
        console.error('Failed to load /data.json', err);
        setLoadError(err?.message || 'Failed to load /data.json.');
      });
    return () => { active = false; };
  }, [loadAttempt]);

  // Sync dark mode class (E5). localStorage is only written on an explicit toggle so that
  // first-time visitors keep following their OS colour-scheme preference.
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const toggleDarkMode = () => {
    const next = !darkMode;
    setDarkMode(next);
    try {
      localStorage.setItem('sg-ins-theme', next ? 'dark' : 'light');
    } catch {
      // Storage blocked (private mode) — theme still applies for this session.
    }
  };

  // JSON editor dialog: move focus in, close on Escape, restore focus on close (a11y).
  useEffect(() => {
    if (!showJsonModal) return undefined;
    jsonModalReturnFocusRef.current = document.activeElement;
    jsonModalRef.current?.querySelector('textarea')?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowJsonModal(false);
      } else if (e.key === 'Tab' && jsonModalRef.current) {
        const focusables = jsonModalRef.current.querySelectorAll('button:not([disabled]), textarea:not([disabled]), a[href], input:not([disabled]), select:not([disabled])');
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      jsonModalReturnFocusRef.current?.focus?.();
    };
  }, [showJsonModal]);

  const rules = data?.singaporeRules;
  const planById = useMemo(
    () => (data ? Object.fromEntries(data.plans.map((p) => [p.id, p])) : {}),
    [data]
  );

  const anb = profile ? Number(profile.age) + 1 : 33;
  const alb = profile ? Number(profile.age) : 32;

  const selectedPlans = useMemo(() => {
    if (!profile || !data) return [];
    const list = [];
    if (profile.hasMediShieldLife) list.push(planById.mshl_base);
    if (portfolio.ip && portfolio.ip !== 'none' && portfolio.ip !== 'mshl_base') list.push(planById[portfolio.ip]);
    if (portfolio.rider && portfolio.rider !== 'none') list.push(planById[portfolio.rider]);
    if (portfolio.ci && portfolio.ci !== 'none') list.push(planById[portfolio.ci]);
    if (profile.hasDPS) list.push(planById.dps_statutory);
    if (profile.hasHPS) list.push(planById.hps_statutory);
    if (portfolio.term && portfolio.term !== 'none') list.push(planById[portfolio.term]);
    if (portfolio.wholeLife && portfolio.wholeLife !== 'none') list.push(planById[portfolio.wholeLife]);
    if (portfolio.di && portfolio.di !== 'none') list.push(planById[portfolio.di]);
    if (profile.hasCareShieldLife) list.push(planById.ltc_csl_base);
    if (portfolio.ltcSupp && portfolio.ltcSupp !== 'none') list.push(planById[portfolio.ltcSupp]);
    if (portfolio.pa && portfolio.pa !== 'none') list.push(planById[portfolio.pa]);
    if (portfolio.female && portfolio.female !== 'none') list.push(planById[portfolio.female]);
    return list.filter(Boolean);
  }, [portfolio, profile, planById, data]);

  const evalResult = useMemo(() => {
    if (!profile || !rules || !data) return null;
    return evaluatePortfolio(selectedPlans, portfolio, profile, rules, planById);
  }, [selectedPlans, portfolio, profile, rules, planById, data]);

  const matrixPlans = useMemo(() => {
    if (!data || !profile || !rules || activeTab !== 'matrix') return [];
    const q = matrixSearch.trim().toLowerCase();
    let list = data.plans.map((p) => ({
      ...p,
      calc: getPlanPremiumAtAge(p, anb, profile, rules),
      insurerObj: data.insurers[p.insurerId] || {}
    }));
    if (matrixCat !== 'ALL') list = list.filter((p) => p.category === matrixCat);
    if (matrixInsurer !== 'ALL') list = list.filter((p) => p.insurerId === matrixInsurer);
    if (matrixDataFilter === 'published') list = list.filter((p) => p.calc.quality === 'published');
    if (matrixDataFilter === 'estimate') list = list.filter((p) => p.calc.quality === 'estimate');
    if (q) {
      list = list.filter((p) =>
        p.planName.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.subCategory || '').toLowerCase().includes(q) ||
        (p.insurerObj.name || '').toLowerCase().includes(q) ||
        (p.keyExclusions || '').toLowerCase().includes(q)
      );
    }
    list.sort((a, b) => {
      if (matrixSort === 'prem_asc') return (a.calc.total ?? 999999) - (b.calc.total ?? 999999);
      if (matrixSort === 'prem_desc') return (b.calc.total ?? -1) - (a.calc.total ?? -1);
      if (matrixSort === 'cash_asc') return (a.calc.notFound ? 999999 : a.calc.cash) - (b.calc.notFound ? 999999 : b.calc.cash);
      if (matrixSort === 'strength_desc') return (b.insurerObj.strengthScore || 0) - (a.insurerObj.strengthScore || 0);
      if (matrixSort === 'breadth_desc') return (b.rankingScores?.breadth || 0) - (a.rankingScores?.breadth || 0);
      return a.category.localeCompare(b.category) || a.planName.localeCompare(b.planName);
    });
    return list;
  }, [data, anb, profile, rules, matrixSearch, matrixCat, matrixInsurer, matrixDataFilter, matrixSort, activeTab]);

  const rankedPlans = useMemo(() => {
    if (!data || !profile || !rules || activeTab !== 'ranking') return [];
    return computeRankedPlans(data.plans, data.insurers, rankCategory, weights, anb, profile, rules);
  }, [data, rankCategory, weights, anb, profile, rules, activeTab]);

  // Tab 4 Exact Year-by-Year Lifetime Projections (B4, D4, D5, E1)
  // Single effective horizon shared by the series, chart axis and every label, so an older
  // profile (e.g. ANB 76 with "Age 70" selected) never draws outside the plot.
  const projStartAnb = Math.max(18, anb);
  const projEnd = Math.max(projStartAnb + 5, projEndAge);
  const projectionSeries = useMemo(() => {
    if (!data || !profile || !rules || activeTab !== 'projections') return [];
    const startAnb = projStartAnb;
    const endAge = projEnd;
    const userIpIds = profile.hasMediShieldLife ? ['mshl_base'] : [];
    if (portfolio.ip && portfolio.ip !== 'none' && portfolio.ip !== 'mshl_base') userIpIds.push(portfolio.ip);
    if (portfolio.rider && portfolio.rider !== 'none') userIpIds.push(portfolio.rider);

    return [
      {
        id: 'selected_ip',
        label: 'Your Selected IP + Rider',
        color: '#0d9488',
        isUser: true,
        dashed: false,
        lifetime: computeYearByYearLifetime(userIpIds, planById, startAnb, endAge, profile, rules, projInflation)
      },
      {
        id: 'priv_rider',
        label: 'Private IP + Apr 2026 Rider (Income)',
        color: '#e11d48',
        isUser: false,
        dashed: false,
        lifetime: computeYearByYearLifetime(['mshl_base', 'ip_income_pref', 'rider_income_ess_priv'], planById, startAnb, endAge, profile, rules, projInflation)
      },
      {
        id: 'pubA_rider',
        label: 'Public A IP + Apr 2026 Rider (Income)',
        color: '#2563eb',
        isUser: false,
        dashed: false,
        lifetime: computeYearByYearLifetime(['mshl_base', 'ip_income_adv', 'rider_income_ess_pubA'], planById, startAnb, endAge, profile, rules, projInflation)
      },
      {
        id: 'std_b1',
        label: 'Standard IP (MOH B1, No Rider — GE)',
        color: '#d97706',
        isUser: false,
        dashed: true,
        lifetime: computeYearByYearLifetime(['mshl_base', 'ip_ge_std'], planById, startAnb, endAge, profile, rules, projInflation)
      },
      {
        id: 'mshl_only',
        label: 'MediShield Life Only',
        color: '#64748b',
        isUser: false,
        dashed: true,
        lifetime: computeYearByYearLifetime(['mshl_base'], planById, startAnb, endAge, profile, rules, projInflation)
      }
    ];
  }, [data, portfolio, planById, profile, rules, projStartAnb, projEnd, projInflation, activeTab]);

  const simulationResults = useMemo(() => {
    if (!simScenario || !profile || !rules || !evalResult) return [];
    return simulateHospitalBill(simScenario, tierConfig, profile, rules, evalResult.financials);
  }, [simScenario, tierConfig, profile, rules, evalResult]);

  const btirProjected = useMemo(() => {
    const r = btirReturn / 100;
    if (r === 0) return btirSaving * btirYears;
    return Math.round(btirSaving * ((Math.pow(1 + r, btirYears) - 1) / r) * (1 + r));
  }, [btirSaving, btirYears, btirReturn]);

  // Preset loaders explicitly reset/set profile toggles cleanly (B21)
  const loadPreset = (presetKey) => {
    if (!data) return;
    const baseFlags = { hasMediShieldLife: true, hasCareShieldLife: true, hasDPS: true };
    if (presetKey === 'balanced_pr') {
      setProfile((prev) => ({ ...prev, ...baseFlags, wardPreference: 'Public A' }));
      setPortfolio({ ...DEFAULT_PORTFOLIO });
    } else if (presetKey === 'private_2026') {
      setProfile((prev) => ({ ...prev, ...baseFlags, wardPreference: 'Private' }));
      setPortfolio({
        ip: 'ip_income_pref', rider: 'rider_income_ess_priv', ci: 'ci_singlife_multipay',
        term: 'term_singlife_elite', wholeLife: 'none', di: 'di_ge_payassure',
        ltcSupp: 'ltc_ge_careshield', pa: 'pa_fwd_200k', female: 'fem_manulife_mummy'
      });
    } else if (presetKey === 'lean_b1') {
      setProfile((prev) => ({ ...prev, ...baseFlags, wardPreference: 'Public B1' }));
      setPortfolio({
        ip: 'ip_ge_std', rider: 'none', ci: 'ci_fwd_ci_plus',
        term: 'term_etiqa_direct', wholeLife: 'none', di: 'none',
        ltcSupp: 'ltc_singlife_plus', pa: 'pa_etiqa_safety', female: 'fem_singlife_maternity'
      });
    } else if (presetKey === 'statutory_only') {
      setProfile((prev) => ({ ...prev, ...baseFlags, hasHPS: false }));
      setPortfolio({
        ip: 'none', rider: 'none', ci: 'none', term: 'none', wholeLife: 'none',
        di: 'none', ltcSupp: 'none', pa: 'none', female: 'none'
      });
    }
  };

  const addToPortfolio = (plan) => {
    const next = { ...portfolio };
    if (plan.category === 'Hospitalisation (IP)') next.ip = plan.isStatutory ? 'none' : plan.id;
    else if (plan.category === 'IP Rider (Post-1 Apr 2026)') next.rider = plan.id;
    else if (plan.category === 'Critical Illness') next.ci = plan.id;
    else if (plan.category === 'Term Life & TPD' && !plan.isStatutory) next.term = plan.id;
    else if (plan.category === 'Whole Life (Comparison Only)') next.wholeLife = plan.id;
    else if (plan.category === 'Disability Income') next.di = plan.id;
    else if (plan.category === 'Long-Term Care' && !plan.isStatutory) next.ltcSupp = plan.id;
    else if (plan.category === 'Personal Accident') next.pa = plan.id;
    else if (plan.category === 'Female & Maternity') next.female = plan.id;
    setPortfolio(next);
    setActiveTab('overview');
  };

  // JSON Editor with strict Zod validation + scenario sync (B14, B16)
  const openJsonEditor = () => {
    setJsonDraft(JSON.stringify(data, null, 2));
    setJsonError('');
    setShowJsonModal(true);
  };

  const applyJsonEdit = () => {
    try {
      const parsed = JSON.parse(jsonDraft);
      const checked = validateDashboardData(parsed);
      if (!checked.ok) {
        setJsonError(checked.error);
        return;
      }
      setData(checked.data);
      const nextIds = new Set(checked.data.plans.map((pl) => pl.id));
      setPortfolio((prev) => Object.fromEntries(
        Object.entries(prev).map(([slot, id]) => [slot, id === 'none' || nextIds.has(id) ? id : 'none'])
      ));
      // B14: Re-sync active scenario with edited JSON if matching ID exists
      const updatedScen = checked.data.scenarios.find((sc) => sc.id === simScenario?.id) || checked.data.scenarios[0];
      setSimScenario({ ...updatedScen });
      setShowJsonModal(false);
    } catch (e) {
      setJsonError(`JSON syntax error: ${e.message}`);
    }
  };

  const downloadJson = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sg-insurance-data-${data.meta.lastResearched}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Keyboard navigation for tabs (E2)
  const handleTabKeyDown = (e, idx) => {
    let nextIdx = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = TABS.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      setActiveTab(TABS[nextIdx].id);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-lg w-full p-6 rounded-2xl bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 space-y-3">
          <h1 className="text-lg font-bold text-rose-700 dark:text-rose-400">Unable to Load Insurance Dataset</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">{loadError}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">This usually means the published dataset (/data.json) is missing or malformed, or your connection dropped.</p>
          <button
            type="button"
            onClick={() => setLoadAttempt((n) => n + 1)}
            className="px-4 py-1.5 text-sm font-semibold rounded-lg bg-teal-600 hover:bg-teal-700 text-white"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!data || !profile || !evalResult || !simScenario) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 text-sm text-slate-600 dark:text-slate-300">
        Loading verified 2026 Singapore insurance dataset…
      </div>
    );
  }

  const { financials, regionStatuses, coverageScore, shortfallCount, alerts } = evalResult;
  const selectedRegionMeta = data.anatomicalRegions.find((r) => r.id === selectedRegionId) || data.anatomicalRegions[0];
  const selectedRegionStatus = regionStatuses[selectedRegionId] || { level: 'gap', headline: '', payingPolicies: [], gaps: [] };

  const pchi = getPCHI(profile);
  const prB2CRate = Math.round(getB2CSubsidyRate({ ...profile, residency: 'PR' }, rules) * 1000) / 10;
  const scB2CRate = Math.round(getB2CSubsidyRate({ ...profile, residency: 'SC' }, rules) * 1000) / 10;
  const currentAWL = getAWL(anb, rules);
  const mshlCalc = getPlanPremiumAtAge(planById.mshl_base, anb, profile, rules);
  const cslCalc = getPlanPremiumAtAge(planById.ltc_csl_base, anb, profile, rules);
  const dpsInfo = getDPSSchedule(alb, rules);
  const hpsCalc = getPlanPremiumAtAge(planById.hps_statutory, anb, profile, rules);
  const mshlSubPct = Math.round((mshlCalc.subsidyRate || 0) * 1000) / 10;
  const cslStopAge = getCareShieldStopAge(profile, rules);
  const categories = [...new Set(data.plans.map((p) => p.category))];

  return (
    <div className="min-h-screen flex flex-col">
      {/* ===================================================================
          STICKY TOP BAR
          =================================================================== */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 shadow-sm no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white flex items-center justify-center font-extrabold text-sm shadow shrink-0" aria-hidden="true">
              SG
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
                  {data.meta.title}
                </h1>
                <Badge tone="teal">Independent · Unaffiliated</Badge>
                <Badge tone="slate">Data as of {data.meta.lastResearched}</Badge>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Post-1 Apr 2026 MOH Rider Rules · Verified Jun 2026 IP Schedules · Citizen &amp; PR Subsidies
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowProfileBar((v) => !v)}
              aria-expanded={showProfileBar}
              aria-label={showProfileBar ? 'Hide client profile controls' : 'Show client profile controls'}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              {showProfileBar ? 'Hide Profile' : 'Edit Profile'}
            </button>
            <button
              type="button"
              onClick={openJsonEditor}
              aria-label="Open live JSON data editor"
              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-teal-300 dark:border-teal-700 text-teal-800 dark:text-teal-200 bg-teal-50 dark:bg-teal-950/50 hover:bg-teal-100 dark:hover:bg-teal-900/60 transition"
            >
              Edit Data JSON
            </button>
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label={darkMode ? 'Switch to light colour theme' : 'Switch to dark colour theme'}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              {darkMode ? 'Light' : 'Dark'}
            </button>
          </div>
        </div>
      </header>

      {/* ===================================================================
          A. EDITABLE CLIENT PROFILE & HOUSEHOLD PCHI / AV / STATUTORY BAR
          =================================================================== */}
      {showProfileBar && (
        <section aria-label="Client profile controls" className="bg-slate-100/90 dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-800 no-print">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 space-y-3">
            {/* Row 1: Core Personal & Household PCHI / AV Inputs (B3, B8, D5, D6, C1) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 text-xs">
              <div className="flex flex-col gap-1">
                <label htmlFor="prof-age" className="font-semibold text-slate-700 dark:text-slate-300">
                  Age (last birthday)
                </label>
                <DraftNumberInput
                  id="prof-age"
                  value={profile.age}
                  min={21}
                  max={85}
                  onCommit={(v) => setProfile({ ...profile, age: v })}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold tabular-nums"
                />
                <span className="text-xs text-slate-500 dark:text-slate-400">= ANB {anb} for tables</span>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="prof-gender" className="font-semibold text-slate-700 dark:text-slate-300">Gender</label>
                <select
                  id="prof-gender"
                  value={profile.gender}
                  onChange={(e) => setProfile({ ...profile, gender: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                >
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="prof-residency" className="font-semibold text-slate-700 dark:text-slate-300">Residency</label>
                <select
                  id="prof-residency"
                  value={profile.residency}
                  onChange={(e) => setProfile({ ...profile, residency: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                >
                  <option value="PR">Singapore PR</option>
                  <option value="SC">Singapore Citizen</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="prof-income" className="font-semibold text-slate-700 dark:text-slate-300">Annual Income (S$)</label>
                <DraftNumberInput
                  id="prof-income"
                  value={profile.annualIncome}
                  min={0}
                  max={2000000}
                  onCommit={(v) => setProfile((prev) => ({
                    ...prev,
                    annualIncome: v,
                    householdIncome: prev.householdIncome === prev.annualIncome ? v : prev.householdIncome
                  }))}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold tabular-nums"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="prof-budget" className="font-semibold text-slate-700 dark:text-slate-300">Monthly Budget (S$)</label>
                <DraftNumberInput
                  id="prof-budget"
                  value={profile.monthlyBudget}
                  min={0}
                  max={50000}
                  onCommit={(v) => setProfile({ ...profile, monthlyBudget: v })}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold tabular-nums"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="prof-ward" className="font-semibold text-slate-700 dark:text-slate-300">Ward Preference</label>
                <select
                  id="prof-ward"
                  value={profile.wardPreference}
                  onChange={(e) => setProfile({ ...profile, wardPreference: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                >
                  <option value="Private">Private Hospital</option>
                  <option value="Public A">Public Class A</option>
                  <option value="Public B1">Public Class B1</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="prof-dep" className="font-semibold text-slate-700 dark:text-slate-300">Dependants</label>
                <select
                  id="prof-dep"
                  value={profile.dependants}
                  onChange={(e) => setProfile({ ...profile, dependants: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                >
                  <option value="none">None</option>
                  <option value="spouse">Spouse / Parents</option>
                  <option value="planning_children">Planning Children</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="prof-msv" className="font-semibold text-slate-700 dark:text-slate-300">MediSave Bal. (S$)</label>
                <DraftNumberInput
                  id="prof-msv"
                  value={profile.mediSaveBalance}
                  min={0}
                  max={200000}
                  onCommit={(v) => setProfile({ ...profile, mediSaveBalance: v })}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold tabular-nums"
                />
              </div>
            </div>

            {/* Row 2: Household PCHI, Home Annual Value, Rider Cohort & Rules Date (A1, D1, D2, D6) */}
            <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
              <div className="flex flex-col gap-1">
                <label htmlFor="prof-hh-inc" className="font-semibold text-slate-700 dark:text-slate-300">Household Annual Inc.</label>
                <DraftNumberInput
                  id="prof-hh-inc"
                  value={profile.householdIncome}
                  min={0}
                  max={5000000}
                  onCommit={(v) => setProfile({ ...profile, householdIncome: v })}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold tabular-nums"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="prof-hh-size" className="font-semibold text-slate-700 dark:text-slate-300">
                  Household Size (PCHI {fmtSGD(Math.round(pchi))})
                </label>
                <DraftNumberInput
                  id="prof-hh-size"
                  value={profile.householdSize}
                  min={1}
                  max={15}
                  onCommit={(v) => setProfile({ ...profile, householdSize: v })}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold tabular-nums"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="prof-av" className="font-semibold text-slate-700 dark:text-slate-300">Home Annual Value (AV)</label>
                <select
                  id="prof-av"
                  value={profile.homeAnnualValue}
                  onChange={(e) => setProfile({ ...profile, homeAnnualValue: Number(e.target.value) })}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                >
                  <option value={18000}>≤ S$21,000 (Full subsidy)</option>
                  <option value={25000}>S$21,001–S$31,000 (-10 pts)</option>
                  <option value={36000}>&gt; S$31,000 (0% subsidy)</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="prof-cohort" className="font-semibold text-slate-700 dark:text-slate-300">IP Rider Cohort</label>
                <select
                  id="prof-cohort"
                  value={profile.riderCohort}
                  onChange={(e) => setProfile({ ...profile, riderCohort: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                >
                  <option value="post_apr_2026">New Post-1 Apr 2026 Compliant</option>
                  <option value="legacy_before_27nov2025">Legacy (Bought &lt; 27 Nov 2025)</option>
                  <option value="legacy_transition_2028">Legacy (27 Nov 25–31 Mar 26 · 2028 move)</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="prof-rules-date" className="font-semibold text-slate-700 dark:text-slate-300">MOH Rules As Of</label>
                <select
                  id="prof-rules-date"
                  value={profile.rulesAsOf}
                  onChange={(e) => setProfile({ ...profile, rulesAsOf: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                >
                  <option value="2026-11">Current (Post-1 Jun 2026 Outpt Ded)</option>
                  <option value="2027-04">1 Apr 2027 (Phase 2 Class C Ded)</option>
                </select>
              </div>

              <div className="flex flex-col justify-end gap-1.5">
                <label htmlFor="prof-multi-prop" className="inline-flex items-center gap-2 cursor-pointer font-medium text-slate-700 dark:text-slate-300">
                  <input
                    id="prof-multi-prop"
                    type="checkbox"
                    checked={profile.ownsMultipleProperties}
                    onChange={(e) => setProfile({ ...profile, ownsMultipleProperties: e.target.checked })}
                    className="rounded text-teal-600"
                  />
                  <span>Owns &gt;1 Property (0% sub)</span>
                </label>
              </div>
            </div>

            {/* Row 3: Statutory Base Coverage Pills + Health/Smoker/Employer Toggles (C2, C3) */}
            <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold uppercase tracking-wide text-indigo-800 dark:text-indigo-300 mr-1">
                  {profile.residency === 'PR' ? 'SG PR' : 'SG Citizen'} Base Cover:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const allCoreOn = profile.hasMediShieldLife && profile.hasCareShieldLife && profile.hasDPS;
                    setProfile({ ...profile, hasMediShieldLife: !allCoreOn, hasCareShieldLife: !allCoreOn, hasDPS: !allCoreOn });
                  }}
                  aria-label="Toggle all three automatic Singapore statutory base schemes"
                  className={`px-2.5 py-1 rounded-lg font-bold border transition ${
                    profile.hasMediShieldLife && profile.hasCareShieldLife && profile.hasDPS
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {profile.hasMediShieldLife && profile.hasCareShieldLife && profile.hasDPS ? 'All Base: ON' : 'Enable All Base'}
                </button>

                {[
                  { key: 'hasMediShieldLife', label: `MediShield Life (${fmtSGD(mshlCalc.medisave)}/yr MSV)` },
                  { key: 'hasCareShieldLife', label: `CareShield Life — pays S$689/mth · ~${fmtSGD(cslCalc.medisave)}/yr (MSV)` },
                  { key: 'hasDPS', label: `DPS (${fmtSGD(dpsInfo.sumAssured)} · ${fmtSGD(dpsInfo.premium)}/yr OA)` },
                  { key: 'hasHPS', label: `HPS HDB (${fmtSGD(profile.hpsLoanShare)} · ~${fmtSGD(hpsCalc.cpfOA)}/yr OA)` }
                ].map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={Boolean(profile[item.key])}
                    onClick={() => setProfile({ ...profile, [item.key]: !profile[item.key] })}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold border transition ${
                      profile[item.key]
                        ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-900 dark:text-teal-200 border-teal-300 dark:border-teal-700'
                        : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700 line-through'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${profile[item.key] ? 'bg-emerald-500' : 'bg-slate-400'}`}></span>
                    {item.label}
                  </button>
                ))}
                {profile.hasHPS && (
                  <DraftNumberInput
                    id="prof-hps-loan"
                    ariaLabel="HDB Mortgage Loan Share covered by CPF HPS in SGD"
                    value={profile.hpsLoanShare}
                    min={50000}
                    max={1500000}
                    onCommit={(v) => setProfile({ ...profile, hpsLoanShare: v })}
                    className="w-24 px-2 py-1 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-800 font-bold tabular-nums"
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label htmlFor="prof-smoker" className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input id="prof-smoker" type="checkbox" checked={profile.smoker} onChange={(e) => setProfile({ ...profile, smoker: e.target.checked })} className="rounded text-teal-600" />
                  <span className={profile.smoker ? 'font-bold text-rose-700 dark:text-rose-400' : 'text-slate-700 dark:text-slate-300'}>
                    {profile.smoker ? 'Smoker (+25–65% load)' : 'Non-smoker'}
                  </span>
                </label>

                <label htmlFor="prof-preex" className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input id="prof-preex" type="checkbox" checked={profile.hasPreExisting} onChange={(e) => setProfile({ ...profile, hasPreExisting: e.target.checked })} className="rounded text-amber-600" />
                  <span className={profile.hasPreExisting ? 'font-bold text-amber-800 dark:text-amber-300' : 'text-slate-700 dark:text-slate-300'}>
                    Pre-Existing Condition
                  </span>
                </label>

                <label htmlFor="prof-emp-hosp" className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input id="prof-emp-hosp" type="checkbox" checked={profile.hasEmployerHosp} onChange={(e) => setProfile({ ...profile, hasEmployerHosp: e.target.checked })} className="rounded text-indigo-600" />
                  <span className={profile.hasEmployerHosp ? 'font-semibold text-indigo-800 dark:text-indigo-300' : 'text-slate-700 dark:text-slate-300'}>
                    Employer Hosp {profile.hasEmployerHosp ? '(Tier 1)' : ''}
                  </span>
                </label>
                {profile.hasEmployerHosp && (
                  <DraftNumberInput
                    id="prof-emp-cap"
                    ariaLabel="Employer Group Hospitalisation cap in SGD"
                    value={profile.employerHospLimit}
                    min={5000}
                    max={500000}
                    onCommit={(v) => setProfile({ ...profile, employerHospLimit: v })}
                    className="w-24 px-2 py-1 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-800 font-bold tabular-nums"
                  />
                )}

                <label htmlFor="prof-emp-term" className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input id="prof-emp-term" type="checkbox" checked={profile.hasEmployerTermCI} onChange={(e) => setProfile({ ...profile, hasEmployerTermCI: e.target.checked })} className="rounded text-teal-600" />
                  <span className="text-slate-700 dark:text-slate-300">Employer Term/CI</span>
                </label>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ===================================================================
          MAIN CONTAINER: KPI ROW + ACCESSIBLE TABS
          =================================================================== */}
      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 flex-1 space-y-5">
        {/* B. KPI ROW (B18, C5, C6) */}
        <section aria-label="Portfolio key metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* KPI 1: Total Annual Premium */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">Annual Premium</span>
              <button
                type="button"
                onClick={() => { setMatrixDataFilter('estimate'); setActiveTab('matrix'); }}
                className="text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/60 px-2 py-0.5 rounded-full hover:underline"
              >
                {financials.estimateCount} of {financials.totalPlanCount} EST
              </button>
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
                {fmtSGD(financials.recurringTotal)}
              </span>
              <span className="text-xs text-slate-600 dark:text-slate-400">/ yr</span>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-xs font-semibold tabular-nums">
              <span className="text-teal-800 dark:text-teal-300">
                Cash: {fmtSGD(financials.cash)} ({fmtSGD(Math.round(financials.cash / 12))}/m)
              </span>
              <span className="text-blue-800 dark:text-blue-300">MediSave: {fmtSGD(financials.medisave)}</span>
              {financials.cpfOA > 0 && <span className="text-indigo-700 dark:text-indigo-300">CPF OA: {fmtSGD(financials.cpfOA)}</span>}
            </div>
            {financials.singleCash > 0 && (
              <div className="mt-1.5 text-xs text-amber-800 dark:text-amber-300 font-medium">
                + {fmtSGD(financials.singleCash)} one-off 3-yr maternity premium
              </div>
            )}
          </div>

          {/* KPI 2: Sum Assured by Category */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">Total Sum Assured</span>
            <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs tabular-nums">
              <div>
                <div className="text-slate-600 dark:text-slate-400">Hospital Cap</div>
                <div className="font-bold text-slate-900 dark:text-white">{fmtSGD(financials.hospitalLimit)}/yr</div>
              </div>
              <div>
                <div className="text-slate-600 dark:text-slate-400">Death / TPD</div>
                <div className="font-bold text-slate-900 dark:text-white">
                  {fmtSGD(financials.totalDeathTPD)} ({fmtMultiple(financials.deathMultipleActual)})
                </div>
              </div>
              <div>
                <div className="text-slate-600 dark:text-slate-400">Critical Illness</div>
                <div className="font-bold text-slate-900 dark:text-white">
                  {fmtSGD(financials.totalCI)} ({fmtMultiple(financials.ciMultipleActual)})
                </div>
              </div>
              <div>
                <div className="text-slate-600 dark:text-slate-400">DI / LTC Monthly</div>
                <div className="font-bold text-slate-900 dark:text-white">
                  {fmtSGD(financials.monthlyDI)} / {fmtSGD(financials.monthlyLTC)}
                </div>
              </div>
            </div>
          </div>

          {/* KPI 3: Coverage-Gap Score with Adequacy Shortfall Count (B1, B2, C5) */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">Coverage Score</span>
              <Badge tone={coverageScore >= 85 && shortfallCount === 0 ? 'emerald' : coverageScore >= 50 ? 'amber' : 'rose'}>
                {shortfallCount === 0 && coverageScore >= 85 ? 'Benchmarks Met' : `${shortfallCount} shortfall${shortfallCount === 1 ? '' : 's'}`}
              </Badge>
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">{coverageScore}</span>
              <span className="text-xs text-slate-600 dark:text-slate-400">/ 100 (adequacy-weighted)</span>
            </div>
            <div className="mt-2.5 h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                style={{ width: `${coverageScore}%` }}
                className={`h-full rounded-full transition-all duration-300 ${coverageScore >= 85 && shortfallCount === 0 ? 'bg-emerald-500' : coverageScore >= 50 ? 'bg-amber-500' : 'bg-rose-500'}`}
              ></div>
            </div>
            <div className="mt-2 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
              <span>{Object.values(regionStatuses).filter((r) => r.level === 'covered').length} Covered</span>
              <span>{Object.values(regionStatuses).filter((r) => r.level === 'partial').length} Partial</span>
              <span className="text-rose-700 dark:text-rose-400 font-semibold">{Object.values(regionStatuses).filter((r) => r.level === 'gap').length} Gaps</span>
            </div>
          </div>

          {/* KPI 4: Premium % of Income & Budget */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">Premium % Income</span>
              <Badge tone={financials.cashPctIncome <= 8 ? 'emerald' : financials.cashPctIncome <= 10 ? 'amber' : 'rose'}>
                {financials.cashPctIncome <= 10 ? 'Within ≤10% rule' : 'Above 10%'}
              </Badge>
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
                {financials.cashPctIncome.toFixed(1)}%
              </span>
              <span className="text-xs text-slate-600 dark:text-slate-400">
                cash ({financials.totalPctIncome.toFixed(1)}% total)
              </span>
            </div>
            <div className="mt-2 text-xs space-y-1 text-slate-700 dark:text-slate-300 tabular-nums">
              <div className="flex justify-between">
                <span>Cash vs Budget:</span>
                <span className={financials.cash <= financials.annualBudget ? 'font-bold text-emerald-700 dark:text-emerald-400' : 'font-bold text-rose-700 dark:text-rose-400'}>
                  {fmtSGD(Math.round(financials.cash / 12))} / {fmtSGD(profile.monthlyBudget)}/m
                </span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>AWL (ANB {anb}):</span>
                <span>{fmtSGD(currentAWL)}/yr IP + S$600 LTC</span>
              </div>
            </div>
          </div>
        </section>

        {/* ACCESSIBLE TAB NAVIGATION (E2: role="tablist", role="tab", Arrow keys) */}
        <nav
          role="tablist"
          aria-label="Dashboard sections"
          className="flex gap-1 overflow-x-auto pb-1 border-b border-slate-200 dark:border-slate-800 no-print"
        >
          {TABS.map((t, idx) => (
            <button
              key={t.id}
              ref={(el) => { tabRefs.current[idx] = el; }}
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={activeTab === t.id}
              aria-controls={`panel-${t.id}`}
              tabIndex={activeTab === t.id ? 0 : -1}
              onClick={() => setActiveTab(t.id)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={`px-3 py-2 text-xs font-semibold rounded-t-xl whitespace-nowrap transition border-b-2 ${
                activeTab === t.id
                  ? 'border-teal-600 text-teal-800 dark:text-teal-200 bg-teal-50 dark:bg-teal-950/50'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        {/* ===================================================================
            TAB 1: BODY MAP (C) + PORTFOLIO BUILDER (E)
            =================================================================== */}
        {activeTab === 'overview' && (
          <div role="tabpanel" id="panel-overview" aria-labelledby="tab-overview" className="space-y-5">
            {/* Updated 1 Apr 2026 Rider Reform + Citizen/PR Subsidies Callout (A10, A11, A12, A15, C4) */}
            <div className="p-4 rounded-2xl bg-gradient-to-r from-teal-50 via-white to-blue-50 dark:from-teal-950/40 dark:via-slate-900 dark:to-blue-950/30 border border-teal-200/80 dark:border-teal-900/70">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs leading-relaxed">
                <div>
                  <div className="font-bold text-teal-900 dark:text-teal-300 mb-1">
                    MOH IP Rider Reform (Announced 26 Nov 2025 · Eff. 1 Apr 2026)
                  </div>
                  <p className="text-slate-700 dark:text-slate-300">
                    New riders cannot cover minimum IP deductibles (S$3,500 Private/A; S$2,500 B1; S$2,000 B2/Non-Sub Day Surg; S$1,500 C/Sub Day Surg) and carry a ≥S$6,000 panel co-pay cap; premiums are <strong>about 30% lower than existing maximum-coverage riders (MOH)</strong>. Legacy riders bought <strong>before 27 Nov 2025</strong> continue at insurer discretion; those bought <strong>27 Nov 2025–31 Mar 2026</strong> must move to compliant riders by first renewal after <strong>1 Apr 2028</strong>.
                  </p>
                </div>
                <div>
                  <div className="font-bold text-blue-900 dark:text-blue-300 mb-1">Citizen vs PR Subsidies &amp; Pro-Ration</div>
                  <p className="text-slate-700 dark:text-slate-300">
                    At PCHI {fmtSGD(Math.round(pchi))}/mth, Public B2/C hospital subsidies are <strong>{prB2CRate}% for PR</strong> vs <strong>{scB2CRate}% for Citizen</strong> (tiered by income, not strictly half). On MediShield Life alone, PRs are also pro-rated to <strong>50% ward / 60% surgical even in B2/C</strong> (vs 100% SC), making a Standard B1 or Public A IP significantly more valuable for PRs.
                  </p>
                </div>
                <div>
                  <div className="font-bold text-indigo-900 dark:text-indigo-300 mb-1">
                    Active {profile.residency === 'PR' ? 'SG PR' : 'SG Citizen'} Statutory Base
                  </div>
                  <p className="text-slate-700 dark:text-slate-300">
                    <strong>MediShield Life:</strong> {profile.hasMediShieldLife ? `${fmtSGD(mshlCalc.medisave)}/yr MSV (${mshlSubPct}% subsidy)` : 'OFF'} ·{' '}
                    <strong>CareShield Life:</strong> {profile.hasCareShieldLife ? `pays S$689/mth · ~${fmtSGD(cslCalc.medisave)}/yr MSV (to age ${cslStopAge})` : 'OFF'} ·{' '}
                    <strong>DPS:</strong> {profile.hasDPS ? `${fmtSGD(dpsInfo.sumAssured)} (${fmtSGD(dpsInfo.premium)}/yr OA)` : 'OFF'}
                    {profile.hasHPS ? ` · HPS: ${fmtSGD(profile.hpsLoanShare)} (OA)` : ''}.
                  </p>
                </div>
              </div>
            </div>

            {/* C. BODY SILHOUETTE + ANATOMICAL SIDE PANEL */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-5 p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Interactive Body Coverage Map</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mb-3">
                    Click or Tab+Enter any region to inspect payouts, adequacy shortfalls &amp; exclusions
                  </p>
                  <BodySilhouetteSVG
                    regionStatuses={regionStatuses}
                    selectedRegionId={selectedRegionId}
                    onSelectRegion={setSelectedRegionId}
                    darkMode={darkMode}
                  />
                </div>
                <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-1.5">
                  {data.anatomicalRegions.map((r) => {
                    const st = regionStatuses[r.id]?.level || 'gap';
                    const dot = st === 'covered' ? 'bg-emerald-500' : st === 'partial' ? 'bg-amber-500' : 'bg-rose-500';
                    const active = selectedRegionId === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setSelectedRegionId(r.id)}
                        aria-pressed={active}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900 dark:bg-teal-600 dark:border-teal-500'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full ${dot}`} aria-hidden="true"></span>
                        {r.shortLabel}
                        <span className="sr-only">: {st === 'covered' ? 'covered' : st === 'partial' ? 'partial cover or shortfall' : 'gap'}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-7 p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
                <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white">{selectedRegionMeta.label}</h3>
                    <StatusPill level={selectedRegionStatus.level} />
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 mt-1">{selectedRegionStatus.headline}</p>
                </div>

                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">Key Risks &amp; Conditions</div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedRegionMeta.conditions.map((cond, idx) => (
                      <Badge key={idx} tone="slate">{cond}</Badge>
                    ))}
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 mt-2 leading-relaxed">{selectedRegionMeta.whyItMatters}</p>
                </div>

                <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                  <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200 mb-1.5">
                    Policies in Your Portfolio That Pay ({selectedRegionStatus.payingPolicies.length})
                  </div>
                  {selectedRegionStatus.payingPolicies.length > 0 ? (
                    <ul className="space-y-1 text-xs text-emerald-950 dark:text-emerald-100 list-disc list-inside">
                      {selectedRegionStatus.payingPolicies.map((pol, i) => <li key={i}>{pol}</li>)}
                    </ul>
                  ) : (
                    <p className="text-xs italic text-emerald-900/80 dark:text-emerald-200/80">
                      No active policies cover this region — enable SG/PR statutory base schemes or select private plans below.
                    </p>
                  )}
                </div>

                {selectedRegionStatus.gaps.length > 0 && (
                  <div className="p-3.5 rounded-xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900">
                    <div className="text-xs font-bold text-rose-900 dark:text-rose-200 mb-1.5">
                      Active Gaps &amp; Adequacy Shortfalls ({selectedRegionStatus.gaps.length})
                    </div>
                    <ul className="space-y-1 text-xs text-rose-950 dark:text-rose-100 list-disc list-inside">
                      {selectedRegionStatus.gaps.map((g, i) => <li key={i}>{g}</li>)}
                    </ul>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                    <div className="font-bold text-slate-900 dark:text-slate-100 mb-1">Waiting Periods</div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{selectedRegionMeta.keyWaitingPeriods}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                    <div className="font-bold text-slate-900 dark:text-slate-100 mb-1">Key Exclusions</div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{selectedRegionMeta.commonExclusions}</p>
                  </div>
                </div>
              </div>
            </div>

            {/* E. LIVE PORTFOLIO BUILDER WITH LAYER 0 STATUTORY CARDS */}
            <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Interactive Portfolio Builder</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Toggle Layer 0 statutory schemes and pick commercial plans to recalculate body-map adequacy, MediSave vs Cash &amp; shortfalls live
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => loadPreset('balanced_pr')} className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 hover:bg-teal-700 text-white transition">Preset: Balanced PR (Public A)</button>
                  <button type="button" onClick={() => loadPreset('private_2026')} className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition">Preset: Private + Rider</button>
                  <button type="button" onClick={() => loadPreset('lean_b1')} className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition">Preset: Standard B1 + BTIR</button>
                  <button type="button" onClick={() => loadPreset('statutory_only')} className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-200 transition">Statutory Only (Show Gaps)</button>
                </div>
              </div>

              {/* Layer 0: Singapore Citizen / PR Base Statutory Schemes (C2, C3, D3) */}
              <div className="p-4 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-indigo-950 dark:text-indigo-200">
                      Layer 0 — {profile.residency === 'PR' ? 'Singapore PR' : 'Singapore Citizen'} National Statutory Base Coverage
                    </div>
                    <div className="text-xs text-indigo-800 dark:text-indigo-300">
                      PCHI {fmtSGD(Math.round(pchi))}/mth · Home AV {profile.homeAnnualValue <= 21000 ? '≤S$21k' : profile.homeAnnualValue <= 31000 ? 'S$21–31k (-10 pts)' : '>S$31k (0%)'} · Public B2/C subsidy: {prB2CRate}% PR vs {scB2CRate}% SC
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="inline-flex rounded-lg bg-white dark:bg-slate-900 p-0.5 border border-indigo-200 dark:border-indigo-800 text-xs font-semibold">
                      <button type="button" onClick={() => setProfile({ ...profile, residency: 'PR' })} className={`px-2.5 py-1 rounded-md transition ${profile.residency === 'PR' ? 'bg-indigo-600 text-white' : 'text-slate-700 dark:text-slate-300'}`}>SG PR</button>
                      <button type="button" onClick={() => setProfile({ ...profile, residency: 'SC' })} className={`px-2.5 py-1 rounded-md transition ${profile.residency === 'SC' ? 'bg-indigo-600 text-white' : 'text-slate-700 dark:text-slate-300'}`}>Citizen</button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const anyOff = !profile.hasMediShieldLife || !profile.hasCareShieldLife || !profile.hasDPS;
                        setProfile({ ...profile, hasMediShieldLife: anyOff, hasCareShieldLife: anyOff, hasDPS: anyOff });
                      }}
                      className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/50"
                    >
                      {!profile.hasMediShieldLife || !profile.hasCareShieldLife || !profile.hasDPS ? 'Turn All Base ON' : 'Turn All Base OFF'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {[
                    {
                      key: 'hasMediShieldLife',
                      title: 'MediShield Life',
                      sub: `${fmtSGD(mshlCalc.medisave)}/yr MediSave · S$200k/yr B2/C`,
                      note: mshlSubPct > 0 ? `${mshlSubPct}% ${profile.residency} subsidy applied (gross ${fmtSGD(mshlCalc.grossMSHL)})` : `0% subsidy (gross ${fmtSGD(mshlCalc.grossMSHL)}/yr)`
                    },
                    {
                      key: 'hasCareShieldLife',
                      title: profile.age >= 47 ? 'CareShield / ElderShield' : 'CareShield Life',
                      sub: `Pays S$689/mth · ~${fmtSGD(cslCalc.medisave)}/yr MediSave`,
                      note: profile.age >= 47
                        ? `Pre-1980 optional cohort · payable to age ${cslStopAge}`
                        : `Auto @ 30 · payable to age ${cslStopAge} (+4%/yr)`
                    },
                    {
                      key: 'hasDPS',
                      title: 'DPS (CPF / GE)',
                      sub: `${fmtSGD(dpsInfo.premium)}/yr CPF OA · ${fmtSGD(dpsInfo.sumAssured)} SA`,
                      note: 'Auto-enrolled on 1st working CPF'
                    },
                    {
                      key: 'hasHPS',
                      title: 'HPS (HDB Mortgage)',
                      sub: `~${fmtSGD(hpsCalc.cpfOA)}/yr CPF OA · ${fmtSGD(profile.hpsLoanShare)}`,
                      note: 'Mandatory if using CPF for HDB loan'
                    }
                  ].map((card) => {
                    const isOn = Boolean(profile[card.key]);
                    return (
                      <button
                        key={card.key}
                        type="button"
                        role="switch"
                        aria-checked={isOn}
                        aria-label={`Toggle ${card.title}`}
                        onClick={() => setProfile({ ...profile, [card.key]: !isOn })}
                        className={`text-left p-3 rounded-xl border transition flex items-start justify-between gap-2 ${
                          isOn
                            ? 'bg-white dark:bg-slate-900 border-teal-400 dark:border-teal-700 shadow-sm'
                            : 'bg-slate-100/80 dark:bg-slate-900/40 border-slate-300 dark:border-slate-800 opacity-75'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 dark:text-white">{card.title}</div>
                          <div className="text-xs font-semibold text-teal-800 dark:text-teal-300 tabular-nums mt-0.5">{card.sub}</div>
                          <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{card.note}</div>
                        </div>
                        <span className={`shrink-0 mt-0.5 inline-flex items-center w-9 h-5 rounded-full p-0.5 transition-colors ${isOn ? 'bg-teal-600' : 'bg-slate-400 dark:bg-slate-700'}`} aria-hidden="true">
                          <span className={`w-4 h-4 rounded-full bg-white shadow transform transition-transform ${isOn ? 'translate-x-4' : 'translate-x-0'}`}></span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 9 Commercial Portfolio Slots */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {[
                  { key: 'ip', label: '1. Integrated Shield Plan (Base)', cat: 'Hospitalisation (IP)', noneLabel: profile.hasMediShieldLife ? 'None — MediShield Life Base Only' : 'None — No Hospitalisation Cover' },
                  { key: 'rider', label: '2. IP Rider (Post-1 Apr 2026, Cash)', cat: 'IP Rider (Post-1 Apr 2026)', noneLabel: 'None — No IP Rider' },
                  { key: 'ci', label: '3. Critical Illness (Cash)', cat: 'Critical Illness', noneLabel: 'None — No CI Cover' },
                  { key: 'term', label: '4. Term Life & TPD (Cash)', cat: 'Term Life & TPD', noneLabel: (profile.hasDPS || profile.hasHPS) ? 'None — Statutory DPS/HPS Only' : 'None — No Term Cover' },
                  { key: 'wholeLife', label: '5. Whole Life (Comparison Only)', cat: 'Whole Life (Comparison Only)', noneLabel: 'None (Recommended for BTIR)' },
                  { key: 'di', label: '6. Disability Income (Cash)', cat: 'Disability Income', noneLabel: 'None — No DI Cover' },
                  { key: 'ltcSupp', label: '7. CareShield Supplement (≤S$600 MediSave)', cat: 'Long-Term Care', noneLabel: profile.hasCareShieldLife ? 'None — CareShield Life Base Only' : 'None — No LTC Cover' },
                  { key: 'pa', label: '8. Personal Accident (Cash)', cat: 'Personal Accident', noneLabel: 'None — No PA Cover' },
                  { key: 'female', label: '9. Female Cancer / Maternity Plan', cat: 'Female & Maternity', noneLabel: 'None — No Female/Maternity Add-on' }
                ].map((slot) => {
                  const options = data.plans.filter((p) => p.category === slot.cat && !p.isStatutory);
                  const chosen = portfolio[slot.key] !== 'none' ? planById[portfolio[slot.key]] : null;
                  const calc = chosen ? getPlanPremiumAtAge(chosen, anb, profile, rules) : null;
                  const selId = `slot-${slot.key}`;
                  return (
                    <div key={slot.key} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex flex-col justify-between gap-2">
                      <div>
                        <label htmlFor={selId} className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                          {slot.label}
                        </label>
                        <select
                          id={selId}
                          value={portfolio[slot.key]}
                          onChange={(e) => setPortfolio({ ...portfolio, [slot.key]: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                        >
                          <option value="none">{slot.noneLabel}</option>
                          {options.map((opt) => {
                            const c = getPlanPremiumAtAge(opt, anb, profile, rules);
                            const tag = c.quality === 'estimate' ? ' [EST]' : '';
                            return (
                              <option key={opt.id} value={opt.id}>
                                {opt.planName} — {fmtSGD(c.total)}{opt.paymentMode === 'single_cash' ? ' once' : '/yr'}{tag}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                      {chosen && calc && (
                        <div className="flex flex-wrap items-center justify-between gap-1 text-xs pt-1 border-t border-slate-200/80 dark:border-slate-700">
                          <span className="font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                            {calc.medisave > 0 ? `MSV ${fmtSGD(calc.medisave)}` : ''}
                            {calc.medisave > 0 && calc.cash > 0 ? ' + ' : ''}
                            {calc.cash > 0 ? `Cash ${fmtSGD(calc.cash)}` : ''}
                            {calc.singleCash > 0 ? `Single ${fmtSGD(calc.singleCash)}` : ''}
                          </span>
                          <DataTag quality={calc.quality} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Live Overlaps, Adequacy Shortfalls & Smart Alerts */}
              {alerts.length > 0 && (
                <div className="space-y-2 pt-2">
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                    Live Adequacy Benchmarks, Overlaps &amp; Rules Check ({alerts.length})
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {alerts.map((al, idx) => (
                      <div
                        key={idx}
                        className={`p-3 rounded-xl border text-xs leading-relaxed ${
                          al.tone === 'rose'
                            ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900 text-rose-950 dark:text-rose-100'
                            : al.tone === 'amber'
                            ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-950 dark:text-amber-100'
                            : 'bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900 text-blue-950 dark:text-blue-100'
                        }`}
                      >
                        <div className="font-bold mb-0.5">{al.title}</div>
                        <div>{al.text}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {/* ===================================================================
            TAB 2: COVERAGE MATRIX (D)
            =================================================================== */}
        {activeTab === 'matrix' && (
          <section role="tabpanel" id="panel-matrix" aria-labelledby="tab-matrix" className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Full Coverage Matrix ({matrixPlans.length} of {data.plans.length} Plans · ANB {anb})
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Includes all 7 Standard IPs, all 7 Private/A/B1 IP insurers, post-1 Apr 2026 riders, and commercial Term/CI/DI/PA/LTC/Maternity options. Click any row for full age curves, CBP/NCD notes &amp; official sources.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
              <div>
                <label htmlFor="mat-search" className="sr-only">Search plans or exclusions</label>
                <input
                  id="mat-search"
                  type="search"
                  placeholder="Search plan, insurer, exclusion…"
                  value={matrixSearch}
                  onChange={(e) => setMatrixSearch(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label htmlFor="mat-cat" className="sr-only">Filter by category</label>
                <select id="mat-cat" value={matrixCat} onChange={(e) => setMatrixCat(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold">
                  <option value="ALL">All Categories ({data.plans.length})</option>
                  {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="mat-ins" className="sr-only">Filter by insurer</label>
                <select id="mat-ins" value={matrixInsurer} onChange={(e) => setMatrixInsurer(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold">
                  <option value="ALL">All 14 Providers</option>
                  {Object.entries(data.insurers).map(([id, ins]) => (
                    <option key={id} value={id}>{ins.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="mat-qual" className="sr-only">Filter by data quality</label>
                <select id="mat-qual" value={matrixDataFilter} onChange={(e) => setMatrixDataFilter(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold">
                  <option value="ALL">All Data (PUB + EST)</option>
                  <option value="published">Published Official Schedules (PUB)</option>
                  <option value="estimate">Indicative Estimates (EST)</option>
                </select>
              </div>
              <div>
                <label htmlFor="mat-sort" className="sr-only">Sort matrix rows</label>
                <select id="mat-sort" value={matrixSort} onChange={(e) => setMatrixSort(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold">
                  <option value="cat">Sort: Category</option>
                  <option value="prem_asc">Sort: Lowest Premium</option>
                  <option value="prem_desc">Sort: Highest Premium</option>
                  <option value="cash_asc">Sort: Lowest Cash</option>
                  <option value="strength_desc">Sort: Insurer Strength</option>
                  <option value="breadth_desc">Sort: Coverage Breadth</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700 uppercase text-slate-600 dark:text-slate-400">
                    <th className="py-2.5 pr-3">Plan &amp; Insurer</th>
                    <th className="py-2.5 px-2">Category</th>
                    <th className="py-2.5 px-2">Sum Assured / Tier</th>
                    <th className="py-2.5 px-2 text-right">Total (ANB {anb})</th>
                    <th className="py-2.5 px-2 text-right">MediSave / Cash</th>
                    <th className="py-2.5 px-2">Data</th>
                    <th className="py-2.5 pl-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                  {matrixPlans.map((p) => {
                    const expanded = expandedPlanId === p.id;
                    return (
                      <React.Fragment key={p.id}>
                        <tr
                          onClick={() => setExpandedPlanId(expanded ? null : p.id)}
                          className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                        >
                          <td className="py-3 pr-3">
                            <button
                              type="button"
                              aria-expanded={expanded}
                              aria-controls={`plan-detail-${p.id}`}
                              onClick={(e) => { e.stopPropagation(); setExpandedPlanId(expanded ? null : p.id); }}
                              className="font-bold text-left text-slate-900 dark:text-white hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600 rounded"
                            >
                              <span aria-hidden="true">{expanded ? '▾ ' : '▸ '}</span>{p.planName}
                            </button>
                            <div className="text-slate-600 dark:text-slate-400">
                              {p.insurerObj.name} · {p.insurerObj.rating}
                              {p.insurerObj.cbp && <Badge tone="amber" className="ml-1.5">CBP</Badge>}
                            </div>
                          </td>
                          <td className="py-3 px-2">
                            <div className="font-semibold text-slate-800 dark:text-slate-200">{p.category}</div>
                            <div className="text-slate-600 dark:text-slate-400">{p.subCategory}</div>
                          </td>
                          <td className="py-3 px-2 max-w-[200px] text-slate-700 dark:text-slate-300">{p.sumAssuredDisplay}</td>
                          <td className="py-3 px-2 text-right font-bold text-slate-900 dark:text-white">
                            {fmtSGD(p.calc.total)}{p.paymentMode === 'single_cash' ? ' once' : '/yr'}
                          </td>
                          <td className="py-3 px-2 text-right">
                            {p.calc.medisave > 0 && <div className="text-blue-800 dark:text-blue-300">MSV {fmtSGD(p.calc.medisave)}</div>}
                            {p.calc.cash > 0 && <div className="text-teal-800 dark:text-teal-300">Cash {fmtSGD(p.calc.cash)}</div>}
                            {p.calc.cpfOA > 0 && <div className="text-indigo-700 dark:text-indigo-300">OA {fmtSGD(p.calc.cpfOA)}</div>}
                            {p.calc.singleCash > 0 && <div className="text-amber-800 dark:text-amber-300">Single {fmtSGD(p.calc.singleCash)}</div>}
                          </td>
                          <td className="py-3 px-2"><DataTag quality={p.calc.quality} /></td>
                          <td className="py-3 pl-2 text-right" onClick={(e) => e.stopPropagation()}>
                            {!p.isStatutory ? (
                              <button
                                type="button"
                                onClick={() => addToPortfolio(p)}
                                className="px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold"
                              >
                                Select
                              </button>
                            ) : (
                              <Badge tone="indigo">Layer 0</Badge>
                            )}
                          </td>
                        </tr>
                        {expanded && (
                          <tr id={`plan-detail-${p.id}`} className="bg-slate-50/90 dark:bg-slate-800/40">
                            <td colSpan={7} className="p-4">
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs leading-relaxed">
                                <div className="space-y-1.5">
                                  <div><strong>CDL / Non-CDL:</strong> {p.cdlMultiple || 'N/A'} {p.nonCdlCover ? `· Non-CDL: ${p.nonCdlCover}` : ''}</div>
                                  {p.waitingPeriod && <div><strong>Waiting Period:</strong> {p.waitingPeriod}</div>}
                                  {p.keyExclusions && <div><strong>Key Exclusions:</strong> {p.keyExclusions}</div>}
                                  {p.panelAndPreAuth && <div><strong>Panel &amp; Pre-Auth:</strong> {p.panelAndPreAuth}</div>}
                                  {p.ncdNote && <div className="text-amber-900 dark:text-amber-200"><strong>CBP / NCD Note:</strong> {p.ncdNote}</div>}
                                  {p.estimateRange && <div className="text-amber-800 dark:text-amber-300"><strong>Pricing Note:</strong> {p.estimateRange}</div>}
                                </div>
                                <div className="space-y-2">
                                  <div className="font-bold text-slate-900 dark:text-white">Published / Projected Age Curve (ANB)</div>
                                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 tabular-nums">
                                    {['33', '35', '40', '50', '60', '70', '80', '85', '90'].map((ageK) => {
                                      const v = p.premiumsByAge?.[ageK];
                                      if (v === undefined) return null;
                                      return (
                                        <div key={ageK} className="px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                                          <div className="text-slate-500 dark:text-slate-400">ANB {ageK}</div>
                                          <div className="font-bold text-slate-900 dark:text-white">{fmtSGD(v)}</div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                  <div>
                                    <SafeLink href={p.sourceUrl} className="text-teal-700 dark:text-teal-300 hover:underline font-semibold">
                                      Source: {p.sourceName || p.sourceUrl || 'not recorded'}{sanitizeUrl(p.sourceUrl) ? ' ↗' : ''}
                                    </SafeLink>
                                    {p.asOf && <span className="text-slate-500 ml-2">(as of {p.asOf})</span>}
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* ===================================================================
            TAB 3: CUSTOMISABLE RANKING (F + B19 DYNAMIC PRICE SCORING)
            =================================================================== */}
        {activeTab === 'ranking' && (
          <div role="tabpanel" id="panel-ranking" aria-labelledby="tab-ranking" className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-4 p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4 h-fit">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Customise Ranking Weights</h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Price scores are computed dynamically from live ANB {anb} premiums (never hard-coded).
                </p>
              </div>
              <div>
                <label htmlFor="rank-cat" className="block text-xs font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">Rank Category</label>
                <select
                  id="rank-cat"
                  value={rankCategory}
                  onChange={(e) => setRankCategory(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  <option value="Private IPs">Private Hospital IPs (7 Insurers)</option>
                  <option value="Public A IPs">Public Class A IPs (7 Insurers)</option>
                  <option value="Public B1 IPs">Public Class B1 IPs</option>
                  <option value="Standard IPs">Standard IPs (MOH Class B1 — All 7)</option>
                  <option value="IP Rider (Post-1 Apr 2026)">Post-1 Apr 2026 IP Riders</option>
                  <option value="Critical Illness">Critical Illness Plans</option>
                  <option value="Term Life & TPD">Term Life &amp; TPD</option>
                  <option value="Disability Income">Disability Income</option>
                  <option value="Long-Term Care">CareShield Supplements</option>
                  <option value="Personal Accident">Personal Accident</option>
                  <option value="Female & Maternity">Female &amp; Maternity Plans</option>
                </select>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => setWeights({ price: 25, breadth: 25, claimsFlexibility: 20, strength: 15, stability: 15 })} className="px-2.5 py-1 text-xs font-semibold rounded bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-200">Balanced</button>
                <button type="button" onClick={() => setWeights({ price: 50, breadth: 15, claimsFlexibility: 10, strength: 10, stability: 15 })} className="px-2.5 py-1 text-xs font-semibold rounded bg-slate-100 dark:bg-slate-800">Price First</button>
                <button type="button" onClick={() => setWeights({ price: 10, breadth: 35, claimsFlexibility: 35, strength: 10, stability: 10 })} className="px-2.5 py-1 text-xs font-semibold rounded bg-slate-100 dark:bg-slate-800">Claims &amp; Breadth</button>
                <button type="button" onClick={() => setWeights({ price: 10, breadth: 15, claimsFlexibility: 15, strength: 30, stability: 30 })} className="px-2.5 py-1 text-xs font-semibold rounded bg-slate-100 dark:bg-slate-800">Strength &amp; Stability</button>
              </div>

              <div className="space-y-3 pt-1">
                {[
                  { key: 'price', label: 'Computed Price Competitiveness', hint: `Derived live from ANB ${anb} premium` },
                  { key: 'breadth', label: 'Coverage Breadth', hint: 'Annual limits, CDL/Non-CDL, early stages' },
                  { key: 'claimsFlexibility', label: 'Claims Flexibility', hint: 'Panel size, pre-auth, ADL/own-occ triggers' },
                  { key: 'strength', label: 'Insurer Financial Strength', hint: 'Published credit rating & scale' },
                  { key: 'stability', label: 'Premium Stability', hint: 'Community-rated vs CBP & repricing record' }
                ].map((w) => {
                  const totalW = Object.values(weights).reduce((a, b) => a + b, 0) || 1;
                  const pct = Math.round((weights[w.key] / totalW) * 100);
                  const wId = `weight-${w.key}`;
                  return (
                    <div key={w.key}>
                      <div className="flex justify-between text-xs mb-1">
                        <label htmlFor={wId} className="font-semibold text-slate-800 dark:text-slate-200">{w.label}</label>
                        <span className="font-bold tabular-nums text-teal-800 dark:text-teal-300">{pct}%</span>
                      </div>
                      <input
                        id={wId}
                        type="range"
                        min="0"
                        max="100"
                        value={weights[w.key]}
                        onChange={(e) => setWeights({ ...weights, [w.key]: Number(e.target.value) })}
                        className="w-full accent-teal-600 cursor-pointer"
                      />
                      <div className="text-xs text-slate-500 dark:text-slate-400">{w.hint}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-8 space-y-3">
              {rankedPlans.map((p, idx) => (
                <div key={p.id} className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-extrabold text-sm shrink-0 ${
                        idx === 0 ? 'bg-teal-600 text-white' : idx === 1 ? 'bg-slate-800 text-white dark:bg-slate-700' : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200'
                      }`}>
                        #{idx + 1}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{p.planName}</h3>
                          <DataTag quality={p.calc.quality} />
                          {p.unavailableAtAge && <Badge tone="rose">Not offered at ANB {anb}</Badge>}
                          {p.insurerObj.cbp && <Badge tone="amber">CBP</Badge>}
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                          {p.insurerObj.name} · {p.insurerObj.rating} · {p.sumAssuredDisplay}
                        </div>
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="text-xl font-extrabold text-teal-800 dark:text-teal-300">
                        {p.weightedScore}<span className="text-xs font-medium text-slate-500">/100</span>
                      </div>
                      <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {fmtSGD(p.calc.total)}{p.paymentMode === 'single_cash' ? ' once' : '/yr'}
                      </div>
                    </div>
                  </div>
                  <p className="mt-2.5 text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-200/70 dark:border-slate-700">
                    <strong>Why #{idx + 1}: </strong>{p.rankingReason}
                    {p.ncdNote ? ` · ${p.ncdNote}` : ''}
                  </p>
                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                    {[
                      { k: 'price', l: 'Price (Live)' },
                      { k: 'breadth', l: 'Breadth' },
                      { k: 'claimsFlexibility', l: 'Claims' },
                      { k: 'strength', l: 'Strength' },
                      { k: 'stability', l: 'Stability' }
                    ].map((sub) => (
                      <div key={sub.k}>
                        <div className="flex justify-between text-slate-600 dark:text-slate-400">
                          <span>{sub.l}</span>
                          <span className="font-bold text-slate-900 dark:text-white">{p.dynamicScores[sub.k]}</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 mt-1 overflow-hidden">
                          <div style={{ width: `${(p.dynamicScores[sub.k] / 10) * 100}%` }} className="h-full bg-teal-600 rounded-full"></div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ===================================================================
            TAB 4: YEAR-BY-YEAR LIFETIME PROJECTIONS (G + B4, D4, D5, E1)
            =================================================================== */}
        {activeTab === 'projections' && (() => {
          const userLife = projectionSeries[0]?.lifetime;
          const milestoneAges = [projStartAnb, 40, 50, 60, 70, 80, 85, 90, 95, 99, projEnd].filter((a, i, arr) => a >= projStartAnb && a <= projEnd && arr.indexOf(a) === i).sort((a, b) => a - b);
          return (
            <div role="tabpanel" id="panel-projections" aria-labelledby="tab-projections" className="space-y-5">
              <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Year-by-Year Lifetime Hospitalisation Premiums (ANB {anb} → {projEnd})
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Sums every individual policy year with linear interpolation between official age-band anchors, AWL step markers at 41 &amp; 71, and optional medical inflation.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                      {[
                        { id: 'annual', label: 'Annual Total' },
                        { id: 'cash', label: 'Annual Cash' },
                        { id: 'cumulative', label: `Cumulative (${anb}–${projEnd})` }
                      ].map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setProjMetric(m.id)}
                          className={`px-3 py-1 rounded-lg font-semibold transition ${
                            projMetric === m.id ? 'bg-teal-600 text-white shadow' : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Horizon & Medical Inflation Controls (D4) */}
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-4 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-700 dark:text-slate-200">Projection Horizon:</span>
                    {[70, 85, 95, 99].map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => setProjEndAge(h)}
                        disabled={h < projStartAnb + 5}
                        aria-pressed={projEnd === h}
                        title={h < projStartAnb + 5 ? `Horizon must be at least 5 years past ANB ${projStartAnb}` : undefined}
                        className={`px-2.5 py-1 rounded-lg font-semibold border transition disabled:opacity-40 disabled:cursor-not-allowed ${
                          projEnd === h
                            ? 'bg-slate-900 text-white border-slate-900 dark:bg-teal-600 dark:border-teal-500'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        Age {h}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-3">
                    <label htmlFor="proj-infl" className="font-bold text-slate-700 dark:text-slate-200">
                      Medical Inflation: {projInflation}% / yr
                    </label>
                    <input
                      id="proj-infl"
                      type="range"
                      min="0"
                      max="8"
                      step="1"
                      value={projInflation}
                      onChange={(e) => setProjInflation(Number(e.target.value))}
                      className="w-32 accent-teal-600 cursor-pointer"
                    />
                  </div>
                </div>

                <ProjectionChartSVG
                  seriesList={projectionSeries}
                  startAnb={projStartAnb}
                  endAge={projEnd}
                  metric={projMetric}
                  darkMode={darkMode}
                />

                {/* MediSave Balance Sustainability Check (D5) */}
                {userLife && (
                  <div className={`p-4 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-3 ${
                    userLife.mediSaveDepletionAge
                      ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900 text-rose-950 dark:text-rose-100'
                      : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-950 dark:text-emerald-100'
                  }`}>
                    <div>
                      <div className="font-bold">
                        MediSave Balance Sustainability Check (Starting Balance {fmtSGD(profile.mediSaveBalance)} · 4% CPF Interest · Est. Working Contributions to Age 65)
                      </div>
                      <p className="mt-0.5">
                        {userLife.mediSaveDepletionAge
                          ? `Warning: Your MediSave balance is projected to deplete at ANB ${userLife.mediSaveDepletionAge} under current assumptions (${projInflation}% inflation). Consider topping up MediSave or stepping down your IP tier after age 70.`
                          : `Sustainable through ANB ${projEnd}! Cumulative MediSave deducted: ${fmtSGD(userLife.totalMediSave)} (est. ending balance ${fmtSGD(userLife.endingMediSaveBalance)}).`}
                      </p>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="font-semibold">Cumulative Total ({anb}–{projEnd})</div>
                      <div className="text-base font-extrabold">{fmtSGD(userLife.totalCumulative)}</div>
                      <div>Cash: {fmtSGD(userLife.totalCash)} · MSV: {fmtSGD(userLife.totalMediSave)}</div>
                    </div>
                  </div>
                )}

                {/* Milestone Summary Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse tabular-nums">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400">
                        <th className="py-2 pr-3">Plan Tier</th>
                        {milestoneAges.map((a) => (
                          <th key={a} className="py-2 px-2 text-right">ANB {a}</th>
                        ))}
                        <th className="py-2 pl-2 text-right">Total ({anb}–{projEnd})</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {projectionSeries.map((s) => (
                        <tr key={s.id} className={s.isUser ? 'bg-teal-50/70 dark:bg-teal-950/30 font-bold' : ''}>
                          <td className="py-2.5 pr-3 text-slate-900 dark:text-white">{s.label}</td>
                          {milestoneAges.map((a) => {
                            const row = s.lifetime.years.find((y) => y.age === a);
                            const v = row ? (projMetric === 'cash' ? row.annualCash : projMetric === 'cumulative' ? row.cumulativeTotal : row.annualTotal) : 0;
                            return <td key={a} className="py-2.5 px-2 text-right">{fmtSGD(v)}</td>;
                          })}
                          <td className="py-2.5 pl-2 text-right font-extrabold text-teal-800 dark:text-teal-300">
                            {fmtSGD(s.lifetime.totalCumulative)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          );
        })()}

        {/* ===================================================================
            TAB 5: 5-TIER MOH BILL & CLAIM SCENARIO SIMULATOR (H + A3, B5-B9, B14, B15, C7)
            =================================================================== */}
        {activeTab === 'simulator' && (() => {
          const selSim = simulationResults[0];
          if (!selSim) {
            return (
              <div role="tabpanel" id="panel-simulator" aria-labelledby="tab-simulator" className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-600 dark:text-slate-300">
                The bill simulator could not compute this scenario. Pick another scenario or reset the dataset.
              </div>
            );
          }
          const grossBill = Math.max(1, Number(simScenario.billAmount || 0));
          const pct = (v) => Math.max(0, Math.min(100, (v / grossBill) * 100));
          return (
            <div role="tabpanel" id="panel-simulator" aria-labelledby="tab-simulator" className="space-y-5">
              <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Tiered Hospitalisation Claims Waterfall &amp; Bill Simulator ({profile.rulesAsOf === '2027-04' ? '1 Apr 2027 Rules' : 'Post-1 Jun 2026 Rules'})
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Models exact MOH claims hierarchy: <strong>Gov Subsidy → Tier 1 Employer GHS → Tier 2 MediShield Life / IP + Rider → Tier 3 MediSave → Tier 4 Cash &amp; CI Buffer</strong>, with CPF residency-specific ward &amp; surgical pro-ration.
                  </p>
                </div>

                {/* Preset Scenarios */}
                <div className="flex flex-wrap gap-2">
                  {data.scenarios.map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => {
                        setSimScenario({ ...sc });
                        setTierConfig((prev) => ({
                          ...prev,
                          stayDays: sc.stayDays ?? 4,
                          surgicalLimit: sc.surgicalLimit ?? 2540
                        }));
                        if (sc.autoEnableEmployer && !profile.hasEmployerHosp) {
                          setProfile((prev) => ({ ...prev, hasEmployerHosp: true }));
                        }
                      }}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-xl border transition ${
                        simScenario.id === sc.id
                          ? 'bg-teal-600 text-white border-teal-600 shadow-sm'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      {sc.name}
                    </button>
                  ))}
                </div>

                {/* Simulator Inputs (B3, B14, B15) */}
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                  <div className="flex flex-col gap-1">
                    <label htmlFor="sim-bill" className="font-semibold text-slate-700 dark:text-slate-300">Total Gross Bill (S$)</label>
                    <DraftNumberInput
                      id="sim-bill"
                      value={simScenario.billAmount}
                      min={500}
                      max={2000000}
                      onCommit={(v) => setSimScenario({
                        ...simScenario,
                        id: 'custom',
                        billAmount: v,
                        ...(simScenario.nonCdlPortion !== undefined ? { nonCdlPortion: Math.min(simScenario.nonCdlPortion, v) } : {})
                      })}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-bold tabular-nums"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="sim-ward" className="font-semibold text-slate-700 dark:text-slate-300">Ward Class Admitted</label>
                    <select
                      id="sim-ward"
                      value={simScenario.ward}
                      onChange={(e) => setSimScenario({ ...simScenario, ward: e.target.value })}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-semibold"
                    >
                      <option value="Private">Private Hospital (0% sub)</option>
                      <option value="Public A">Public Class A (0% sub)</option>
                      <option value="Public B1">Public Class B1 (0% sub)</option>
                      <option value="Public B2">Public Class B2 (PR {prB2CRate}% / SC {scB2CRate}%)</option>
                      <option value="Public C">Public Class C (PR {prB2CRate}% / SC {scB2CRate}%)</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="sim-type" className="font-semibold text-slate-700 dark:text-slate-300">Treatment Type</label>
                    <select
                      id="sim-type"
                      value={simScenario.treatmentType}
                      onChange={(e) => setSimScenario({ ...simScenario, treatmentType: e.target.value })}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-semibold"
                    >
                      <option value="inpatient_surgery">Inpatient Surgery / Stay</option>
                      <option value="outpatient_cancer">Outpatient Cancer (CDL + Non-CDL)</option>
                      <option value="pregnancy_complication">Delivery w/ Complications</option>
                    </select>
                  </div>
                  <div className="flex flex-col justify-center gap-2">
                    <label htmlFor="sim-panel" className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                      <input id="sim-panel" type="checkbox" checked={simScenario.panelPreAuth} onChange={(e) => setSimScenario({ ...simScenario, panelPreAuth: e.target.checked })} className="rounded text-teal-600" />
                      <span>Panel + Pre-Authorised</span>
                    </label>
                    <label htmlFor="sim-12m" className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                      <input id="sim-12m" type="checkbox" checked={simScenario.policyOver12Months} onChange={(e) => setSimScenario({ ...simScenario, policyOver12Months: e.target.checked })} className="rounded text-teal-600" />
                      <span>IP Held &gt;12 Months</span>
                    </label>
                  </div>
                  {simScenario.treatmentType === 'outpatient_cancer' ? (
                    <div className="flex flex-col gap-1">
                      <label htmlFor="sim-noncdl" className="font-semibold text-rose-700 dark:text-rose-400">Non-CDL Portion (S$)</label>
                      <DraftNumberInput
                        id="sim-noncdl"
                        value={simScenario.nonCdlPortion || 0}
                        min={0}
                        max={simScenario.billAmount}
                        onCommit={(v) => setSimScenario({ ...simScenario, nonCdlPortion: v })}
                        className="px-2.5 py-1.5 rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 font-bold tabular-nums"
                      />
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <div className="flex flex-col gap-1">
                        <label htmlFor="sim-days" className="font-semibold text-slate-700 dark:text-slate-300">Stay Days</label>
                        <DraftNumberInput
                          id="sim-days"
                          value={tierConfig.stayDays}
                          min={1}
                          max={90}
                          onCommit={(v) => setTierConfig({ ...tierConfig, stayDays: v })}
                          className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-bold tabular-nums"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label htmlFor="sim-tosp" className="font-semibold text-slate-700 dark:text-slate-300">Surgery TOSP</label>
                        <select
                          id="sim-tosp"
                          value={tierConfig.surgicalLimit}
                          onChange={(e) => setTierConfig({ ...tierConfig, surgicalLimit: Number(e.target.value) })}
                          className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-semibold"
                        >
                          <option value={0}>No Surg (S$0)</option>
                          <option value={490}>1C (S$490)</option>
                          <option value={1740}>3B (S$1,740)</option>
                          <option value={2540}>4C (S$2,540)</option>
                          <option value={3960}>6C (S$3,960)</option>
                          <option value={4830}>7B (S$4,830)</option>
                          <option value={5290}>7C Max (S$5,290)</option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>

                {/* Tiering & COB Controls */}
                <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <label htmlFor="sim-emp-on" className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-indigo-950 dark:text-indigo-200">
                      <input id="sim-emp-on" type="checkbox" checked={profile.hasEmployerHosp} onChange={(e) => setProfile({ ...profile, hasEmployerHosp: e.target.checked })} className="rounded text-indigo-600" />
                      <span>Tier 1: Employer Group Hosp (Pays First)</span>
                    </label>
                    {profile.hasEmployerHosp && (
                      <div className="flex flex-wrap items-center gap-2">
                        <label htmlFor="sim-emp-cap" className="font-semibold text-indigo-800 dark:text-indigo-300">GHS Cap:</label>
                        <DraftNumberInput
                          id="sim-emp-cap"
                          value={profile.employerHospLimit}
                          min={5000}
                          max={500000}
                          onCommit={(v) => setProfile({ ...profile, employerHospLimit: v })}
                          className="w-24 px-2 py-1 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 font-bold tabular-nums"
                        />
                        <label htmlFor="sim-cob" className="sr-only">Coordination of benefits mode</label>
                        <select
                          id="sim-cob"
                          value={tierConfig.cobMode}
                          onChange={(e) => setTierConfig({ ...tierConfig, cobMode: e.target.value })}
                          className="px-2 py-1 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 font-semibold"
                        >
                          <option value="standard_cob">Standard MOH COB (Employer offsets IP/MSHL deductible)</option>
                          <option value="residual_only">Conservative COB (Deductible on unpaid balance)</option>
                        </select>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label htmlFor="sim-ip-excl" className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-amber-900 dark:text-amber-300">
                      <input id="sim-ip-excl" type="checkbox" checked={tierConfig.simulateIpExclusion} onChange={(e) => setTierConfig({ ...tierConfig, simulateIpExclusion: e.target.checked })} className="rounded text-amber-600" />
                      <span>Simulate IP Exclusion → MediShield Life Fallback</span>
                    </label>
                    <label htmlFor="sim-msv-on" className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-blue-900 dark:text-blue-300">
                      <input id="sim-msv-on" type="checkbox" checked={tierConfig.useMediSave} onChange={(e) => setTierConfig({ ...tierConfig, useMediSave: e.target.checked })} className="rounded text-blue-600" />
                      <span>Tier 3: CPF MediSave ({fmtSGD(selSim.msvCap)} cap)</span>
                    </label>
                  </div>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 italic">{simScenario.description}</p>

                {/* Live 5-Tier Waterfall Card (C7: shows MediSave formula breakdown) */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-extrabold uppercase tracking-wide text-slate-900 dark:text-white">
                        Live 5-Tier Cascade — Your Selected Portfolio ({fmtSGD(simScenario.billAmount)} Gross Bill)
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                        Tier 2: <strong className="text-slate-900 dark:text-slate-100">{selSim.tier2Name}</strong>
                        {selSim.fellBackToMSHL && <Badge tone="amber" className="ml-2">MediShield Life Universal Fallback</Badge>}
                        {selSim.employerExhausted && <Badge tone="blue" className="ml-2">Tier 1 Exhausted → {fmtSGD(selSim.overflowAfterEmployer)} to Tier 2</Badge>}
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="text-xs font-bold uppercase text-slate-600 dark:text-slate-400">Final Cash Needed</div>
                      <div className={`text-xl font-extrabold ${selSim.cashOOP === 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                        {fmtSGD(selSim.cashOOP)}
                      </div>
                    </div>
                  </div>

                  <div className="h-4 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden flex" aria-hidden="true">
                    {selSim.govSubsidy > 0 && <div style={{ width: `${pct(selSim.govSubsidy)}%` }} className="bg-sky-500 h-full"></div>}
                    {selSim.employerPaid > 0 && <div style={{ width: `${pct(selSim.employerPaid)}%` }} className="bg-indigo-500 h-full"></div>}
                    {selSim.insurerPayout > 0 && <div style={{ width: `${pct(selSim.insurerPayout)}%` }} className="bg-teal-500 h-full"></div>}
                    {selSim.mediSavePaid > 0 && <div style={{ width: `${pct(selSim.mediSavePaid)}%` }} className="bg-blue-500 h-full"></div>}
                    {selSim.cashOOP > 0 && <div style={{ width: `${pct(selSim.cashOOP)}%` }} className="bg-rose-500 h-full"></div>}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs tabular-nums">
                    <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-900">
                      <div className="font-bold uppercase text-sky-800 dark:text-sky-300">Tier 0 · Gov Subsidy</div>
                      <div className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">{fmtSGD(selSim.govSubsidy)}</div>
                      <div className="text-slate-600 dark:text-slate-400 mt-0.5">
                        {selSim.govSubsidy > 0 ? `${profile.residency} B2/C subsidy` : '0% on B1 / A / Private'}
                      </div>
                    </div>

                    <div className={`p-3 rounded-xl border ${profile.hasEmployerHosp ? 'bg-white dark:bg-slate-900 border-indigo-200 dark:border-indigo-900' : 'bg-slate-100 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 opacity-75'}`}>
                      <div className="font-bold uppercase text-indigo-800 dark:text-indigo-300">Tier 1 · Employer GHS</div>
                      <div className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">{fmtSGD(selSim.employerPaid)}</div>
                      <div className="text-slate-600 dark:text-slate-400 mt-0.5">
                        {!profile.hasEmployerHosp ? 'OFF — Toggle on above' : selSim.employerExhausted ? `Cap hit! ${fmtSGD(selSim.overflowAfterEmployer)} → Tier 2` : 'Absorbed full bill'}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-teal-200 dark:border-teal-900">
                      <div className="font-bold uppercase text-teal-800 dark:text-teal-300">Tier 2 · MSHL / IP</div>
                      <div className="text-base font-extrabold text-teal-800 dark:text-teal-300 mt-0.5">{fmtSGD(selSim.insurerPayout)}</div>
                      <div className="text-slate-600 dark:text-slate-400 mt-0.5">
                        {selSim.fellBackToMSHL ? 'MSHL fallback paid' : financials.ipPlan ? 'Integrated (MSHL inside IP)' : profile.hasMediShieldLife ? 'MediShield Life S$200k/yr' : 'OFF'}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-900">
                      <div className="font-bold uppercase text-blue-800 dark:text-blue-300">Tier 3 · CPF MediSave</div>
                      <div className="text-base font-extrabold text-blue-800 dark:text-blue-300 mt-0.5">{fmtSGD(selSim.mediSavePaid)}</div>
                      <div className="text-slate-600 dark:text-slate-400 mt-0.5">
                        {tierConfig.useMediSave ? `Cap ${fmtSGD(selSim.msvCap)} (${selSim.msvBreakdown})` : 'MediSave OFF'}
                      </div>
                    </div>

                    <div className={`p-3 rounded-xl border ${selSim.cashOOP === 0 ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800' : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900'}`}>
                      <div className={`font-bold uppercase ${selSim.cashOOP === 0 ? 'text-emerald-800 dark:text-emerald-300' : 'text-rose-800 dark:text-rose-300'}`}>Tier 4 · Cash OOP</div>
                      <div className={`text-base font-extrabold mt-0.5 ${selSim.cashOOP === 0 ? 'text-emerald-800 dark:text-emerald-300' : 'text-rose-800 dark:text-rose-300'}`}>{fmtSGD(selSim.cashOOP)}</div>
                      <div className="text-slate-700 dark:text-slate-300 mt-0.5">
                        {selSim.bonusLumpSum > 0 ? `+ ${fmtSGD(selSim.bonusLumpSum)} stackable CI/Mat cash` : selSim.cashOOP === 0 ? 'Zero cash needed' : 'After Tiers 0–3'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Full Comparison Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700 uppercase text-slate-600 dark:text-slate-400">
                        <th className="py-2.5 pr-3">Plan Tier</th>
                        <th className="py-2.5 px-2 text-right">Gov Sub</th>
                        {profile.hasEmployerHosp && <th className="py-2.5 px-2 text-right text-indigo-800 dark:text-indigo-300">Tier 1 GHS</th>}
                        <th className="py-2.5 px-2 text-right">Ded + Co-Pay</th>
                        <th className="py-2.5 px-2 text-right">Pro-Ration / Non-CDL</th>
                        <th className="py-2.5 px-2 text-right text-teal-800 dark:text-teal-300">Tier 2 MSHL/IP</th>
                        <th className="py-2.5 px-2 text-right text-blue-800 dark:text-blue-300">Tier 3 MSV</th>
                        <th className="py-2.5 px-2 text-right">Final Cash</th>
                        <th className="py-2.5 pl-2">Cascade &amp; Mechanism</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                      {simulationResults.map((r, i) => (
                        <tr key={i} className={r.highlight ? 'bg-teal-50/70 dark:bg-teal-950/30 font-semibold' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}>
                          <td className="py-3 pr-3">
                            <div className="font-bold text-slate-900 dark:text-white">{r.label}</div>
                            {r.bonusLumpSum > 0 && <Badge tone="emerald" className="mt-1">+ {fmtSGD(r.bonusLumpSum)} CI/Mat Cash</Badge>}
                          </td>
                          <td className="py-3 px-2 text-right text-sky-800 dark:text-sky-300">{fmtSGD(r.govSubsidy)}</td>
                          {profile.hasEmployerHosp && <td className="py-3 px-2 text-right font-semibold text-indigo-800 dark:text-indigo-300">{fmtSGD(r.employerPaid)}</td>}
                          <td className="py-3 px-2 text-right">{fmtSGD(r.deductible + r.coPay)}</td>
                          <td className="py-3 px-2 text-right text-rose-700 dark:text-rose-400">{r.nonCovered > 0 ? fmtSGD(r.nonCovered) : 'S$0'}</td>
                          <td className="py-3 px-2 text-right font-bold text-teal-800 dark:text-teal-300">{fmtSGD(r.insurerPayout)}</td>
                          <td className="py-3 px-2 text-right font-semibold text-blue-800 dark:text-blue-300">{fmtSGD(r.mediSavePaid)}</td>
                          <td className={`py-3 px-2 text-right font-extrabold ${r.cashOOP === 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-900 dark:text-white'}`}>{fmtSGD(r.cashOOP)}</td>
                          <td className="py-3 pl-2 font-normal text-slate-700 dark:text-slate-300 max-w-[260px]">{r.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Official MOH Tiering Accuracy Box */}
                <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/70 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs leading-relaxed">
                  <div>
                    <div className="font-bold text-emerald-900 dark:text-emerald-300 mb-1">✓ Valid Singapore Cascades Into MediShield Life / Next Tier</div>
                    <ul className="space-y-1 text-slate-700 dark:text-slate-300 list-disc list-inside">
                      <li><strong>Employer GHS → MediShield Life / IP:</strong> Corporate medical pays FIRST; unpaid overflow cascades into MediShield Life or your personal IP.</li>
                      <li><strong>Private IP Exclusion → MediShield Life:</strong> Even if a private IP excludes a pre-existing condition, universal MediShield Life still pays (pro-rated by ward &amp; residency).</li>
                      <li><strong>Lifetime Step-Down:</strong> Downgrade Private IP → Public IP → MediShield Life at renewal with zero underwriting.</li>
                      <li><strong>MediSave &amp; Stackers:</strong> CPF MediSave absorbs eligible deductible/co-pay before Cash; CI &amp; Maternity lump sums stack freely.</li>
                    </ul>
                  </div>
                  <div>
                    <div className="font-bold text-rose-900 dark:text-rose-300 mb-1">✗ Common Misconception — What You CANNOT Do</div>
                    <ul className="space-y-1 text-slate-700 dark:text-slate-300 list-disc list-inside">
                      <li><strong>Cannot Stack MediShield Life After Exhausting an IP:</strong> Your IP already integrates MediShield Life inside one unified claim — exhausting an IP does NOT unlock an extra S$200k MediShield Life payout.</li>
                      <li><strong>Cannot Hold Two IPs or Profit &gt;100%:</strong> MOH limits each resident to one IP, and combined indemnity payouts cap at 100% of actual medical bills.</li>
                      <li><strong>Cash-Only IP Riders:</strong> Under MOH/CPF rules, IP riders cannot be paid from MediSave.</li>
                    </ul>
                  </div>
                </div>
              </section>
            </div>
          );
        })()}

        {/* ===================================================================
            TAB 6: BEST PRACTICES, MEDIFUND, CBP/NCD & OUT OF SCOPE (I + D8, D9, D10)
            =================================================================== */}
        {activeTab === 'practices' && (
          <div role="tabpanel" id="panel-practices" aria-labelledby="tab-practices" className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">1. LIA Protection Gap Benchmarks</h2>
                  <Badge tone="teal">LIA PGS 2022 (Sep 2023)</Badge>
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {rules.liaBenchmarks.mortalityIncludesSavingsNote} Based on your {fmtSGD(profile.annualIncome)} annual income:
                </p>
                <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="text-slate-600 dark:text-slate-400">Death / TPD (9–10× Income)</div>
                    <div className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">
                      {fmtSGD(Math.round(profile.annualIncome * 9))}–{fmtSGD(Math.round(profile.annualIncome * 10))}
                    </div>
                    <div className="text-slate-600 dark:text-slate-400 mt-1">
                      Yours: {fmtSGD(financials.totalDeathTPD)} ({fmtMultiple(financials.deathMultipleActual)}) + savings
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="text-slate-600 dark:text-slate-400">Critical Illness (~4× Income)</div>
                    <div className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">
                      {fmtSGD(Math.round(profile.annualIncome * 4))}
                    </div>
                    <div className="text-slate-600 dark:text-slate-400 mt-1">
                      Yours: {fmtSGD(financials.totalCI)} ({fmtMultiple(financials.ciMultipleActual)}) for 5-yr recovery
                    </div>
                  </div>
                </div>
                <SafeLink href={rules.liaBenchmarks.sourceUrl} className="inline-block text-xs font-semibold text-teal-700 dark:text-teal-300 hover:underline">
                  Read LIA Protection Gap Study 2022 PDF (8 Sep 2023) ↗
                </SafeLink>
              </div>

              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">2. Buy Term &amp; Invest the Rest (BTIR)</h2>
                  <Badge tone="blue">Interactive Math</Badge>
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-300">
                  Whole Life (~S$2,900/yr) vs Term Life (~S$250/yr). Investing the annual difference consistently:
                </p>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <label htmlFor="btir-sav" className="block text-slate-600 dark:text-slate-400 mb-1">Annual Saving (S$)</label>
                    <DraftNumberInput id="btir-sav" value={btirSaving} min={0} max={100000} onCommit={setBtirSaving} className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-bold tabular-nums" />
                  </div>
                  <div>
                    <label htmlFor="btir-yrs" className="block text-slate-600 dark:text-slate-400 mb-1">Years</label>
                    <DraftNumberInput id="btir-yrs" value={btirYears} min={5} max={45} onCommit={setBtirYears} className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-bold tabular-nums" />
                  </div>
                  <div>
                    <label htmlFor="btir-ret" className="block text-slate-600 dark:text-slate-400 mb-1">Return (%/yr)</label>
                    <DraftNumberInput id="btir-ret" value={btirReturn} min={0} max={15} allowDecimal onCommit={setBtirReturn} className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-bold tabular-nums" />
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 flex items-center justify-between">
                  <span className="text-xs font-semibold text-teal-900 dark:text-teal-200">Projected Self-Invested Nest Egg ({btirYears} yrs @ {btirReturn}%):</span>
                  <span className="text-lg font-extrabold tabular-nums text-teal-800 dark:text-teal-300">{fmtSGD(btirProjected)}</span>
                </div>
              </div>
            </div>

            {/* Best Practice Cards + MediFund (D9) + CBP/NCD (D8) + Out-of-Scope (D10) */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs leading-relaxed">
              {[
                {
                  title: '3. Insure Before Planning Pregnancy',
                  body: 'IPs impose 10–12 month waiting periods on pregnancy complications, and CI plans have 90-day waiting periods. Buy standalone Maternity cover at Weeks 13–36 for guaranteed newborn insurability without medical underwriting.'
                },
                {
                  title: '4. Claims-Based Pricing (CBP) & NCDs',
                  body: 'Prudential (PRUWell 20% reward), Singlife (20% No Claims Discount), HSBC Life (Savvy Claim Reward), and Great Eastern apply claims-based pricing or claim-free discounts on private riders. Always use panel doctors & pre-authorisation to avoid steep renewal surcharges.'
                },
                {
                  title: '5. Never Cancel Before New Policy Is In Force',
                  body: 'Wait for formal policy issuance with clean terms (no unexpected exclusions) before terminating any existing policy. Use Singapore’s statutory 14-day free-look period to review full policy wordings.'
                },
                {
                  title: '6. Safety Net: MediFund (Citizen-Only)',
                  body: rules.mediFund.summary
                },
                {
                  title: '7. Pre-1980 Birth Cohort (ElderShield / CareShield)',
                  body: `${rules.careShieldLife.elderShieldNote} CareShield Life premiums are payable until age 67 or 10 years after joining, whichever is later.`
                },
                {
                  title: '8. Out of Scope (General Insurance)',
                  body: rules.outOfScopeNote
                }
              ].map((card, i) => (
                <div key={i} className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-1.5">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">{card.title}</h3>
                  <p className="text-slate-700 dark:text-slate-300">{card.body}</p>
                </div>
              ))}
            </div>

            {/* Questions to Ask an Adviser */}
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Questions to Ask a MAS-Licensed Adviser Before Signing</h3>
              <ol className="list-decimal list-inside space-y-1 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <li>Please show me the exact official 2026 Benefit Illustration and confirm which quotes are guaranteed vs non-guaranteed.</li>
                <li>Does this private IP rider use Claims-Based Pricing (CBP) or a No-Claim Discount, and what happens to my renewal premium after a panel vs non-panel claim?</li>
                <li>If I hold a legacy rider bought between 27 Nov 2025 and 31 Mar 2026, what compliant rider will it transition to on/after 1 Apr 2028?</li>
                <li>How does my Employer Group Hospitalisation (GHS) policy coordinate with my personal IP deductible under my HR benefits wording?</li>
                <li>Can you compare this commercial Term quote directly against commission-free Direct Purchase Insurance (DPI) on compareFIRST?</li>
                <li>Does this CI plan cover Stage 0 Carcinoma-in-Situ (CIS) breast/cervical cancer at 100% or a partial percentage, and are there multi-pay waiting periods?</li>
              </ol>
            </div>
          </div>
        )}

        {/* ===================================================================
            TAB 7: SOURCES, ASSUMPTIONS & AUDIT (J + A24, A25, A26, G)
            =================================================================== */}
        {activeTab === 'sources' && (
          <div role="tabpanel" id="panel-sources" aria-labelledby="tab-sources" className="space-y-5">
            <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Verified Official Sources ({data.sources.length})</h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Every external link is validated against https:// and audited against current MOH, CPF, LIA, MoneySense, SDIC &amp; insurer pages.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {data.sources.map((s) => (
                  <div key={s.id} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <Badge tone="teal">{s.id}</Badge>
                      <span className="text-slate-500 dark:text-slate-400">As of {s.asOf}</span>
                    </div>
                    <div className="font-bold text-slate-900 dark:text-white">{s.title}</div>
                    <p className="text-slate-700 dark:text-slate-300">{s.covers}</p>
                    <SafeLink href={s.url} className="inline-block text-teal-700 dark:text-teal-300 hover:underline font-semibold break-all">
                      {s.url} ↗
                    </SafeLink>
                  </div>
                ))}
              </div>
            </section>

            <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3 text-xs leading-relaxed">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Methodology, Assumptions &amp; Items to Verify With a Binding Quote</h2>
              <ul className="list-disc list-inside space-y-1.5 text-slate-700 dark:text-slate-300">
                {data.assumptions.map((a, idx) => <li key={idx}>{a}</li>)}
              </ul>
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-amber-950 dark:text-amber-100">
                <strong>Disclaimer:</strong> {data.meta.disclaimer}
              </div>
            </section>
          </div>
        )}
      </main>

      {/* FOOTER */}
      <footer className="border-t border-slate-200 dark:border-slate-800 py-4 px-4 sm:px-6 text-xs text-slate-600 dark:text-slate-400 text-center">
        Independent Singapore Insurance Protection Analyser · Data loaded from <code className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800">/data.json</code> &amp; schema-validated at runtime · Not financial advice under the Financial Advisers Act 2001.
      </footer>

      {/* LIVE VALIDATED JSON EDITOR MODAL (B16) */}
      {showJsonModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="json-modal-title">
          <div ref={jsonModalRef} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-4xl w-full max-h-[88vh] flex flex-col shadow-2xl">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div>
                <h2 id="json-modal-title" className="text-sm font-bold text-slate-900 dark:text-white">Edit Live Dataset (Zod Schema-Validated)</h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">Invalid JSON or missing required fields are rejected safely without blanking the dashboard.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowJsonModal(false)}
                aria-label="Close JSON editor"
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Close
              </button>
            </div>
            <div className="p-4 flex-1 overflow-hidden flex flex-col gap-2">
              {jsonError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-xs font-semibold text-rose-800 dark:text-rose-200">
                  {jsonError}
                </div>
              )}
              <textarea
                aria-label="Dashboard JSON source"
                value={jsonDraft}
                onChange={(e) => setJsonDraft(e.target.value)}
                className="w-full flex-1 min-h-[340px] p-3 font-mono text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <button type="button" onClick={downloadJson} className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700">
                Download data.json
              </button>
              <div className="flex gap-2">
                <button type="button" onClick={() => setShowJsonModal(false)} className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700">
                  Cancel
                </button>
                <button type="button" onClick={applyJsonEdit} className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 hover:bg-teal-700 text-white">
                  Validate &amp; Apply Live
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
