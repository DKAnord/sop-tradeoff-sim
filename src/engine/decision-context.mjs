/**
 * ChainCraft — Pre-S&OP Decision Context, Rolling Horizon WOS & Research Grounding Engine
 * Pure, zero-dependency, fast (<0.5ms) shared situational packet powering Executive Cockpit,
 * Deep 6-Stage IBP Banners & Sticky Plan Ticker, and 5-Seat Role-Play Silo/Tower Context.
 */

import { FAMILY_IDS, MONTH_NAMES, SEASONALITY_WEIGHTS } from './catalog.mjs';
import { ALLOCATION_POLICY_CATALOG } from './customer-cts.mjs';
import { getDomainCoverPolicy, getDomainLogisticsProfile, getDomainPack } from './domain-packs.mjs';
import { computeFashionOrderbookSplit } from './fashion-physics.mjs';
import { MARKDOWN_ACTIONS, computeSupplyWindow } from './game-eval.mjs';
import { getDefaultMonthDecision, previewMonthPlan } from './ibp-cycle.mjs';
import { buildEffectiveShock, evaluateResolvedSupplyPnl, resolveEffectiveShockFx } from './ibp-helpers.mjs';
import { clamp, round } from './rng.mjs';

const frz = Object.freeze;
const mkNote = (id, shortTitle, title, citation, summary, implication) =>
  frz({ id, shortTitle, title, citation, summary, implication });

export const IBP_RESEARCH_NOTES = frz({
  fva_debiasing: mkNote('fva_debiasing', 'Judgmental Adjustments & FVA',
    'Judgmental Forecast Adjustments & Forecast Value Added (FVA)',
    'Fildes et al. 2009; Fildes, Goodwin & De Baets 2025; Gilliland 2002; 2010',
    'Across 147,000+ industrial forecasts, small intuitive tweaks and upward commercial optimism degrade statistical accuracy, whereas structured debiasing and large evidence-backed exceptions add positive FVA.',
    'Blend 35–45% commercial weight with Auto-Debias & Evidence Audit ON to preserve high-signal D2C intelligence while stripping chronic Hero hype.'),
  time_fences_bullwhip: mkNote('time_fences_bullwhip', 'Rolling Time-Fences & Bullwhip',
    'Rolling Time-Fence Governance & Schedule Stability',
    'Sterman 1989; Lee et al. 1997; Oliva & Watson 2009; 2011; Vandeput 2023',
    'Revising supply orders inside the M+0 frozen commitment fence whipsaws Tier-1 mills, triggers schedule-churn penalties, and amplifies multi-tier bullwhip oscillation.',
    'Respect M+0 Frozen (90% PO locked), use M+1 Slushy for shift/3PL or pull-forward smoothing, and place base ocean pre-builds in M+2+ Liquid horizons.'),
  whale_curve_portfolio: mkNote('whale_curve_portfolio', 'Whale Curves & 6-Driver Policies',
    'SKU Profitability Whale Curves & 6-Driver Service Policies',
    'Kaplan & Narayanan 2001; Fisher 1997; Vandeput 2020; Desmet 2018',
    'Static ABC-XYZ buckets ignore economics; service tiers should be set via 6 drivers: lead time, review period, holding cost, shortage cost, margin/overage, and demand uncertainty. Activity-based costing shows top SKUs drive most profit while the bottom long tail erodes margin via setups, WAPE noise, and markdowns, with a forward ratchet (max 4%/mo re-onboarding at €2.5k/% setup fee) and sleeper-breakout optionality.',
    'Prune 12–20% (Consumer Goods 80/20) or 18–30% (Fashion House 90/10) low-velocity tail SKUs using the 6-driver margin-vs-uncertainty lens (retaining ~98% halo demand) while respecting prior-cut lock-in and sleeper breakout optionality.'),
  tailored_base_surge: mkNote('tailored_base_surge', 'Tailored Base-Surge & Shadow Pricing',
    'Tailored Base-Surge Dual Sourcing & Bottleneck Shadow Pricing',
    'Allon & Van Mieghem 2010; Cachon & Terwiesch 2019; Vandeput 2020',
    'Optimal dual-mode supply networks push predictable base demand onto low-cost, low-carbon ocean lanes and pull fast nearshore or air surge capacity only when stock cover breaches a threshold.',
    'Hold 0% Air-Chase when available cover meets domain guardrails (>=4.0w CG / >=9.5w Fashion) with zero stockouts; deploy an 8–16% air bridge only on acute cover dips or transit shocks.'),
  cts_otif_allocation: mkNote('cts_otif_allocation', 'Cost-to-Serve & OTIF Triage',
    'Pocket-Margin Cost-to-Serve (CTS) & Contractual OTIF Triage',
    'Shapiro et al. 1987; Kaplan & Cooper 1998; Desmet 2018',
    'Pro-rata fair-share rationing during supply shortages destroys enterprise value by breaching step-function 95% retail OTIF SLA cliffs while feeding low-pocket-margin tiers.',
    'Switch constrained months to Pocket-Margin LP to shield 95% Key-Account (€11.50/u ≈3.2% PO debit at 85% OTIF) and 90% Boutique OTIF floors first and ration thin-margin Off-Price pallets.'),
  decision_centric_ibp: mkNote('decision_centric_ibp', 'Decision-Centric IBP Alignment',
    'Decision-Centric Integrated Business Planning & Silo Alignment',
    'Oliva & Watson 2009; 2011; Tuomikangas & Kaipia 2014; Desmet 2018',
    'Cross-functional S&OP achieves alignment across conflicting departmental KPIs only when seats share one rolling-horizon Situation Packet tying WOS cover, bottlenecks, and P&L budget gaps together.',
    'Anchor monthly sign-off on domain-calibrated End-WOS cover (2.2–4.8w CG; ~8–10w best-in-class / 12–14w portfolio in Fashion), shadow-price relief, and Zero-Plug P&L reconciliation.'),
  value_weighted_kpis: mkNote('value_weighted_kpis', 'Value-Weighted (€) & Score% KPIs',
    'Value-Weighted (€) Error, Score% = MAE% + |Bias%| & 4-Number Separation',
    'Vandeput 2023; Gilliland 2010; Hyndman & Athanasopoulos 2021',
    'Unweighted unit metrics let low-margin volume mask high-margin misses, while MAPE penalizes over-forecasts asymmetrically near zero. Evaluating value-weighted (€) Score% = MAE% + |Bias%| and separating forecast, supply plan, sales target, and budget eliminates enforcing bias.',
    'Rank models on gross-margin-weighted Score% alongside unit error, audit unit-vs-€ bias sign flips, and toggle Blind Consensus so targets never corrupt the demand forecast.'),
  sim_first_inventory: mkNote('sim_first_inventory', 'Sim-First & Risk-Horizon Forecasting',
    'Simulation-First Inventory Policies, Lost-Sales & Risk-Horizon Forecasting',
    'Vandeput 2020; 2021; Makridakis et al. 2022',
    'Closed-form normal safety-stock rules miss lost-sales censoring, intermittent spikes, and multi-period lead-time demand correlation. Evaluating policies directly by simulation and ranking models on cumulative M1..M(H) risk-horizon accuracy sharpens working-capital vs. fill-rate frontiers.',
    'Compare Lag-1 and cumulative risk-horizon winners for rank reversals, calibrate P10–P90 bands via Pinball Loss, and account for non-additive portfolio variance across correlated families.'),
});

