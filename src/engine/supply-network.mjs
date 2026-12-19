/**
 * ChainCraft — 4-Tier Supply Network Graph & Operations Pushback Engine
 * Zero-dependency ESM module evaluating supplier, freight, hub, and channel
 * constraints, late-churn frozen commitment tax, GLEC emissions, and Ops responses.
 */

import {
  CHANNELS, DEFAULT_HUBS, FACTORY_OVERTIME_CAP, FACTORY_REGULAR_CAP, GLEC_FACTORS, FAMILY_IDS,
} from './catalog.mjs';
import { clamp, round } from './rng.mjs';

export const PUSHBACK_IDS = Object.freeze(['overtime_3pl', 'air_nearshore', 'rebalance_smooth', 'ration_defer']);

const BASE_NORTH_SHARE = 0.58;
const CHURN_FEE_EUR = 4.85;
const OVERTIME_FEE_EUR = 3.2;
const THREE_PL_FEE_EUR = 4.1;
const TRANSFER_FEE_EUR = 1.45;
const NEARSHORE_FEE_EUR = 2.6;
const AIR_FEE_EUR = 5.5;

const statusFromUtil = (pct, amberAt = 90, redAt = 100) => (pct >= redAt ? 'red' : pct >= amberAt ? 'amber' : 'ok');

function sumFamilyMap(map, fallback = 0) {
  if (!map || typeof map !== 'object') return Math.max(0, Number(fallback) || 0);
  const s = FAMILY_IDS.reduce((acc, fid) => acc + Math.max(0, Number(map[fid]) || 0), 0);
  return s > 0 ? s : Math.max(0, Number(fallback) || 0);
}

function calcCo2Tonnes(ocean, air, nearshore, leadTimeDays) {
  const detour = 1 + Math.max(0, leadTimeDays - 35) * 0.0175;
  const kg = ocean * GLEC_FACTORS.oceanKgPerUnit * detour + air * GLEC_FACTORS.airKgPerUnit + nearshore * GLEC_FACTORS.nearshoreKgPerUnit;
  return round(kg / 1000, 2);
}

function buildCoreFlow({
  demand, onHand, airChasePct, hubShiftPct, pullForwardPct, factoryCapMult, hubCapMult,
  nearshoreShare, extraAirUnits, overtimeFlex, overflow3pl, rationShare, equalizeHubs = false,
}) {
  const regCap = Math.max(20_000, Math.round(FACTORY_REGULAR_CAP * factoryCapMult));
  const otCap = Math.max(regCap + 5_000, Math.round(FACTORY_OVERTIME_CAP * factoryCapMult));
  const northCap = Math.max(18_000, Math.round(DEFAULT_HUBS[0].capUnits * hubCapMult));
  const centralCap = Math.max(16_000, Math.round(DEFAULT_HUBS[1].capUnits * hubCapMult));

  const effectiveDemand = Math.max(4_000, demand * (1 - rationShare));
  const smoothFactor = 1 - (clamp(pullForwardPct, 0, 30) / 100) * 0.45;
  const invGap = clamp(effectiveDemand * 0.16 - onHand * 0.18, 0, 18_000);
  const rawOrder = Math.max(4_000, effectiveDemand * smoothFactor + invGap);

  const airUnits = Math.round(rawOrder * (clamp(airChasePct, 0, 40) / 100) + extraAirUnits);
  const nearshoreUnits = Math.round(rawOrder * nearshoreShare);
  const oceanUnits = Math.max(0, Math.round(rawOrder - airUnits - nearshoreUnits * 0.65));

  const factoryLoad = oceanUnits + nearshoreUnits * 0.35;
  const effFactoryCap = overtimeFlex ? otCap : regCap;
  const factoryUtilPct = round((factoryLoad / regCap) * 100, 1);
  const overtimeUnits = Math.max(0, Math.round(factoryLoad - regCap));
  const factoryCapShortfall = Math.max(0, Math.round(factoryLoad - effFactoryCap));

  const totalReceipts = effectiveDemand * 0.94 + Math.max(0, invGap * 0.85);
  const hubLoadTotal = Math.round(onHand * 0.42 + totalReceipts * smoothFactor);
  const manualNorth = clamp(BASE_NORTH_SHARE - clamp(hubShiftPct, -30, 40) / 100, 0.25, 0.78);
  const eqNorth = northCap / Math.max(1, northCap + centralCap);
  const northShare = equalizeHubs ? eqNorth : manualNorth;
  const northLoad = Math.round(hubLoadTotal * northShare);
  const centralLoad = Math.max(0, hubLoadTotal - northLoad);

  const northHubUtilPct = round((northLoad / northCap) * 100, 1);
  const centralHubUtilPct = round((centralLoad / centralCap) * 100, 1);
  const rawOverflow = Math.max(0, northLoad - northCap) + Math.max(0, centralLoad - centralCap);
  const overflowUnits = overflow3pl ? 0 : rawOverflow;
  const absorbed3plUnits = overflow3pl ? rawOverflow : 0;
  const peakHubUtilPct = Math.max(northHubUtilPct, centralHubUtilPct);

  const constrainedSupplyUnits = Math.max(
    4_000,
    Math.round(demand + onHand * 0.12 - overflowUnits * 0.55 - factoryCapShortfall * 0.75 - (demand - effectiveDemand)),
  );

  return {
    regCap, otCap, northCap, centralCap, demand, effectiveDemand, rawOrder: Math.round(rawOrder),
    oceanUnits, airUnits, nearshoreUnits, factoryLoad: Math.round(factoryLoad), factoryUtilPct,
    overtimeUnits, factoryCapShortfall, northLoad, centralLoad, northHubUtilPct, centralHubUtilPct,
    peakHubUtilPct, overflowUnits, absorbed3plUnits, constrainedSupplyUnits,
  };
}