export function getResearchNote(noteId) {
  return IBP_RESEARCH_NOTES[noteId] || IBP_RESEARCH_NOTES.decision_centric_ibp;
}

const fmtK = (n) => {
  const abs = Math.abs(Math.round(Number(n) || 0)), sign = Number(n) < 0 ? '-' : '';
  return abs >= 1_000 ? `${sign}${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k` : `${sign}${abs}`;
};
const fmtEurShort = (n, signed = false) => {
  const val = Math.round(Number(n) || 0), abs = Math.abs(val), sign = val < 0 ? '-' : (signed && val > 0 ? '+' : '');
  if (abs >= 1_000_000) return `${sign}€${(abs / 1_000_000).toFixed(2)}M`;
  return abs >= 1_000 ? `${sign}€${Math.round(abs / 1_000).toLocaleString('en-US')}k` : `${sign}€${abs}`;
};
const fmtSignedPct = (n, d = 0) => `${(Number(n) || 0) >= 0 ? '+' : ''}${(Number(n) || 0).toFixed(d)}%`;
const sumPipeMonth = (actor, m) => FAMILY_IDS.reduce((s, fid) => s + (Number(actor?.pipelineByFamily?.[fid]?.[m]) || 0), 0);

function estimateQ4OverhangUnits(actor, m, pnl, constraints, effLeadDays, weights = SEASONALITY_WEIGHTS, domainId = 'consumer_goods') {
  const isFashion = domainId === 'fashion_house';
  const gateCap = getDomainCoverPolicy(domainId).gateCapUnits;
  const isSeasonalGate = m === 11 || (isFashion && m === 5);
  if (isSeasonalGate) return Math.max(0, Math.round(pnl.liquidatedUnits || 0));
  const inRadarWindow = isFashion ? ((m >= 3 && m <= 5) || m >= 9) : m >= 9;
  if (!inRadarWindow) return 0;
  const gateMonth = isFashion && m <= 5 ? 5 : 11;
  const futOcean = Math.max(0, constraints.oceanUnits - (pnl.exactSameMonthOcean ?? 0));
  const lag = Math.max(0.5, effLeadDays / 30), lo = Math.floor(lag), frac = lag - lo;
  let projStock = Number(pnl.endOnHand) || 0;
  for (let step = m + 1; step <= gateMonth; step += 1) {
    const stepDem = pnl.demandUnits * (weights[step] / weights[m]);
    const futArr = lo > 0
      ? ((m + lo === step ? futOcean * (1 - frac) : 0) + (m + lo + 1 === step ? futOcean * frac : 0))
      : (step === m + 1 ? futOcean : 0);
    const pipeArr = sumPipeMonth(actor, step) + futArr;
    projStock = Math.max(0, projStock + pipeArr + (step > m + 1 ? stepDem * 0.84 : 0) + stepDem * 0.08 - stepDem);
  }
  return Math.max(0, Math.round(projStock - gateCap));
}

function evalMarkdownPnl(actor, m, demandByFamily, effShock, shockFx, baseDec, constraints, portfolio, mdId, domainId = 'consumer_goods', weatherProfile = null, auditFeeEur = 0) {
  return evaluateResolvedSupplyPnl({
    actor, monthIdx: m, demandByFamily, shockFx, shockObj: effShock,
    decision: { ...baseDec, markdownAction: mdId }, constraints, portfolio, domainId, weatherProfile, auditFeeEur,
  }).projectedMetrics;
}