function buildGraph(flow, { airChasePct, leadTimeDays, hasShock }) {
  const northSt = statusFromUtil(flow.northHubUtilPct, 90, 100);
  const centralSt = statusFromUtil(flow.centralHubUtilPct, 90, 100);
  const factorySt = statusFromUtil(flow.factoryUtilPct, 94, 105);
  const nearSt = flow.nearshoreUnits > 12_000 ? 'amber' : 'ok';
  const airSt = airChasePct >= 20 ? 'red' : airChasePct >= 12 ? 'amber' : 'ok';
  const oceanSt = leadTimeDays >= 48 ? 'red' : leadTimeDays >= 40 ? 'amber' : 'ok';
  const fillRatio = clamp(flow.constrainedSupplyUnits / Math.max(1, flow.demand), 0.7, 1.05);
  const channelSt = fillRatio < 0.89 ? 'red' : fillRatio < 0.95 ? 'amber' : 'ok';
  const hubSum = Math.max(1, flow.northLoad + flow.centralLoad);

  const nodes = [
    {
      id: 'asia_mill', tier: 1, label: 'Asia Tier-1 Mill',
      metric: `${Math.round(flow.oceanUnits / 1000)}k u · cap ${Math.round(flow.regCap / 1000)}k`,
      utilPct: flow.factoryUtilPct, status: factorySt,
      causalNote: factorySt === 'red'
        ? `Exceeds regular cap by ${flow.overtimeUnits.toLocaleString('en-US')} units; triggers overtime or delivery slip.`
        : factorySt === 'amber' ? 'Approaching regular factory cap; pull-forward or nearshore flex recommended.'
          : 'Tier-1 mill operating comfortably within regular shift capacity.',
    },
    {
      id: 'nearshore_plant', tier: 1, label: 'Nearshore Flex Plant',
      metric: `${Math.round(flow.nearshoreUnits / 1000)}k u flex`,
      utilPct: round(clamp((flow.nearshoreUnits / 15_000) * 100, 0, 130), 1), status: nearSt,
      causalNote: 'Short-lead regional plant (+€2.60/u premium, 1.15 kg CO₂e/u) buffering peak demand.',
    },
    {
      id: 'ocean_lane', tier: 2, label: 'Ocean Container Lane',
      metric: `${Math.round(leadTimeDays)}d · ${Math.round(flow.oceanUnits / 1000)}k u`,
      utilPct: round(clamp((flow.oceanUnits / flow.regCap) * 100, 0, 140), 1), status: oceanSt,
      causalNote: oceanSt !== 'ok'
        ? `Extended ${Math.round(leadTimeDays)}d ocean transit inflates pipeline capital and voyage CO₂e.`
        : `Low-carbon base lane (${GLEC_FACTORS.oceanKgPerUnit} kg CO₂e/u baseline).`,
    },
    {
      id: 'air_lane', tier: 2, label: 'Air-Chase Express',
      metric: `${Math.round(flow.airUnits / 1000)}k u · ${Math.round(airChasePct)}%`,
      utilPct: round(clamp((flow.airUnits / 20_000) * 100, 0, 140), 1), status: airSt,
      causalNote: airSt === 'red'
        ? 'Heavy air expedite spikes freight cost and emits >20× ocean CO₂e per unit.'
        : 'Expedited bridge lane protecting acute stockouts at steep margin/carbon trade-off.',
    },
    {
      id: 'north_hub', tier: 3, label: 'North Hub DC',
      metric: `${Math.round(flow.northLoad / 1000)}k / ${Math.round(flow.northCap / 1000)}k`,
      utilPct: flow.northHubUtilPct, status: northSt,
      causalNote: northSt === 'red'
        ? `Exceeds cap (${Math.round(flow.northCap / 1000)}k); shift volume to Central Hub or book 3PL overflow.`
        : northSt === 'amber' ? 'High seasonal pallet density — monitor receiving dock throughput.'
          : hasShock ? 'Absorbing active shock flow within available dock headroom.' : 'Healthy storage buffer across North Hub.',
    },
    {
      id: 'central_hub', tier: 3, label: 'Central Hub DC',
      metric: `${Math.round(flow.centralLoad / 1000)}k / ${Math.round(flow.centralCap / 1000)}k`,
      utilPct: flow.centralHubUtilPct, status: centralSt,
      causalNote: centralSt === 'red'
        ? `Pallet cap (${Math.round(flow.centralCap / 1000)}k) breached — pull peak volume forward or expand 3PL.`
        : 'Receives rebalanced transfers to relieve North Hub congestion.',
    },
  ];

  const edges = [
    { from: 'asia_mill', to: 'ocean_lane', flowUnits: flow.oceanUnits, mode: 'ocean', status: oceanSt },
    { from: 'asia_mill', to: 'air_lane', flowUnits: Math.max(0, Math.round(flow.airUnits * 0.72)), mode: 'air', status: airSt },
    { from: 'nearshore_plant', to: 'air_lane', flowUnits: Math.max(0, Math.round(flow.airUnits * 0.28)), mode: 'air', status: nearSt },
    { from: 'nearshore_plant', to: 'central_hub', flowUnits: flow.nearshoreUnits, mode: 'road', status: nearSt },
    { from: 'ocean_lane', to: 'north_hub', flowUnits: Math.round(flow.oceanUnits * (flow.northLoad / hubSum)), mode: 'ocean', status: northSt },
    { from: 'ocean_lane', to: 'central_hub', flowUnits: Math.round(flow.oceanUnits * (flow.centralLoad / hubSum)), mode: 'ocean', status: centralSt },
    { from: 'air_lane', to: 'north_hub', flowUnits: Math.round(flow.airUnits * 0.65), mode: 'air', status: airSt },
    { from: 'air_lane', to: 'central_hub', flowUnits: Math.round(flow.airUnits * 0.35), mode: 'air', status: airSt },
  ];

  const totalOut = Math.min(flow.effectiveDemand, flow.constrainedSupplyUnits);
  for (const ch of CHANNELS) {
    const chFlow = Math.round(totalOut * ch.share);
    const chUtil = round(clamp(fillRatio * (ch.id === 'd2c' ? 102 : ch.id === 'wholesale' ? 96 : 99), 65, 110), 1);
    const st = ch.id === 'wholesale' && flow.effectiveDemand < flow.demand ? 'red' : channelSt;
    nodes.push({
      id: ch.id, tier: 4, label: ch.name,
      metric: `${Math.round(chFlow / 1000)}k u · ${Math.round(Math.min(100, fillRatio * 100))}%`,
      utilPct: chUtil, status: st,
      causalNote: st === 'red'
        ? 'Allocation shortfall hits wholesale/channel SLAs and incurs penalty fees.'
        : `Receiving ${Math.round(ch.share * 100)}% channel mix at ${ch.marginMult.toFixed(2)}× margin index.`,
    });
    const np = ch.id === 'd2c' ? 0.68 : ch.id === 'retail' ? 0.56 : 0.44;
    edges.push({ from: 'north_hub', to: ch.id, flowUnits: Math.round(chFlow * np), mode: 'road', status: northSt === 'red' ? 'amber' : st });
    edges.push({ from: 'central_hub', to: ch.id, flowUnits: Math.round(chFlow * (1 - np)), mode: 'road', status: centralSt === 'red' ? 'amber' : st });
  }
  return { nodes, edges };
}