/** Build pure, side-effect-free Pre-S&OP Decision Context for Executive, Deep 6-Stage & Role-Play UIs. */
export function buildDecisionContext(game, preview = null, decision = null) {
  if (!preview) {
    const resolved = previewMonthPlan(game, decision || getDefaultMonthDecision(game));
    return resolved.decisionContext || buildDecisionContext(game, resolved, resolved.decisionSummary);
  }
  const domainId = game?.domainId || 'consumer_goods';
  const isFashion = domainId === 'fashion_house';
  const coverPol = getDomainCoverPolicy(domainId);
  const logProf = getDomainLogisticsProfile(domainId);
  const greenCap = logProf.carbonCorridorCapTonnes;
  const greenWarn = logProf.carbonCorridorWarnTonnes;
  const gateCapLbl = coverPol.gateCapLabel;
  const pack = getDomainPack(domainId);
  const baseSkusLabel = (pack?.baseSkuCount || 1200).toLocaleString('en-US');
  const mNames = game?.monthNames || MONTH_NAMES;
  const weights = game?.seasonalityWeights || SEASONALITY_WEIGHTS;
  const m = clamp(Math.trunc(Number(preview.monthIdx ?? game?.monthIndex ?? 0)), 0, 11), monthLabel = preview.monthLabel || mNames[m];
  const gateLabel = isFashion ? (m <= 5 ? 'Jan' : 'Jul') : 'Dec';
  const actor = game?.human, dec = preview.decisionSummary || decision || getDefaultMonthDecision(game), shock = preview.shock || null;
  const shockOpt = shock ? (shock.options?.find((o) => o.id === dec.shockOptionId) || shock.options?.[0] || null) : null;
  const shockFx = resolveEffectiveShockFx(actor, preview.shockFx || shockOpt?.effects || {});
  const effShock = buildEffectiveShock(shock, shockFx);
  const c = preview.constraints, pm = preview.projectedMetrics, pf = preview.portfolio, cons = preview.consensus, demByFam = cons.consensusByFamily;

  const effLeadDays = Math.round(clamp((actor?.leadTimeDays ?? game?.scenario?.baseLeadTimeDays ?? 34) + (shockFx.leadTimeDelta || 0), 25, 75));
  const isSeasonalGate = m === 11 || (isFashion && m === 5);
  const win = computeSupplyWindow({ actor, monthIdx: m, demandByFamily: demByFam, shockFx, decision: dec, constraints: c, domainId });
  const weeklyDemandUnits = Math.max(1, pm.demandUnits / 4.33);
  const m1 = (m + 1) % 12, m2 = (m + 2) % 12, nextM1Name = mNames[m1], nextM2Name = mNames[m2];
  const nextRatio = weights[m1] / weights[m];
  const nextWeeklyDemand = Math.max(1, (pm.demandUnits * nextRatio) / 4.33);

  const wosWeeks = round(win.onHandStart / weeklyDemandUnits, 1);
  const availUnits = isFashion ? win.sellableAvailable : win.physicalAvailable;
  const availableWosWeeks = round(availUnits / weeklyDemandUnits, 1);
  const preLiqEndStock = (Number(pm.endOnHand) || 0) + (isSeasonalGate ? (Number(pm.liquidatedUnits) || 0) : 0);
  const projectedEndWosWeeks = round(preLiqEndStock / nextWeeklyDemand, 1);
  const curObSplit = isFashion
    ? computeFashionOrderbookSplit({ monthIdx: m, totalDemandUnits: pm.demandUnits, onHandUnits: win.onHandStart, nonMoverUnits: actor?.nonMoverUnits || 0, demandByFamily: demByFam })
    : null;
  const nextObSplit = isFashion
    ? computeFashionOrderbookSplit({ monthIdx: m1, totalDemandUnits: pm.demandUnits * nextRatio, onHandUnits: preLiqEndStock, nonMoverUnits: pm.nonMoverEndUnits || 0, demandByFamily: demByFam })
    : null;
  const soldFromStockEndWosWeeks = nextObSplit ? nextObSplit.soldFromStockWosWeeks : null;
  const preSoldSharePct = curObSplit ? Math.round(curObSplit.preSoldShare * 100) : null;
  const decOverhangUnits = estimateQ4OverhangUnits(actor, m, pm, c, effLeadDays, weights, domainId);

  const overhangTriggersHeavy = decOverhangUnits > coverPol.overhangWarnUnits
    && (!isFashion || isSeasonalGate || projectedEndWosWeeks > coverPol.bestInClassMaxWos);
  const coverStatus = projectedEndWosWeeks < coverPol.minHealthyWos ? 'lean'
    : (projectedEndWosWeeks > coverPol.maxHealthyWos || overhangTriggersHeavy) ? 'heavy'
      : (pm.serviceLevelPct < 97.5 || pm.stockoutUnits > 0) ? 'lean' : 'healthy';
  const statusTag = coverStatus === 'heavy'
    ? ((overhangTriggersHeavy || (isFashion && projectedEndWosWeeks >= coverPol.explosionWos)) ? 'Overhang' : 'Heavy')
    : coverStatus === 'lean'
      ? (pm.stockoutUnits > 0 ? 'Shortage' : 'Lean')
      : (isFashion ? (projectedEndWosWeeks <= coverPol.bestInClassMaxWos ? 'Best-in-Class' : 'Portfolio') : 'Healthy');
  const coverBadge = `End Cover ${projectedEndWosWeeks.toFixed(1)}w · ${statusTag}`;
  const obTail = isFashion && nextObSplit
    ? ` (${preSoldSharePct}% pre-sold ~${curObSplit.preSoldDwellWeeks}w flow; sold-from-stock ${soldFromStockEndWosWeeks.toFixed(1)}w)`
    : '';
  const coverSummary = coverStatus === 'lean'
    ? (pm.stockoutUnits > 0
      ? `Available cover (${availableWosWeeks.toFixed(1)}w) leaves ${pm.stockoutUnits.toLocaleString('en-US')} u unserved (${pm.serviceLevelPct.toFixed(1)}% fill).`
      : `Thin ${projectedEndWosWeeks.toFixed(1)}w ending buffer entering ${nextM1Name}${obTail}; guard against transit or demand spikes.`)
    : coverStatus === 'heavy'
      ? (decOverhangUnits > 0
        ? `Projected ${projectedEndWosWeeks.toFixed(1)}w cover${obTail} leaves ~${decOverhangUnits.toLocaleString('en-US')} u above the ${gateCapLbl} ${isFashion ? `${gateLabel} gate` : 'year-end'} cap.`
        : isFashion && projectedEndWosWeeks >= coverPol.explosionWos
          ? `Season step-out explosion (${projectedEndWosWeeks.toFixed(1)}w portfolio / ${soldFromStockEndWosWeeks.toFixed(1)}w from-stock) as pre-sold drops finish — clear non-movers & overhang timely.`
          : `Heavy ${projectedEndWosWeeks.toFixed(1)}w ending stock${obTail} inflates working capital; pace orders or shape demand.`)
      : `${availableWosWeeks.toFixed(1)}w available cover serves 100% demand and closes at a ${isFashion ? `${projectedEndWosWeeks.toFixed(1)}w ${statusTag.toLowerCase()}${obTail}` : `balanced ${projectedEndWosWeeks.toFixed(1)}w`} buffer.`;

  const churnTaxEur = Math.round(c.frozenChurnTaxEur || 0);
  const timeFence = {
    frozenLabel: 'M+0 Frozen (90% PO locked; air & tier allocation)',
    slushyLabel: 'M+1 Slushy (OT/3PL, nearshore, pull-forward)',
    liquidLabel: `M+2..M+3 Liquid (ocean PO lands M+${Math.max(1, Math.ceil(effLeadDays / 30))})`,
    churnTaxEur, stabilityTone: churnTaxEur >= 20_000 ? 'risk' : churnTaxEur >= 8_000 ? 'warn' : 'good',
  };

  const rampM1Pct = round((nextRatio - 1) * 100, 0), rampM2Pct = round(((weights[m2] / weights[m]) - 1) * 100, 0);
  const prof1 = game?.scenario?.monthlyRiskProfile?.[m1], prof2 = game?.scenario?.monthlyRiskProfile?.[m2];
  const nextRiskPct = m < 11 ? Math.max(Number(prof1?.riskPct ?? 24), m < 10 ? Number(prof2?.riskPct ?? 0) : 0) : Number(prof1?.riskPct ?? 18);
  const oceanLandName = mNames[(m + Math.max(1, Math.round(effLeadDays / 30))) % 12];
  const inPreGate = m === 10 || (isFashion && m === 4);
  const inTwoMoGate = m === 9 || (isFashion && m === 3);
  const preGateWosWarn = isFashion ? 13.5 : 4.6;
  const windowCallout = m === 11
    ? (decOverhangUnits > 0 ? `${gateLabel} ${gateCapLbl} Cap: ~${fmtK(decOverhangUnits)} u overhang risk — activate promo/clearance to avoid write-downs`
      : `${gateLabel} ${isFashion ? 'FY Close' : 'Year-End Close'}: End stock within ${gateCapLbl} cap (${projectedEndWosWeeks.toFixed(1)}w cover) — hold full list margin`)
    : isFashion && m === 5
      ? (decOverhangUnits > 0 ? `Jan ${gateCapLbl} Seasonal Gate (AW → SS): ~${fmtK(decOverhangUnits)} u overhang risk — clear non-movers & activate promo to avoid write-downs`
        : `Jan ${gateCapLbl} Seasonal Gate (AW → SS): ${projectedEndWosWeeks.toFixed(1)}w cover — clear non-movers & protect SS manual space`)
      : inPreGate
        ? (decOverhangUnits > coverPol.overhangWarnUnits || projectedEndWosWeeks > preGateWosWarn
          ? `${gateLabel} ${gateCapLbl} Cap Ahead: ${projectedEndWosWeeks.toFixed(1)}w cover (~${fmtK(decOverhangUnits)} u excess) — shape ${isFashion ? (m <= 5 ? 'AW close' : 'SS close') : 'Q4'} demand early`
          : `${nextM1Name} Close (${fmtSignedPct(rampM1Pct)}): defend 95% Key-Account SLAs & cap ${gateLabel} carry <=${gateCapLbl} u`)
        : inTwoMoGate
          ? (isFashion
            ? `${m <= 5 ? 'Nov–Jan AW Close' : 'May–Jul SS Close'} (${fmtSignedPct(rampM1Pct)} → ${fmtSignedPct(rampM2Pct)}): ${effLeadDays}d ocean feeds ${oceanLandName} — clear tail & watch ${gateLabel} ${gateCapLbl} cap`
            : `Nov–Dec Holiday Peak (${fmtSignedPct(rampM1Pct)} → ${fmtSignedPct(rampM2Pct)}): ${effLeadDays}d ocean feeds ${oceanLandName} — balance DCs & watch Dec ${gateCapLbl} cap`)
        : Math.max(rampM1Pct, rampM2Pct) >= 12
          ? `${nextM1Name}–${nextM2Name} Peak Ramp (${fmtSignedPct(rampM1Pct)} → ${fmtSignedPct(rampM2Pct)}): ${effLeadDays}d ocean feeds ${oceanLandName} — pre-build & rebalance DCs now`
          : effLeadDays >= 44
            ? `Extended ${effLeadDays}d Ocean Transit (${nextM1Name} ${fmtSignedPct(rampM1Pct)}): POs land ${oceanLandName} — protect WOS buffer & DC balance`
            : `${nextM1Name}–${nextM2Name} Horizon (${fmtSignedPct(rampM1Pct)} → ${fmtSignedPct(rampM2Pct)}): ${effLeadDays}d ocean lands ${oceanLandName} (${nextRiskPct}% risk radar)`;
  const horizon = {
    nextM1Name, nextM2Name, rampM1Pct, rampM2Pct, effLeadDays, nextRiskPct, windowCallout,
    tone: ((m >= 10 || (isFashion && (m === 4 || m === 5))) && (decOverhangUnits > coverPol.overhangWarnUnits || (isFashion && projectedEndWosWeeks >= coverPol.explosionWos))) ? 'risk' : (effLeadDays >= 46 || Math.max(rampM1Pct, rampM2Pct) >= 18 || nextRiskPct >= 52) ? 'warn' : 'good',
  };

  const props = preview.salesInputs?.proposals || [];
  const ecom = props.find((p) => p.stakeholderId === 'ecom_lead'), vp = props.find((p) => p.stakeholderId === 'sales_vp'), ka = props.find((p) => p.stakeholderId === 'ka_dir');
  const askDeltaPct = round(Number(preview.salesInputs?.aggregateDeltaPct ?? 0), 1);
  const vpHistBias = isFashion ? '+14.0%' : '+12.5%', ecomHistFva = isFashion ? '+3.2pp' : '+3.6pp', kaHistBias = isFashion ? '-5.0%' : '-6.5%';
  const vpFamLbl = isFashion ? 'Fast-Trend' : 'Hero';
  const hubPairLbl = isFashion ? 'Auto/Manual Hub' : 'North/Central DC';
  const commercialTone = cons.biasSeverity === 'red' ? 'risk' : (cons.biasSeverity === 'amber' || (!dec.autoDebias && dec.salesWeightPct >= 50)) ? 'warn' : 'good';
  const highFvaLbl = isFashion ? 'Wholesale & E-com' : 'D2C';
  const kaLbl = isFashion ? 'Key Accounts' : 'Key Accts';
  const commercialBrief = {
    headline: cons.hasBiasOffsetMasking
      ? `Sales ${fmtSignedPct(askDeltaPct, 1)} (Masking Alert · ${dec.autoDebias ? 'Debiased' : 'Debias OFF'})`
      : `Sales Ask ${fmtSignedPct(askDeltaPct, 1)} vs Stat · ${dec.autoDebias ? `Debiased (-${fmtK(cons.trimmedUnits)} u)` : `Raw ${dec.salesWeightPct}% wt`}`,
    detail: `${highFvaLbl} ${fmtSignedPct(ecom?.deltaPct ?? 0, 1)} (${ecomHistFva} FVA, ${ecom?.evidenceQuality || 'strong'}) · ${isFashion ? 'Brand VP' : 'Retail VP'} ${fmtSignedPct(vp?.deltaPct ?? 0, 1)} (${vpHistBias} chronic bias) · ${kaLbl} ${fmtSignedPct(ka?.deltaPct ?? 0, 1)} (${kaHistBias} sandbagging). ${cons.fvaRiskNote}`,
    askDeltaPct, tone: commercialTone,
  };

  const topBtl = preview.multiConstraints?.topBottleneck || null;
  const utilPct = round(Number(topBtl?.utilPct ?? Math.max(c.peakHubUtilPct, c.factoryUtilPct)), 1);
  const shadowPriceEur = round(Number(topBtl?.shadowPriceEur ?? 0), 2);
  const supplyBrief = {
    headline: topBtl && (topBtl.isBinding || topBtl.status === 'amber')
      ? `${topBtl.shortLabel} ${Math.round(topBtl.utilPct)}% (€${shadowPriceEur.toFixed(2)}/u) · ${effLeadDays}d Ocean`
      : `Balanced (${Math.round(c.peakHubUtilPct)}% DC / ${Math.round(c.factoryUtilPct)}% Mill) · ${effLeadDays}d Ocean`,
    detail: `${hubPairLbl} ${Math.round(c.northHubUtilPct)}%/${Math.round(c.centralHubUtilPct)}% · Mill ${Math.round(c.factoryUtilPct)}% · Transit ${effLeadDays}d · Frozen M+0 churn ${fmtEurShort(churnTaxEur)}.`,
    utilPct, shadowPriceEur,
    tone: (preview.multiConstraints?.bindingCount > 0 || c.pushbackSeverity === 'red') ? 'risk' : (c.pushbackSeverity === 'amber' || shadowPriceEur > 0) ? 'warn' : 'good',
  };

  const gapToBudgetEur = Math.round(preview.bridge?.gapToBudgetEur ?? 0), wcPct = Math.round((pm.workingCapitalEur / coverPol.wcCapEur) * 100);
  const financeBrief = {
    headline: `Plan EBT ${fmtEurShort(pm.ebtEur)} (${fmtEurShort(gapToBudgetEur, true)} vs Budget)`,
    detail: `Fill ${pm.serviceLevelPct.toFixed(1)}% · WC ${wcPct}% of ${coverPol.wcCapLabel} cap · ${pm.co2Tonnes.toFixed(1)} / ${greenCap}t CO₂e${pm.slaChargebackEur > 0 ? ` · SLA -${fmtEurShort(pm.slaChargebackEur)}` : ' · €0 SLA'}.`,
    gapToBudgetEur,
    tone: (gapToBudgetEur < -80_000 || pm.slaChargebackEur >= 15_000 || pm.co2Tonnes > greenCap) ? 'risk' : (gapToBudgetEur < 0 || pm.co2Tonnes > greenWarn || wcPct >= 92) ? 'warn' : 'good',
  };

  const mdSpecs = [
    { id: 'hold', label: 'Hold List Price', shortLabel: 'Hold List', volLiftTxt: 'Base vol' },
    { id: 'targeted', label: 'Tactical Promo -15%', shortLabel: 'Promo -15%', volLiftTxt: '+12% vol' },
    { id: 'clearance', label: 'End-of-Season -30%', shortLabel: 'Clearance -30%', volLiftTxt: '+28% vol' },
  ];
  const pnlByMd = Object.fromEntries(mdSpecs.map((sp) => [
    sp.id, sp.id === dec.markdownAction ? pm : evalMarkdownPnl(actor, m, demByFam, effShock, shockFx, dec, c, pf, sp.id, game?.domainId || 'consumer_goods', game?.weatherProfile || null, cons.auditFeeEur || 0),
  ]));
  const holdPnl = pnlByMd.hold;
  const rawMdEvals = mdSpecs.map((sp) => {
    const cand = pnlByMd[sp.id];
    const ebtDeltaVsHoldEur = sp.id === 'hold' ? 0 : Math.round(cand.ebtEur - holdPnl.ebtEur);
    const revDeltaVsHoldEur = sp.id === 'hold' ? 0 : Math.round((cand.revenueEur || 0) - (holdPnl.revenueEur || 0));
    const endStock = (Number(cand.endOnHand) || 0) + (isSeasonalGate ? (Number(cand.liquidatedUnits) || 0) : 0);
    return { ...sp, ebtDeltaVsHoldEur, cashEbtDeltaVsHoldEur: ebtDeltaVsHoldEur, revDeltaVsHoldEur, endWosWeeks: round(endStock / nextWeeklyDemand, 1) };
  });
  let bestMdId = 'hold', bestMdVal = 4_000;
  for (const ev of rawMdEvals) if (ev.id !== 'hold' && ev.ebtDeltaVsHoldEur > bestMdVal) { bestMdVal = ev.ebtDeltaVsHoldEur; bestMdId = ev.id; }
  const markdownEvaluations = rawMdEvals.map((ev) => ({ ...ev, isRecommended: ev.id === bestMdId }));

  const baselineOpsPosture = {
    id: null, label: 'Hold Baseline Schedule — No Flex Spend', shortLabel: 'Hold Baseline (No Flex)',
    detail: 'Execute standard shift & DC plan (€0 flex cost, 0 pipeline distortion).',
    isRecommended: Boolean(c.pushbackSeverity === 'none' && rampM1Pct < 15),
  };

  const needsAir = availableWosWeeks < coverPol.airNeedAvailWos || effLeadDays >= 44 || pm.stockoutUnits > 0;
  const wastingAir = dec.airChasePct > 0 && !needsAir && availableWosWeeks >= coverPol.airWasteAvailWos && pm.stockoutUnits === 0;
  const selOpt = dec.opsResponseId ? c.pushbackOptions?.find((o) => o.id === dec.opsResponseId) : null;
  const starving = Boolean(selOpt && selOpt.id === 'ration_defer' && selOpt.pipelineDeltaUnits < 0);
  const selTrustDelta = Math.round(selOpt?.trustDelta || 0);
  const selTrustTxt = selTrustDelta >= 0 ? `+${selTrustDelta} Trust` : `${selTrustDelta} Trust`;
  const targEv = markdownEvaluations[1], clearEv = markdownEvaluations[2];
  const ca = preview.customerAllocation, shortage = Math.round(ca?.shortageUnits || 0);
  const slaEur = Math.round(ca?.totals?.slaChargebackEur || 0), fairSla = Math.round(ca?.totals?.fairShareSlaChargebackEur || 0);
  const polShort = ALLOCATION_POLICY_CATALOG[dec.customerPolicy]?.shortLabel || MARKDOWN_ACTIONS[dec.markdownAction]?.label || 'Fair Share';
  const mdlShort = preview.selectedModel.shortName || preview.selectedModel.name;

  const pfFloor = Number(pf.minAllowedTailCutPct || 0);
  const pfReintroFee = Math.round(Number(pf.reintroSetupFeeEur || 0));
  const pfExitFee = Math.round(Number(pf.tailExitWriteOffEur || 0));
  const pfPendingCut = Number(pf.pendingExitCutPct || 0);
  const pfSwitchFee = Math.round(Number(pf.policySwitchFeeEur || 0));
  const pfSleeperRisk = round(Number(pf.sleeperMissRiskPct || 0), 1);
  const pfExtraParts = [];
  if (pfPendingCut > 0) pfExtraParts.push(`phasing → ${pf.targetTailCutPct}% (${pfPendingCut}% left)`);
  if (pfExitFee > 0) pfExtraParts.push(`-${fmtEurShort(pfExitFee)} exit md`);
  if (pfSwitchFee > 0) pfExtraParts.push(`-${fmtEurShort(pfSwitchFee)} switch fee`);
  if (pfFloor > 0) pfExtraParts.push(`ratchet floor ${pfFloor}%`);
  if (pfReintroFee > 0) pfExtraParts.push(`${fmtEurShort(pfReintroFee)} re-intro fee`);
  if (pfSleeperRisk > 0) pfExtraParts.push(`${pfSleeperRisk.toFixed(1)}% sleeper risk`);
  const pfExtraSuffix = pfExtraParts.length ? ` · ${pfExtraParts.join(' · ')}` : '';
  const cards = {
    portfolio: {
      id: 'portfolio', stage: 1, noteId: 'whale_curve_portfolio',
      tone: pf.sweetSpotStatus === 'optimal_zone' ? 'good' : pf.sweetSpotStatus === 'over_pruned' ? 'risk' : 'warn',
      badge: `${pf.activeSkuCount.toLocaleString('en-US')} SKUs · ${pf.sweetSpotStatus === 'optimal_zone' ? 'Pareto Zone' : pf.sweetSpotStatus === 'over_pruned' ? 'Over-Pruned' : 'Unpruned Tail'}`,
      liveContext: pf.tailCutPct === 0 && (pf.targetTailCutPct || 0) === 0 ? `${baseSkusLabel} active SKUs carry full setup and picking costs (€0 complexity saved, ${pfSleeperRisk.toFixed(1)}% sleeper risk${pfReintroFee > 0 ? `, ${fmtEurShort(pfReintroFee)} re-intro fee` : ''}).`
        : `${pf.tailCutPct}% active cut (${pf.activeSkuCount.toLocaleString('en-US')} SKUs) saves ${fmtEurShort(pf.complexityCostSavedEur)}/mo${pfExtraSuffix}.`,
      ruleOfThumb: game?.domainId === 'fashion_house'
        ? 'Prune 18–30% long-tail SKUs via 2-Mo (-70%) or 3-Mo (-60%) run-out instead of 1-Mo (-90%) fire sale; max 4%/mo re-onboarding at €2.5k/%.'
        : 'Prune 12–20% long-tail SKUs via 2-Mo (-70%) or 3-Mo (-60%) run-out instead of 1-Mo (-90%) fire sale; max 4%/mo re-onboarding at €2.5k/%.',
    },
    demand: {
      id: 'demand', stage: 3, noteId: 'fva_debiasing', tone: commercialTone,
      badge: dec.autoDebias ? `${preview.selectedModel.wapePct.toFixed(1)}% WAPE · Debiased` : `Sales ${fmtSignedPct(askDeltaPct, 1)} · Raw Blend`,
      liveContext: `Sales asks ${fmtSignedPct(askDeltaPct, 1)} vs ${mdlShort} (${highFvaLbl} ${fmtSignedPct(ecom?.deltaPct ?? 0, 1)} high-FVA signal; ${isFashion ? 'Brand VP' : 'Retail VP'} ${fmtSignedPct(vp?.deltaPct ?? 0, 1)} bias${dec.autoDebias ? `, -${fmtK(cons.trimmedUnits)} u trimmed` : ''}).`,
      ruleOfThumb: `Blend 35–45% commercial weight with Auto-Debias ON to capture ${highFvaLbl} signal without buying ${vpHistBias} ${vpFamLbl} hype.`,
    },
    air_mode: {
      id: 'air_mode', stage: 4, noteId: 'tailored_base_surge',
      tone: wastingAir || (needsAir && pm.stockoutUnits > 2_500 && dec.airChasePct < 6) ? 'warn' : (dec.airChasePct >= 20 && pm.co2Tonnes > greenCap ? 'risk' : 'good'),
      badge: dec.airChasePct === 0 ? `0% Air · Ocean Base (${availableWosWeeks.toFixed(1)}w avail)` : `${dec.airChasePct}% Air (${fmtK(c.totalAirUnits)} u · ${pm.co2Tonnes.toFixed(1)}t CO₂e)`,
      liveContext: wastingAir ? `${availableWosWeeks.toFixed(1)}w available cover already serves 100% demand — ${dec.airChasePct}% air burns €${logProf.airFreightEur.toFixed(2)}/u + ETS CO₂e for 0 extra sales.`
        : dec.airChasePct === 0 && !needsAir ? `${availableWosWeeks.toFixed(1)}w available cover serves 100% demand on €${logProf.oceanFreightEur.toFixed(2)}/u ocean base load (€0 air expedite waste).`
          : pm.stockoutUnits > 0 && dec.airChasePct < 8 ? `Shortfall (${fmtK(pm.stockoutUnits)} u short, ${availableWosWeeks.toFixed(1)}w avail / ${projectedEndWosWeeks.toFixed(1)}w end) — an 8–14% air bridge rescues sales across ${effLeadDays}d transit.`
            : `${dec.airChasePct}% air bridge (${fmtK(c.totalAirUnits)} u) buffers ${effLeadDays}d ocean transit at ${pm.co2Tonnes.toFixed(1)} / ${greenCap}t CO₂e.`,
      ruleOfThumb: `Hold 0% Air-Chase when available cover >= ${coverPol.airGuardAvailWos.toFixed(1)}w with 0 stockouts; surge 8–16% air only for shortages or >=44d transit.`,
    },
    ops_stance: {
      id: 'ops_stance', stage: 4, noteId: 'time_fences_bullwhip',
      tone: starving || c.pushbackSeverity === 'red' ? 'risk' : (c.pushbackSeverity === 'amber' || rampM1Pct >= 15 ? 'warn' : 'good'),
      badge: selOpt ? (selOpt.practitionerLabel || selOpt.label) : baselineOpsPosture.shortLabel,
      liveContext: starving ? `Rationing reduces incoming stock by ${fmtK(Math.abs(selOpt.pipelineDeltaUnits))} units. Projected monthly profit changes by ${fmtEurShort(selOpt.ebtDeltaEur, true)}.`
        : selOpt ? `${selOpt.practitionerLabel || selOpt.label} active: ${Math.round(c.basePeakHubUtilPct)}% → ${Math.round(c.peakHubUtilPct)}% peak DC (${selTrustTxt}, ${fmtEurShort(churnTaxEur)} M+0 churn).`
          : baselineOpsPosture.isRecommended ? `Pre-flex peak ${Math.round(c.basePeakHubUtilPct)}% DC / ${Math.round(c.factoryUtilPct)}% Mill (${nextM1Name} ${fmtSignedPct(rampM1Pct)}) — Hold Baseline (€0 flex) optimal.`
            : rampM1Pct >= 15 ? `${nextM1Name} ramps ${fmtSignedPct(rampM1Pct)} (${Math.round(c.basePeakHubUtilPct)}% DC now) — Pre-Build & Rebalance DCs smooths peak before M+0 locks.`
              : `Pre-flex ${Math.round(c.basePeakHubUtilPct)}% DC → ${Math.round(c.peakHubUtilPct)}% active (${nextM1Name} ${fmtSignedPct(rampM1Pct)} ramp, ${fmtEurShort(churnTaxEur)} M+0 churn).`,
      ruleOfThumb: 'Hold Baseline when balanced & M+1 ramp <15%; Pre-Build & Rebalance ahead of peaks; reserve Overtime & 3PL for >=95% breaches.',
    },
    pricing_wos: {
      id: 'pricing_wos', stage: 4, noteId: 'decision_centric_ibp', badge: coverBadge,
      tone: coverStatus === 'heavy' ? (dec.markdownAction === 'hold' && bestMdId !== 'hold' ? 'warn' : 'good') : (dec.markdownAction !== 'hold' && bestMdId === 'hold' ? 'risk' : 'good'),
      liveContext: decOverhangUnits > 0
        ? `${projectedEndWosWeeks.toFixed(1)}w cover leaves ~${fmtK(decOverhangUnits)} u above ${gateLabel} ${gateCapLbl} cap (Promo -15%: ${fmtEurShort(targEv.ebtDeltaVsHoldEur, true)}, -30%: ${fmtEurShort(clearEv.ebtDeltaVsHoldEur, true)}).`
        : `Projected ${projectedEndWosWeeks.toFixed(1)}w End-WOS (${coverStatus}) — Promo -15% shifts EBT ${fmtEurShort(targEv.ebtDeltaVsHoldEur, true)} vs Hold List Price.`,
      ruleOfThumb: isFashion
        ? 'Target ~8–10w best-in-class End Cover (12–14w portfolio); clear timely before Jan / Jul step-out so cover does not explode past 14w / 140k gate.'
        : 'Hold List Price inside 2.2–4.8w WOS (inelastic -0.8 lift dilutes margin); deploy Q4 promos only to clear >22k year-end overhang.',
    },
    customer_cts: {
      id: 'customer_cts', stage: 5, noteId: 'cts_otif_allocation',
      tone: slaEur >= 5_000 ? 'risk' : (shortage > 0 && dec.customerPolicy === 'fair_share' ? 'warn' : 'good'),
      badge: shortage > 0 ? `${fmtK(shortage)} u Shortage · ${polShort}` : `100% Served · ${polShort}`,
      liveContext: shortage > 0 ? `${fmtK(shortage)} u supply gap: ${polShort} incurs ${fmtEurShort(slaEur)} SLA chargebacks (Fair Share exposure: ${fmtEurShort(fairSla)}).`
        : `Zero shortage today (${polShort}, ${ca?.totals?.weightedDsoDays ?? 28}d DSO); Pocket-Margin LP pre-arms 95% Key-Account OTIF protection.`,
      ruleOfThumb: 'Use Pocket-Margin LP whenever supply tightens to shield 95% Key-Account (€11.50/u ≈3.2% PO debit at 85% OTIF) & 90% Boutique OTIF cliffs first.',
    },
  };

  const roleContextBySeat = {
    portfolio: { headline: `${pf.activeSkuCount.toLocaleString('en-US')} SKUs (${pf.tailCutPct}% pruned${pfFloor > 0 ? `, floor ${pfFloor}%` : ''}) · ${fmtEurShort(pf.complexityCostSavedEur)}/mo saved${pfReintroFee > 0 ? ` · -${fmtEurShort(pfReintroFee)} re-intro` : ''} · ${pfSleeperRisk.toFixed(1)}% sleeper risk`, horizonCue: windowCallout, guardrail: cards.portfolio.ruleOfThumb, noteId: 'whale_curve_portfolio' },
    sales: { headline: `Field ask ${fmtSignedPct(askDeltaPct, 1)} vs ${mdlShort} · ${coverBadge}`, horizonCue: windowCallout, guardrail: cards.demand.ruleOfThumb, noteId: 'fva_debiasing' },
    operations: { headline: `Mill ${Math.round(c.factoryUtilPct)}% · Peak DC ${Math.round(c.basePeakHubUtilPct)}% pre-flex · ${coverBadge}`, horizonCue: windowCallout, guardrail: cards.ops_stance.ruleOfThumb, noteId: 'time_fences_bullwhip' },
    logistics: { headline: `${availableWosWeeks.toFixed(1)}w avail cover · ${effLeadDays}d ocean · ${pm.co2Tonnes.toFixed(1)} / ${greenCap}t CO₂e`, horizonCue: windowCallout, guardrail: cards.air_mode.ruleOfThumb, noteId: 'tailored_base_surge' },
    customer: { headline: shortage > 0 ? `${fmtK(shortage)} u shortage · ${polShort} (${fmtEurShort(slaEur)} SLA risk)` : `${coverBadge} · ${polShort} (${ca?.totals?.weightedDsoDays ?? 28}d DSO)`, horizonCue: windowCallout, guardrail: cards.customer_cts.ruleOfThumb, noteId: 'cts_otif_allocation' },
  };

  const budgetUnitsRaw = game?.budgetBaseline?.[m]?.unitsSold ?? null;
  const budgetUnits = budgetUnitsRaw !== null && Number.isFinite(Number(budgetUnitsRaw))
    ? Math.round(Number(budgetUnitsRaw))
    : null;
  const demandForecastUnits = Math.round(Number(cons.totalConsensusUnits ?? pm.demandUnits ?? 0));
  const supplyPlanUnits = Math.min(pm.sellableUnits, pm.shippingCapacity);
  const salesTargetUnits = Math.round(Number(preview.salesInputs?.totalSalesUnits ?? demandForecastUnits));
  const fourNumbers = {
    demandForecastUnits,
    supplyPlanUnits,
    salesTargetUnits,
    budgetUnits,
    budgetGapUnits: budgetUnits !== null ? demandForecastUnits - budgetUnits : null,
    blindConsensus: Boolean(dec?.blindConsensus),
  };

  const ft = game?.domainId === 'fashion_house' ? preview?.fashionTelemetry : null;
  const ff = ft?.fashionFlow || null;
  const fashion = ft && ff ? {
    seasonTag: ft.seasonTag || ff.seasonTag,
    bindingMode: ft.bindingMode || ff.bindingMode,
    autoWaveUtilPct: ff.autoWaveUtilPct,
    manualSpaceUtilPct: ff.manualSpaceUtilPct,
    nonMoverUnits: ff.nonMoverEndUnits,
    preSoldSharePct,
    soldFromStockSharePct: preSoldSharePct !== null ? (100 - preSoldSharePct) : null,
    preSoldDwellWeeks: curObSplit?.preSoldDwellWeeks ?? 1.2,
    soldFromStockEndWosWeeks,
    proactiveVsReactiveNote: ff.proactiveOffloadUnits > 0
      ? `Proactive offload of ${fmtK(ff.proactiveOffloadUnits)} u ${ff.proactiveSavingsVsReactiveEur < 0 ? 'adds' : 'saves'} ${fmtEurShort(Math.abs(ff.proactiveSavingsVsReactiveEur))} in handling vs no diversion.`
      : ff.reactiveOverflowUnits > 0
        ? `${fmtK(ff.reactiveOverflowUnits)} u reactive overflow at 1.5× handling — pre-stage wholesale waves to cut cost.`
        : 'Automated Hub wave speed stays within budget this month.',
    illusionAlert: Boolean(ft.faceVsAllIn?.illusionAlert),
    weatherCallout: ft.weatherProfile
      ? `${ft.weatherProfile.regimeLabel} (${(ff.weatherDemandMult * 100 - 100 >= 0 ? '+' : '')}${round((ff.weatherDemandMult - 1) * 100, 0)}% weather mult)`
      : null,
  } : undefined;

  return {
    domainId: game?.domainId || 'consumer_goods',
    monthIdx: m, monthLabel,
    situation: {
      wosWeeks, availableWosWeeks, projectedEndWosWeeks,
      ...(isFashion ? { soldFromStockEndWosWeeks, preSoldSharePct } : {}),
      coverStatus, coverBadge, coverSummary, decOverhangUnits, timeFence, horizon, commercialBrief, supplyBrief, financeBrief, fourNumbers,
    },
    cards, markdownEvaluations, baselineOpsPosture, roleContextBySeat,
    ...(fashion ? { fashion } : {}),
  };
}