function buildPushbackOptions(baseFlow, args, baseCo2) {
  const { demand, onHand, airChasePct, hubShiftPct, pullForwardPct, factoryCapMult, hubCapMult, leadTimeDays, carbonPriceEur } = args;
  const baseFill = Math.min(100, (baseFlow.constrainedSupplyUnits / Math.max(1, demand)) * 100);
  const specs = [
    {
      id: 'overtime_3pl', label: 'Approve Overtime & 3PL Overflow',
      summary: 'Run weekend factory shifts and lease temporary 3PL pallets to protect service.',
      nearshoreShare: 0.08, extraAirUnits: 0, overtimeFlex: true, overflow3pl: true, rationShare: 0,
      hubShiftDelta: 0, pullForwardDelta: 0, trustDelta: 2,
      costFn: (f) => f.overtimeUnits * OVERTIME_FEE_EUR + f.absorbed3plUnits * THREE_PL_FEE_EUR,
      effects: { overtimeFlex: true, overflow3pl: true },
    },
    {
      id: 'air_nearshore', label: 'Activate Air-Chase & Nearshore Flex',
      summary: 'Shift 14% volume to regional nearshore + fast air bridge to protect peak fill rate.',
      nearshoreShare: 0.22, extraAirUnits: Math.round(demand * 0.08), overtimeFlex: false, overflow3pl: false, rationShare: 0,
      hubShiftDelta: 4, pullForwardDelta: 4, trustDelta: 3,
      costFn: (f) => Math.max(0, f.nearshoreUnits - baseFlow.nearshoreUnits) * NEARSHORE_FEE_EUR + Math.max(0, f.airUnits - baseFlow.airUnits) * AIR_FEE_EUR,
      effects: { nearshoreDelta: 0.14, airUnitsDelta: Math.round(demand * 0.08), hubShiftDelta: 4, pullForwardDelta: 4 },
    },
    {
      id: 'rebalance_smooth', label: 'Rebalance Hubs & Pull-Forward Peak',
      summary: 'Equalize flow across North & Central DCs and pull forward 12% of peak receipts.',
      nearshoreShare: 0.10, extraAirUnits: 0, overtimeFlex: false, overflow3pl: false, rationShare: 0,
      hubShiftDelta: 0, pullForwardDelta: 12, trustDelta: 1, equalizeHubs: true,
      costFn: (f) => Math.abs(f.northLoad - baseFlow.northLoad) * TRANSFER_FEE_EUR + Math.round(demand * 0.04) * 1.1,
      effects: { hubShiftDelta: 0, pullForwardDelta: 12, nearshoreDelta: 0.02, equalizeHubs: true },
    },
    {
      id: 'ration_defer', label: 'Ops Pushback: Ration Wholesale & Defer Promo',
      summary: 'Enforce hard hub/factory caps, trim 8% wholesale allocation, preserve cash & CO₂e.',
      nearshoreShare: 0.06, extraAirUnits: 0, overtimeFlex: false, overflow3pl: false, rationShare: 0.08,
      hubShiftDelta: 4, pullForwardDelta: 0, trustDelta: -6,
      costFn: () => -Math.round(baseFlow.overflowUnits * 2.2 + baseFlow.overtimeUnits * 1.5),
      effects: { rationShare: 0.08, hubShiftDelta: 4 },
    },
  ];

  return specs.map((sp) => {
    const f = buildCoreFlow({
      demand, onHand, airChasePct,
      hubShiftPct: hubShiftPct + sp.hubShiftDelta, pullForwardPct: pullForwardPct + sp.pullForwardDelta,
      factoryCapMult, hubCapMult, nearshoreShare: sp.nearshoreShare, extraAirUnits: sp.extraAirUnits,
      overtimeFlex: sp.overtimeFlex, overflow3pl: sp.overflow3pl, rationShare: sp.rationShare,
      equalizeHubs: Boolean(sp.equalizeHubs),
    });
    const co2DeltaTonnes = round(calcCo2Tonnes(f.oceanUnits, f.airUnits, f.nearshoreUnits, leadTimeDays) - baseCo2, 1);
    const rawCost = sp.costFn(f);
    const ebtDeltaEur = Math.round(-(rawCost + (sp.rationShare > 0 ? demand * sp.rationShare * 18.5 : 0) + co2DeltaTonnes * carbonPriceEur));
    const fillRateDeltaPp = round(Math.min(100, (f.constrainedSupplyUnits / Math.max(1, demand)) * 100) - baseFill, 1);
    const hubPeakAfterPct = round(f.peakHubUtilPct, 1);
    return {
      id: sp.id, label: sp.label, summary: sp.summary, ebtDeltaEur, hubPeakAfterPct, fillRateDeltaPp,
      co2DeltaTonnes, trustDelta: sp.trustDelta,
      effects: { ...sp.effects, directCostEur: Math.round(rawCost), hubPeakAfterPct, fillRateDeltaPp, co2DeltaTonnes },
    };
  });
}

/**
 * Evaluate 4-tier supply constraints, utilization, Late-Churn tax, CO₂e, and Ops pushback.
 */
export function evaluateSupplyConstraints({
  consensusByFamily = null, totalConsensusUnits = 50_000, onHandByFamily = null, pipeline = null,
  leadTimeDays = 34, airChasePct = 6, hubShiftPct = 0, pullForwardPct = 0,
  carbonPriceEur = 85, shock = null, frozenCommitmentUnits = 0, opsResponseId = null,
} = {}) {
  const demand = Math.max(4_000, sumFamilyMap(consensusByFamily, totalConsensusUnits));
  const onHand = Math.max(0, sumFamilyMap(onHandByFamily, demand * 0.65));
  const factoryCapMult = clamp(Number(shock?.factoryCapMult ?? 1.0), 0.6, 1.3);
  const hubCapMult = clamp(Number(shock?.hubCapMult ?? 1.0), 0.6, 1.3);
  const effCarbon = clamp(Number(carbonPriceEur ?? 85), 0, 400);
  const effLead = clamp(Number(leadTimeDays ?? 34), 20, 80);
  const effAirPct = clamp(Number(airChasePct ?? 6), 0, 40);
  const effShift = clamp(Number(hubShiftPct ?? 0), -30, 40);
  const effPull = clamp(Number(pullForwardPct ?? 0), 0, 30);

  const baseFlow = buildCoreFlow({
    demand, onHand, airChasePct: effAirPct, hubShiftPct: effShift, pullForwardPct: effPull,
    factoryCapMult, hubCapMult, nearshoreShare: 0.08, extraAirUnits: 0, overtimeFlex: false, overflow3pl: false, rationShare: 0,
  });
  const baseCo2 = calcCo2Tonnes(baseFlow.oceanUnits, baseFlow.airUnits, baseFlow.nearshoreUnits, effLead);
  const pushbackOptions = buildPushbackOptions(
    baseFlow,
    { demand, onHand, airChasePct: effAirPct, hubShiftPct: effShift, pullForwardPct: effPull, factoryCapMult, hubCapMult, leadTimeDays: effLead, carbonPriceEur: effCarbon },
    baseCo2,
  );

  const pushbackReasons = [];
  if (baseFlow.northHubUtilPct >= 100) pushbackReasons.push(`North Hub DC at ${baseFlow.northHubUtilPct.toFixed(0)}% (+${Math.max(0, baseFlow.northLoad - baseFlow.northCap).toLocaleString('en-US')} overflow units).`);
  else if (baseFlow.northHubUtilPct >= 90) pushbackReasons.push(`North Hub DC running tight at ${baseFlow.northHubUtilPct.toFixed(0)}% pallet capacity.`);
  if (baseFlow.centralHubUtilPct >= 100) pushbackReasons.push(`Central Hub DC at ${baseFlow.centralHubUtilPct.toFixed(0)}% capacity.`);
  if (baseFlow.factoryUtilPct >= 105) pushbackReasons.push(`Asia Tier-1 Mill at ${baseFlow.factoryUtilPct.toFixed(0)}% (${baseFlow.overtimeUnits.toLocaleString('en-US')} overtime units).`);
  else if (baseFlow.factoryUtilPct >= 94) pushbackReasons.push(`Asia Tier-1 Mill nearing regular shift cap (${baseFlow.factoryUtilPct.toFixed(0)}%).`);
  if (shock && (factoryCapMult < 0.98 || hubCapMult < 0.98)) pushbackReasons.push(`${shock.title || 'Active shock'} tightens effective capacity.`);

  const pushbackSeverity = baseFlow.peakHubUtilPct >= 100 || baseFlow.factoryUtilPct >= 105 ? 'red'
    : baseFlow.peakHubUtilPct >= 90 || baseFlow.factoryUtilPct >= 94 || pushbackReasons.length > 0 ? 'amber' : 'none';

  const sel = opsResponseId ? pushbackOptions.find((o) => o.id === opsResponseId) : null;
  const effFlow = sel
    ? buildCoreFlow({
      demand, onHand, airChasePct: effAirPct,
      hubShiftPct: effShift + (sel.effects.hubShiftDelta || 0), pullForwardPct: effPull + (sel.effects.pullForwardDelta || 0),
      factoryCapMult, hubCapMult, nearshoreShare: 0.08 + (sel.effects.nearshoreDelta || 0),
      extraAirUnits: sel.effects.airUnitsDelta || 0, overtimeFlex: Boolean(sel.effects.overtimeFlex),
      overflow3pl: Boolean(sel.effects.overflow3pl), rationShare: sel.effects.rationShare || 0,
      equalizeHubs: Boolean(sel.effects.equalizeHubs),
    })
    : baseFlow;

  const co2Tonnes = sel ? calcCo2Tonnes(effFlow.oceanUnits, effFlow.airUnits, effFlow.nearshoreUnits, effLead) : baseCo2;
  const frozen = Math.max(0, Number(frozenCommitmentUnits) || 0);
  const frozenChurnUnits = frozen > 0 ? Math.round(Math.abs(effFlow.rawOrder - frozen)) : 0;
  const frozenChurnTaxEur = Math.round(frozenChurnUnits * CHURN_FEE_EUR);

  return {
    graph: buildGraph(effFlow, { airChasePct: effAirPct, leadTimeDays: effLead, hasShock: Boolean(shock) }),
    factoryUtilPct: effFlow.factoryUtilPct, northHubUtilPct: effFlow.northHubUtilPct,
    centralHubUtilPct: effFlow.centralHubUtilPct, peakHubUtilPct: effFlow.peakHubUtilPct,
    rawPeakHubUtilPct: baseFlow.peakHubUtilPct, overtimeUnits: effFlow.overtimeUnits,
    overflowUnits: effFlow.overflowUnits, absorbed3plUnits: effFlow.absorbed3plUnits,
    oceanUnits: effFlow.oceanUnits, airUnits: effFlow.airUnits, nearshoreUnits: effFlow.nearshoreUnits,
    plannedOrderUnits: effFlow.rawOrder, frozenChurnUnits, frozenChurnTaxEur,
    opsResponseCostEur: sel ? sel.effects.directCostEur : 0, selectedOpsResponseId: sel ? sel.id : null,
    hasPushback: pushbackSeverity !== 'none', pushbackSeverity, pushbackReasons, pushbackOptions,
    constrainedSupplyUnits: effFlow.constrainedSupplyUnits, co2Tonnes,
    pipelineHint: Array.isArray(pipeline) ? Math.round(pipeline.reduce((a, b) => a + (Number(b) || 0), 0)) : 0,
  };
}
