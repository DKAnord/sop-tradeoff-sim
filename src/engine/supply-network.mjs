/**
 * ChainCraft — 4-Tier Supply Network Graph & Operations Pushback Engine
 * Zero-dependency ESM module evaluating supplier, freight, hub, and channel
 * constraints, late-churn frozen commitment tax, GLEC emissions, and Ops responses.
 */

import { CHANNELS, FACTORY_OVERTIME_CAP, FACTORY_REGULAR_CAP, FAMILY_IDS } from './catalog.mjs';
import { getDomainCoverPolicy, getDomainLogisticsProfile, getDomainPack, getDomainWeightedCogs } from './domain-packs.mjs';
import { computeFashionOrderbookSplit, getFashionAutoWaveCap } from './fashion-physics.mjs';
import { resolvePackLabel } from './label-pack.mjs';
import { clamp, round } from './rng.mjs';
import { computeLateChurn } from './vintage-fva.mjs';

export const PUSHBACK_IDS = Object.freeze(['overtime_3pl', 'air_nearshore', 'rebalance_smooth', 'ration_defer']);

const BASE_NORTH_SHARE = 0.58;
const CHURN_FEE_EUR = 4.85;

const statusFromUtil = (pct, amberAt = 90, redAt = 100) => (pct >= redAt ? 'red' : pct >= amberAt ? 'amber' : 'ok');
const fmtInt = (val) => {
  const n = Math.round(Number(val) || 0);
  return `${n < 0 ? '-' : ''}${String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
};

function sumFamilyMap(map, fallback = 0) {
  if (!map || typeof map !== 'object') return Math.max(0, Number(fallback) || 0);
  const s = FAMILY_IDS.reduce((acc, fid) => acc + Math.max(0, Number(map[fid]) || 0), 0);
  return s > 0 ? s : Math.max(0, Number(fallback) || 0);
}

function effectiveAirScaleForUnits(totalAir, airEmissionScale = 1.0, safAirUnitsLeft = null) {
  const baseScale = clamp(Number(airEmissionScale ?? 1.0), 0.5, 1.5);
  if (baseScale >= 0.999 || safAirUnitsLeft === null || safAirUnitsLeft === undefined || !Number.isFinite(Number(safAirUnitsLeft))) {
    return baseScale;
  }
  const cleanTotal = Math.max(0, Number(totalAir) || 0);
  if (cleanTotal <= 0) return baseScale;
  const covered = Math.min(cleanTotal, Math.max(0, Number(safAirUnitsLeft)));
  const uncovered = Math.max(0, cleanTotal - covered);
  return round((covered * baseScale + uncovered * 1.0) / cleanTotal, 4);
}

function calcCo2Tonnes(ocean, air, nearshore, leadTimeDays, airEmissionScale = 1.0, instantAirUnits = 0, oceanDistanceDelta = 0, domainId = 'consumer_goods', oceanEmissionScale = 1.0, safAirUnitsLeft = null) {
  const logProf = getDomainLogisticsProfile(domainId);
  const distKm = Math.max(0, Number(oceanDistanceDelta) || 0);
  const detour = distKm > 0 ? 1 + distKm / 18_500 : 1 + Math.max(0, leadTimeDays - 35) * 0.0175;
  const effOceanScale = clamp(Number(oceanEmissionScale ?? 1.0), 0.5, 1.5);
  const totalAir = Math.max(0, Number(air) || 0) + Math.max(0, Number(instantAirUnits) || 0);
  const effAirScale = effectiveAirScaleForUnits(totalAir, airEmissionScale, safAirUnitsLeft);
  const kg = ocean * logProf.oceanKgCo2ePerUnit * detour * effOceanScale
    + totalAir * logProf.airKgCo2ePerUnit * effAirScale
    + nearshore * logProf.nearshoreKgCo2ePerUnit;
  return round(kg / 1000, 2);
}

function buildCoreFlow({
  demand, onHand, airChasePct, hubShiftPct, pullForwardPct, factoryCapMult, hubCapMult,
  factoryCapReliefMult = 1.0, palletCapReliefMult = 1.0,
  nearshoreShare, extraAirUnits, overtimeFlex, overflow3pl, rationShare, equalizeHubs = false, instantAirUnits = 0,
  backlogUnits = 0, policyMaturity = 'default', monthIdx = 0, horizonRmseUnits = 0,
  domainId = 'consumer_goods', proactiveOffloadPct = 0, baseConstrainedCap = null,
  minOceanOrderPct = 0, oceanDistanceDelta = 0, nonMoverUnits = 0, tailCutPct = 0,
}) {
  const isFashion = domainId === 'fashion_house';
  const { hubs: hubsCfg, seasonalityWeights: seasonWeights, annualBaseUnits: annualBase } = getDomainPack(domainId);
  const baseShare = isFashion ? 0.78 : BASE_NORTH_SHARE;
  const effOffload = isFashion ? clamp(Number(proactiveOffloadPct) || 0, 0, 40) : 0;

  const regCap = Math.max(20_000, Math.round(FACTORY_REGULAR_CAP * factoryCapMult * factoryCapReliefMult));
  const otCap = Math.max(regCap + 5_000, Math.round(FACTORY_OVERTIME_CAP * factoryCapMult * factoryCapReliefMult));
  const northCap = Math.max(
    18_000,
    Math.round((isFashion ? getFashionAutoWaveCap(monthIdx, hubCapMult) : hubsCfg[0].capUnits * hubCapMult) * palletCapReliefMult),
  );
  const centralCap = Math.max(16_000, Math.round(hubsCfg[1].capUnits * hubCapMult * palletCapReliefMult));

  const effectiveDemand = Math.max(4_000, demand * (1 - rationShare));
  const effPullPct = clamp(pullForwardPct, 0, 30);
  const preBuildShiftUnits = Math.round(effectiveDemand * (effPullPct / 100) * 0.30);
  const logProf = getDomainLogisticsProfile(domainId);
  const pullForwardHoldCostEur = Math.round(
    preBuildShiftUnits * (logProf.holdingFeePerUnitMo * 1.35 + getDomainWeightedCogs(domainId) * (logProf.annualWacc / 12) * 0.75),
  );
  const effBacklog = Math.max(0, Number(backlogUnits) || 0);
  let invGap;
  if (isFashion) {
    const pol = getDomainCoverPolicy('fashion_house');
    const sellableOh = Math.max(0, onHand - Math.min(onHand, Math.max(0, Number(nonMoverUnits) || 0)));
    const cutFrac = clamp(Number(tailCutPct || 0) / 28, 0, 1);
    const m = clamp(Math.trunc(Number(monthIdx) || 0), 0, 11);
    const curW = seasonWeights[m] || 1;
    const rawSlope = clamp(((seasonWeights[(m + 1) % 12] || 1) * 0.65 + (seasonWeights[(m + 2) % 12] || 1) * 0.35) / curW, 0.74, 1.30);
    const slope = policyMaturity === 'l1_static'
      ? 1.0
      : policyMaturity === 'l3_dynamic'
        ? rawSlope
        : 1 + (rawSlope - 1) * 0.75;
    const refDem = policyMaturity === 'l1_static' ? (annualBase / 12) : effectiveDemand * slope;
    const fwdSplit = computeFashionOrderbookSplit({ monthIdx: (m + 1) % 12, totalDemandUnits: refDem });
    const preSoldStagingTarget = (fwdSplit.preSoldDemandUnits / 4.33) * pol.preSoldDwellWeeks;
    const preGateDrain = policyMaturity === 'l3_dynamic' && (m === 4 || m === 5 || m === 10 || m === 11) ? 0.82 : 1.0;
    const stockBackedWeeks = (pol.baseStockBackedWeeks + (1 - cutFrac) * pol.tailFragStockBackedWeeks) * preGateDrain;
    const soldFromStockTarget = (fwdSplit.soldFromStockDemandUnits / 4.33) * stockBackedWeeks;
    const errAdd = policyMaturity === 'l2_error' && horizonRmseUnits > 0 ? horizonRmseUnits * 0.45 : 0;
    const targetSellable = preSoldStagingTarget + soldFromStockTarget + errAdd;
    invGap = clamp((targetSellable - sellableOh) * 0.44, policyMaturity === 'l3_dynamic' ? -Math.round(effectiveDemand * 0.24) : -Math.round(effectiveDemand * 0.16), 18_000);
  } else if (policyMaturity === 'default' && effBacklog === 0) {
    invGap = clamp(effectiveDemand * 0.16 - onHand * 0.18, 0, 18_000);
  } else if (policyMaturity === 'l1_static') {
    invGap = clamp((annualBase / 12) * 0.16 - onHand * 0.18, 0, 18_000);
  } else if (policyMaturity === 'l2_error') {
    const errBuf = horizonRmseUnits > 0 ? horizonRmseUnits * 1.15 : effectiveDemand * 0.18;
    invGap = clamp(errBuf - onHand * 0.18, 0, 22_000);
  } else if (policyMaturity === 'l3_dynamic') {
    const m = clamp(Math.trunc(Number(monthIdx) || 0), 0, 11);
    const curW = seasonWeights[m] || 1;
    const nextW1 = m + 1 < 12 ? seasonWeights[m + 1] : 0.72;
    const nextW2 = m + 2 < 12 ? seasonWeights[m + 2] : 0.70;
    const slopeRatio = (nextW1 * 0.65 + nextW2 * 0.35) / curW;
    const targetBuf = m >= 10 ? effectiveDemand * 0.06 : effectiveDemand * 0.18 * clamp(slopeRatio, 0.78, 1.32);
    invGap = clamp(targetBuf - onHand * 0.18, 0, 24_000);
  } else {
    invGap = clamp(effectiveDemand * 0.16 - onHand * 0.18, 0, 18_000);
  }
  const effMinOceanPct = clamp(Number(minOceanOrderPct) || 0, 0, 150);
  const effOceanDistDelta = clamp(Number(oceanDistanceDelta) || 0, 0, 20_000);
  const oceanDistanceKm = 18_500 + effOceanDistDelta;
  const voyagePipeBuffer = effOceanDistDelta > 0 ? Math.round(effectiveDemand * (effOceanDistDelta / 18_500) * 0.12) : 0;
  const baseRawOrder = Math.max(4_000, effectiveDemand + invGap + effBacklog + voyagePipeBuffer);

  const baseOrderInt = Math.round(baseRawOrder);
  const airUnits = Math.min(baseOrderInt, Math.round(baseRawOrder * (clamp(airChasePct, 0, 40) / 100) + extraAirUnits));
  const nearshoreUnits = Math.min(Math.max(0, baseOrderInt - airUnits), Math.round(baseRawOrder * nearshoreShare));
  const baseOceanUnits = Math.max(0, baseOrderInt - airUnits - nearshoreUnits);
  const moqFloorUnits = effMinOceanPct > 0 ? Math.round(effectiveDemand * (effMinOceanPct / 100)) : 0;
  const oceanUnits = Math.max(baseOceanUnits, moqFloorUnits);
  const moqSurplusUnits = Math.max(0, oceanUnits - baseOceanUnits);
  const rawOrder = oceanUnits + airUnits + nearshoreUnits;
  const asiaAirOut = Math.round(airUnits * 0.72);
  const preBuildFactoryReliefUnits = Math.round(preBuildShiftUnits * 0.45);
  const factoryLoad = Math.max(4_000, oceanUnits + asiaAirOut + Math.round(Math.max(0, Number(instantAirUnits) || 0) * 0.72) + Math.round(nearshoreUnits * 0.25) - preBuildFactoryReliefUnits);

  const effFactoryCap = overtimeFlex ? otCap : regCap;
  const factoryUtilPct = round((factoryLoad / regCap) * 100, 1);
  const factoryEffUtilPct = round((factoryLoad / effFactoryCap) * 100, 1);
  const overtimeUnits = Math.max(0, Math.round(factoryLoad - regCap));
  const factoryCapShortfall = Math.max(0, Math.round(factoryLoad - effFactoryCap));

  const totalReceipts = effectiveDemand * 0.94 + Math.max(0, invGap * 0.85) + moqSurplusUnits * 0.35;
  const hubLoadTotal = Math.max(4_000, Math.round(onHand * (isFashion ? 0.10 : 0.42) + totalReceipts - preBuildShiftUnits));
  const eqNorth = northCap / Math.max(1, northCap + centralCap);
  const manualNorth = clamp(
    baseShare - clamp(hubShiftPct, -30, 40) / 100 - (effOffload / 100) * 0.65,
    0.25,
    isFashion ? 0.85 : 0.78,
  );
  const northShare = equalizeHubs
    ? (isFashion && effOffload > 0 ? Math.min(eqNorth, manualNorth) : eqNorth)
    : manualNorth;
  const effectiveHubShiftPct = round((baseShare - northShare) * 100, 1);
  const northLoad = Math.round(hubLoadTotal * northShare);
  const centralLoad = Math.max(0, hubLoadTotal - northLoad);

  const northHubUtilPct = round((northLoad / northCap) * 100, 1);
  const centralHubUtilPct = round((centralLoad / centralCap) * 100, 1);
  const rawOverflow = Math.max(0, northLoad - northCap) + Math.max(0, centralLoad - centralCap);
  const overflowUnits = overflow3pl ? 0 : rawOverflow;
  const absorbed3plUnits = overflow3pl ? rawOverflow : 0;
  const peakHubUtilPct = Math.max(northHubUtilPct, centralHubUtilPct);

  const ohBuf = isFashion
    ? Math.min(Math.max(0, onHand - Math.min(onHand, Math.max(0, Number(nonMoverUnits) || 0))) * 0.04, 4_500)
    : onHand * 0.12;
  const rawConstrained = Math.max(
    4_000,
    Math.round(demand + ohBuf - overflowUnits * 0.55 - factoryCapShortfall * 0.75 - (demand - effectiveDemand)),
  );
  const constrainedSupplyUnits = baseConstrainedCap !== null && rationShare > 0
    ? Math.max(4_000, Math.min(rawConstrained, Math.round(baseConstrainedCap * (1 - rationShare))))
    : rawConstrained;

  return {
    regCap, otCap, effFactoryCap, northCap, centralCap, demand, effectiveDemand, rawOrder: Math.round(rawOrder),
    oceanUnits, airUnits, instantAirUnits, totalAirUnits: airUnits + instantAirUnits, nearshoreUnits,
    minOceanOrderPct: effMinOceanPct, moqFloorUnits, moqSurplusUnits,
    oceanDistanceDelta: effOceanDistDelta, oceanDistanceKm,
    factoryLoad: Math.round(factoryLoad), factoryUtilPct, factoryEffUtilPct, overtimeFlex, overflow3pl,
    overtimeUnits, factoryCapShortfall, northLoad, centralLoad, northHubUtilPct, centralHubUtilPct,
    peakHubUtilPct, rawOverflow, overflowUnits, absorbed3plUnits, constrainedSupplyUnits,
    effectiveHubShiftPct, effectivePullForwardPct: effPullPct, pullForwardHoldCostEur, preBuildShiftUnits, rationShare,
  };
}

// Full graphs and fast projections use the same thresholds and allocation rules.
function nodeStatuses(flow, airChasePct, leadTimeDays) {
  const northSt = flow.overflow3pl && flow.northHubUtilPct >= 100 ? 'amber' : statusFromUtil(flow.northHubUtilPct, 90, 100);
  const centralSt = flow.overflow3pl && flow.centralHubUtilPct >= 100 ? 'amber' : statusFromUtil(flow.centralHubUtilPct, 90, 100);
  const factorySt = flow.factoryCapShortfall > 0 ? 'red' : flow.factoryLoad > flow.regCap ? 'amber' : statusFromUtil(flow.factoryUtilPct, 94, 105);
  const nearSt = flow.nearshoreUnits > 12_000 ? 'amber' : 'ok';
  const airSt = flow.totalAirUnits >= 10_000 || airChasePct >= 20 ? 'red' : flow.totalAirUnits >= 5_500 || airChasePct >= 12 ? 'amber' : 'ok';
  const oceanSt = leadTimeDays >= 48 || flow.oceanDistanceDelta >= 6_000 ? 'red' : leadTimeDays >= 40 || flow.oceanDistanceDelta >= 3_000 ? 'amber' : 'ok';
  return { northSt, centralSt, factorySt, nearSt, airSt, oceanSt };
}

function channelFills(flow) {
  const fillRatio = clamp(flow.constrainedSupplyUnits / Math.max(1, flow.demand), 0.5, 1.0);
  const rationedUnits = Math.max(0, flow.demand - flow.effectiveDemand);
  return CHANNELS.map(ch => {
    const chDem = flow.demand * ch.share;
    const chRation = ch.id === 'wholesale' ? rationedUnits : 0;
    const chFillRatio = ch.id === 'wholesale' && chRation > 0
      ? clamp(Math.min(fillRatio, 1 - chRation / Math.max(1, chDem)), 0.5, 1.0)
      : fillRatio;
    const chFillPct = round(clamp(chFillRatio * 100, 0, 100), 0);
    const chFlow = Math.round(chDem * chFillRatio);
    const st = chFillPct < 89 ? 'red' : chFillPct < 95 ? 'amber' : 'ok';
    return { ch, chRation, chFillPct, chFlow, st };
  });
}

function buildGraph(flow, { statuses, channels, leadTimeDays, hasShock, airEmissionScale = 1.0, autoHubName = 'North Hub DC', manualHubName = 'Central Hub DC', logProf = getDomainLogisticsProfile('consumer_goods') }) {
  const airOceanRatio = Math.round(logProf.airKgCo2ePerUnit / logProf.oceanKgCo2ePerUnit);
  const safPct = Math.round((1 - airEmissionScale) * 100);
  const safRatio = Math.round((logProf.airKgCo2ePerUnit * airEmissionScale) / logProf.oceanKgCo2ePerUnit);
  const { northSt, centralSt, factorySt, nearSt, airSt, oceanSt } = statuses;
  const hubSum = Math.max(1, flow.northLoad + flow.centralLoad);
  const northCapLabel = flow.overflow3pl && flow.northLoad > flow.northCap ? `${Math.round(flow.northCap / 1000)}k+3PL` : `${Math.round(flow.northCap / 1000)}k`;
  const centralCapLabel = flow.overflow3pl && flow.centralLoad > flow.centralCap ? `${Math.round(flow.centralCap / 1000)}k+3PL` : `${Math.round(flow.centralCap / 1000)}k`;
  const millCapLabel = flow.overtimeFlex && flow.overtimeUnits > 0 ? `${Math.round(flow.effFactoryCap / 1000)}k OT` : `${Math.round(flow.regCap / 1000)}k`;
  const airMetric = flow.instantAirUnits > 0
    ? `${Math.round(flow.totalAirUnits / 1000)}k u (${Math.round(flow.instantAirUnits / 1000)}k bridge)`
    : `${Math.round(flow.totalAirUnits / 1000)}k u · cap 20k`;

  const nodes = [
    {
      id: 'asia_mill', tier: 1, label: 'Asia Tier-1 Mill', metricKind: 'util',
      metric: `${Math.round(flow.factoryLoad / 1000)}k / ${millCapLabel}`,
      utilPct: flow.overtimeFlex ? flow.factoryEffUtilPct : flow.factoryUtilPct, status: factorySt,
      causalNote: factorySt === 'red'
        ? `Exceeds cap by ${fmtInt(flow.factoryCapShortfall)} units; triggers overtime or delivery slip.`
        : flow.overtimeUnits > 0 && flow.overtimeFlex
          ? `Running ${fmtInt(flow.overtimeUnits)} overtime units within approved OT cap.`
          : factorySt === 'amber' ? 'Approaching regular factory cap; pull-forward or nearshore flex recommended.'
            : 'Tier-1 mill operating comfortably within regular shift capacity.',
    },
    {
      id: 'nearshore_plant', tier: 1, label: 'Nearshore Flex Plant', metricKind: 'util',
      metric: `${Math.round(flow.nearshoreUnits / 1000)}k u flex`,
      utilPct: round(clamp((flow.nearshoreUnits / 15_000) * 100, 0, 130), 1), status: nearSt,
      causalNote: `Short-lead regional plant (+€${logProf.nearshoreFreightPremEur.toFixed(2)}/u premium, ${logProf.nearshoreKgCo2ePerUnit.toFixed(2)} kg CO₂e/u) buffering peak demand.`,
    },
    {
      id: 'ocean_lane', tier: 2, label: 'Ocean Container Lane', metricKind: 'util',
      metric: `${Math.round(leadTimeDays)}d · ${Math.round(flow.oceanUnits / 1000)}k u`,
      utilPct: round(clamp((flow.oceanUnits / flow.regCap) * 100, 0, 140), 1), status: oceanSt,
      causalNote: flow.oceanDistanceDelta > 0
        ? `Cape detour (+${fmtInt(flow.oceanDistanceDelta)} km, ${fmtInt(flow.oceanDistanceKm)} km voyage · ${Math.round(leadTimeDays)}d) inflates pipeline capital and ocean CO₂e.`
        : oceanSt !== 'ok'
          ? `Extended ${Math.round(leadTimeDays)}d ocean transit inflates pipeline capital and voyage CO₂e.`
          : `Low-carbon base lane (${logProf.oceanKgCo2ePerUnit} kg CO₂e/u baseline).`,
    },
    {
      id: 'air_lane', tier: 2, label: 'Air-Chase Express', metricKind: 'util',
      metric: airMetric,
      utilPct: round(clamp((flow.totalAirUnits / 20_000) * 100, 0, 140), 1), status: airSt,
      causalNote: airSt === 'red'
        ? (airEmissionScale < 0.9
          ? `Heavy air expedite spikes freight cost (~${safRatio}× ocean CO₂e/u even with active SAF certificates).`
          : `Heavy air expedite spikes freight cost and emits ~${airOceanRatio}× ocean CO₂e per unit.`)
        : (airEmissionScale < 0.99
          ? `Expedited SAF-backed bridge lane (-${safPct}% air CO₂e, ~${safRatio}× ocean) protecting acute stockouts.`
          : 'Expedited bridge lane protecting acute stockouts at steep margin/carbon trade-off.'),
    },
    {
      id: 'north_hub', tier: 3, label: autoHubName, metricKind: 'util',
      metric: `${Math.round(flow.northLoad / 1000)}k / ${northCapLabel}`,
      utilPct: flow.northHubUtilPct, status: northSt,
      causalNote: flow.overflow3pl && flow.northLoad > flow.northCap
        ? `Overflow absorbed by temporary 3PL pallets (${fmtInt(flow.northLoad - flow.northCap)} u).`
        : northSt === 'red' ? `Exceeds cap (${Math.round(flow.northCap / 1000)}k); shift volume to ${manualHubName} or book 3PL overflow.`
          : northSt === 'amber' ? 'High seasonal pallet density — monitor receiving dock throughput.'
            : hasShock ? 'Absorbing active shock flow within available dock headroom.' : `Healthy storage buffer across ${autoHubName}.`,
    },
    {
      id: 'central_hub', tier: 3, label: manualHubName, metricKind: 'util',
      metric: `${Math.round(flow.centralLoad / 1000)}k / ${centralCapLabel}`,
      utilPct: flow.centralHubUtilPct, status: centralSt,
      causalNote: flow.overflow3pl && flow.centralLoad > flow.centralCap
        ? `Overflow absorbed by temporary 3PL pallets (${fmtInt(flow.centralLoad - flow.centralCap)} u).`
        : centralSt === 'red' ? `Pallet cap (${Math.round(flow.centralCap / 1000)}k) breached — pull peak volume forward or expand 3PL.`
          : `Receives rebalanced transfers to relieve ${autoHubName} congestion.`,
    },
  ];

  const oceanEdgeSt = (hubSt) => (oceanSt === 'red' || hubSt === 'red' ? 'red' : oceanSt === 'amber' || hubSt === 'amber' ? 'amber' : 'ok');
  const edges = [
    { from: 'asia_mill', to: 'ocean_lane', flowUnits: flow.oceanUnits, mode: 'ocean', status: oceanSt },
    { from: 'asia_mill', to: 'air_lane', flowUnits: Math.max(0, Math.round(flow.airUnits * 0.72) + flow.instantAirUnits), mode: 'air', status: airSt },
    { from: 'nearshore_plant', to: 'air_lane', flowUnits: Math.max(0, Math.round(flow.airUnits * 0.28)), mode: 'air', status: nearSt },
    { from: 'nearshore_plant', to: 'central_hub', flowUnits: flow.nearshoreUnits, mode: 'road', status: nearSt },
    { from: 'ocean_lane', to: 'north_hub', flowUnits: Math.round(flow.oceanUnits * (flow.northLoad / hubSum)), mode: 'ocean', status: oceanEdgeSt(northSt) },
    { from: 'ocean_lane', to: 'central_hub', flowUnits: Math.round(flow.oceanUnits * (flow.centralLoad / hubSum)), mode: 'ocean', status: oceanEdgeSt(centralSt) },
    { from: 'air_lane', to: 'north_hub', flowUnits: Math.round(flow.totalAirUnits * 0.65), mode: 'air', status: airSt },
    { from: 'air_lane', to: 'central_hub', flowUnits: Math.round(flow.totalAirUnits * 0.35), mode: 'air', status: airSt },
  ];

  for (const { ch, chRation, chFillPct, chFlow, st } of channels) {
    nodes.push({
      id: ch.id, tier: 4, label: ch.name, metricKind: 'fill',
      metric: `${Math.round(chFlow / 1000)}k u fill`,
      utilPct: chFillPct, status: st,
      causalNote: st !== 'ok'
        ? ch.id === 'wholesale' && chRation > 0
          ? `Wholesale rationed by ${fmtInt(chRation)} u (${chFillPct}% fill) to defend hubs and D2C margin.`
          : `Allocation shortfall (${chFillPct}% fill) risks SLA penalties.`
        : `Receiving ${Math.round(ch.share * 100)}% channel mix at ${ch.marginMult.toFixed(2)}× margin index.`,
    });
    const np = ch.id === 'd2c' ? 0.68 : ch.id === 'retail' ? 0.56 : 0.44;
    edges.push({ from: 'north_hub', to: ch.id, flowUnits: Math.round(chFlow * np), mode: 'road', status: northSt === 'red' ? 'amber' : st });
    edges.push({ from: 'central_hub', to: ch.id, flowUnits: Math.round(chFlow * (1 - np)), mode: 'road', status: centralSt === 'red' ? 'amber' : st });
  }
  return { nodes, edges };
}

function buildPushbackOptions(baseFlow, args, baseCo2, onlyId = null) {
  const {
    demand, onHand, airChasePct, hubShiftPct, pullForwardPct, factoryCapMult, hubCapMult,
    factoryCapReliefMult = 1.0, palletCapReliefMult = 1.0,
    leadTimeDays, carbonPriceEur, airEmissionScale, oceanEmissionScale = 1.0, safAirUnitsLeft = null, instantAirUnits,
    backlogUnits = 0, policyMaturity = 'default', monthIdx = 0, horizonRmseUnits = 0,
    domainId = 'consumer_goods', proactiveOffloadPct = 0,
    minOceanOrderPct = 0, oceanDistanceDelta = 0, nonMoverUnits = 0, tailCutPct = 0,
  } = args;
  const logProf = getDomainLogisticsProfile(domainId);
  const baseFill = Math.min(100, (baseFlow.constrainedSupplyUnits / Math.max(1, demand)) * 100);
  const specs = [
    {
      id: 'overtime_3pl', label: 'Approve Overtime & 3PL Overflow',
      practitionerLabel: 'Authorize Overtime & 3PL Overflow', shortLabel: 'Authorize Overtime & 3PL',
      summary: 'Run weekend factory shifts and lease temporary 3PL pallets to protect service.',
      nearshoreShare: 0.08, extraAirUnits: 0, overtimeFlex: true, overflow3pl: true, rationShare: 0,
      hubShiftDelta: 0, pullForwardDelta: 0, trustDelta: 2,
      costFn: (f) => f.overtimeUnits * logProf.overtimeFeeEur + f.absorbed3plUnits * logProf.threePlOverflowFeeEur,
      effects: { overtimeFlex: true, overflow3pl: true },
    },
    {
      id: 'air_nearshore', label: 'Activate Air-Chase & Nearshore Flex',
      practitionerLabel: 'Nearshore & Air-Bridge Flex', shortLabel: 'Nearshore & Air-Bridge',
      summary: 'Shift 14% volume to regional nearshore + fast air bridge to protect peak fill rate.',
      nearshoreShare: 0.22, extraAirUnits: Math.round(demand * 0.08), overtimeFlex: false, overflow3pl: false, rationShare: 0,
      hubShiftDelta: 4, pullForwardDelta: 4, trustDelta: 3,
      costFn: (f) => Math.max(0, f.nearshoreUnits - baseFlow.nearshoreUnits) * logProf.nearshoreFreightPremEur + Math.max(0, f.airUnits - baseFlow.airUnits) * logProf.airFreightEur,
      effects: { nearshoreDelta: 0.14, airUnitsDelta: Math.round(demand * 0.08), hubShiftDelta: 4, pullForwardDelta: 4 },
    },
    {
      id: 'rebalance_smooth', label: 'Rebalance Hubs & Pull-Forward Peak',
      practitionerLabel: 'Pre-Build & Rebalance DCs', shortLabel: 'Pre-Build & Rebalance',
      summary: domainId === 'fashion_house'
        ? 'Equalize flow across Automated Hub & Manual Overflow and pull forward 12% of peak receipts.'
        : 'Equalize flow across North & Central DCs and pull forward 12% of peak receipts.',
      nearshoreShare: 0.10, extraAirUnits: 0, overtimeFlex: false, overflow3pl: false, rationShare: 0,
      hubShiftDelta: 0, pullForwardDelta: 12, trustDelta: 1, equalizeHubs: true,
      costFn: (f) => Math.abs(f.northLoad - baseFlow.northLoad) * logProf.transferFeeEur + Math.round(demand * 0.04) * (domainId === 'fashion_house' ? 0.45 : 0.95),
      effects: { hubShiftDelta: 0, pullForwardDelta: 12, nearshoreDelta: 0.02, equalizeHubs: true },
    },
    {
      id: 'ration_defer', label: 'Ops Pushback: Ration Wholesale & Defer Promo',
      practitionerLabel: 'Shortage Triage: Defer Promo & Cap Allocation', shortLabel: 'Shortage Triage (Ration)',
      summary: 'Enforce hard hub/factory caps, trim 8% wholesale allocation, preserve cash & CO₂e.',
      nearshoreShare: 0.06, extraAirUnits: 0, overtimeFlex: false, overflow3pl: false, rationShare: 0.08,
      hubShiftDelta: 4, pullForwardDelta: 0, trustDelta: -6,
      costFn: () => 0,
      effects: { rationShare: 0.08, hubShiftDelta: 4 },
    },
  ];

  const activeSpecs = onlyId ? specs.filter((sp) => sp.id === onlyId) : specs;
  return activeSpecs.map((sp) => {
    const f = buildCoreFlow({
      demand, onHand, airChasePct,
      hubShiftPct: hubShiftPct + sp.hubShiftDelta, pullForwardPct: pullForwardPct + sp.pullForwardDelta,
      factoryCapMult, hubCapMult, factoryCapReliefMult, palletCapReliefMult,
      nearshoreShare: sp.nearshoreShare, extraAirUnits: sp.extraAirUnits,
      overtimeFlex: sp.overtimeFlex, overflow3pl: sp.overflow3pl, rationShare: sp.rationShare,
      equalizeHubs: Boolean(sp.equalizeHubs), instantAirUnits,
      backlogUnits, policyMaturity, monthIdx, horizonRmseUnits,
      domainId, proactiveOffloadPct, minOceanOrderPct, oceanDistanceDelta, nonMoverUnits, tailCutPct,
      baseConstrainedCap: sp.rationShare > 0 ? baseFlow.constrainedSupplyUnits : null,
    });
    const co2DeltaTonnes = round(calcCo2Tonnes(f.oceanUnits, f.airUnits, f.nearshoreUnits, leadTimeDays, airEmissionScale, instantAirUnits, oceanDistanceDelta, domainId, oceanEmissionScale, safAirUnitsLeft) - baseCo2, 1);
    const rawCost = sp.costFn(f);
    const ebtDeltaEur = Math.round(-(rawCost + (sp.rationShare > 0 ? Math.max(0, baseFlow.constrainedSupplyUnits - f.constrainedSupplyUnits) * 14 : 0) + co2DeltaTonnes * carbonPriceEur));
    const fillRateDeltaPp = round(Math.min(100, (f.constrainedSupplyUnits / Math.max(1, demand)) * 100) - baseFill, 1);
    const hubPeakAfterPct = round(f.peakHubUtilPct, 1);
    return {
      id: sp.id, label: sp.label, practitionerLabel: sp.practitionerLabel, displayLabel: sp.practitionerLabel,
      shortLabel: sp.shortLabel, summary: sp.summary, ebtDeltaEur, hubPeakAfterPct, fillRateDeltaPp,
      co2DeltaTonnes, trustDelta: sp.trustDelta,
      effects: { ...sp.effects, directCostEur: Math.round(rawCost), hubPeakAfterPct, fillRateDeltaPp, co2DeltaTonnes },
    };
  });
}

/** Evaluate 4-tier supply constraints, utilization, Late-Churn tax, CO₂e, and Ops pushback. */
export function evaluateSupplyConstraints({
  consensusByFamily = null, totalConsensusUnits = 50_000, onHandByFamily = null, pipeline = null,
  leadTimeDays = 34, airChasePct = 6, hubShiftPct = 0, pullForwardPct = 0,
  carbonPriceEur = 85, airEmissionScale = 1.0, oceanEmissionScale = 1.0, safAirUnitsLeft = null, instantAirUnits = 0,
  shock = null, frozenCommitmentUnits = 0, prevLag1Total = null, prevLag2Total = null,
  prevLag1ByFamily = null, prevLag2ByFamily = null,
  useVintageChurn = false, vintageConsensusUnits = null, vintageConsensusByFamily = null, opsResponseId = null, skipPushbackOptions = false,
  skipGraph = false,
  portfolioMeta = null,
  backlogUnits = 0, policyMaturity = 'default', monthIdx = 0, horizonRmseUnits = 0,
  domainId = 'consumer_goods', proactiveOffloadPct = 0, labelPack = null,
  minOceanOrderPct = null, oceanDistanceDelta = null, nonMoverUnits = 0,
} = {}) {
  const isFashion = domainId === 'fashion_house';
  const hubsCfg = getDomainPack(domainId).hubs;
  const autoHubName = isFashion ? resolvePackLabel(labelPack, 'hubs.auto', hubsCfg[0].name) : hubsCfg[0].name;
  const manualHubName = isFashion ? resolvePackLabel(labelPack, 'hubs.manual', hubsCfg[1].name) : hubsCfg[1].name;
  const effOffload = isFashion ? clamp(Number(proactiveOffloadPct) || 0, 0, 40) : 0;

  const demand = Math.max(4_000, sumFamilyMap(consensusByFamily, totalConsensusUnits));
  const onHand = Math.max(0, sumFamilyMap(onHandByFamily, demand * 0.65));
  const factoryCapMult = clamp(Number(shock?.factoryCapMult ?? 1.0), 0.6, 1.3);
  const hubCapMult = clamp(Number(shock?.hubCapMult ?? 1.0), 0.6, 1.3);
  const factoryCapReliefMult = clamp(Number(portfolioMeta?.factoryCapReliefMult ?? 1.0), 0.85, 1.20);
  const palletCapReliefMult = clamp(Number(portfolioMeta?.palletCapReliefMult ?? 1.0), 0.85, 1.25);
  const effCarbon = clamp(Number(carbonPriceEur ?? 85), 0, 400);
  const effLead = clamp(Number(leadTimeDays ?? 34), 20, 80);
  const effAirPct = clamp(Number(airChasePct ?? 6), 0, 40);
  const effShift = clamp(Number(hubShiftPct ?? 0), -30, 40);
  const effPull = clamp(Number(pullForwardPct ?? 0), 0, 30);
  const effAirScale = clamp(Number(airEmissionScale ?? 1.0), 0.5, 1.5);
  const effOceanScale = clamp(Number(oceanEmissionScale ?? 1.0), 0.5, 1.5);
  const effInstantAir = Math.max(0, Math.round(Number(instantAirUnits) || 0));
  const effMinOceanPct = clamp(Number(minOceanOrderPct ?? shock?.minOceanOrderPct ?? 0) || 0, 0, 150);
  const effOceanDistDelta = clamp(Number(oceanDistanceDelta ?? shock?.oceanDistanceDelta ?? 0) || 0, 0, 20_000);
  const sciArgs = {
    backlogUnits: Math.max(0, Number(backlogUnits) || 0),
    policyMaturity: policyMaturity || 'default',
    monthIdx: clamp(Math.trunc(Number(monthIdx) || 0), 0, 11),
    horizonRmseUnits: Math.max(0, Number(horizonRmseUnits) || 0),
    domainId: isFashion ? 'fashion_house' : 'consumer_goods',
    proactiveOffloadPct: effOffload,
    minOceanOrderPct: effMinOceanPct,
    oceanDistanceDelta: effOceanDistDelta,
    nonMoverUnits: Math.max(0, Number(nonMoverUnits) || 0),
    tailCutPct: clamp(Number(portfolioMeta?.tailCutPct || 0), 0, 35),
  };

  const baseFlow = buildCoreFlow({
    demand, onHand, airChasePct: effAirPct, hubShiftPct: effShift, pullForwardPct: effPull,
    factoryCapMult, hubCapMult, factoryCapReliefMult, palletCapReliefMult,
    nearshoreShare: 0.08, extraAirUnits: 0, overtimeFlex: false, overflow3pl: false, rationShare: 0,
    instantAirUnits: effInstantAir, ...sciArgs,
  });
  const baseCo2 = calcCo2Tonnes(baseFlow.oceanUnits, baseFlow.airUnits, baseFlow.nearshoreUnits, effLead, effAirScale, effInstantAir, effOceanDistDelta, sciArgs.domainId, effOceanScale, safAirUnitsLeft);
  const pbArgs = {
    demand, onHand, airChasePct: effAirPct, hubShiftPct: effShift, pullForwardPct: effPull,
    factoryCapMult, hubCapMult, factoryCapReliefMult, palletCapReliefMult,
    leadTimeDays: effLead, carbonPriceEur: effCarbon, airEmissionScale: effAirScale, oceanEmissionScale: effOceanScale, safAirUnitsLeft, instantAirUnits: effInstantAir,
    ...sciArgs,
  };
  const pushbackOptions = skipPushbackOptions ? [] : buildPushbackOptions(baseFlow, pbArgs, baseCo2);

  const pushbackReasons = [];
  if (baseFlow.northHubUtilPct >= 100) pushbackReasons.push(`${autoHubName} at ${baseFlow.northHubUtilPct.toFixed(0)}% (+${fmtInt(Math.max(0, baseFlow.northLoad - baseFlow.northCap))} overflow units).`);
  else if (baseFlow.northHubUtilPct >= 90) pushbackReasons.push(`${autoHubName} running tight at ${baseFlow.northHubUtilPct.toFixed(0)}% pallet capacity.`);
  if (baseFlow.centralHubUtilPct >= 100) pushbackReasons.push(`${manualHubName} at ${baseFlow.centralHubUtilPct.toFixed(0)}% capacity.`);
  if (baseFlow.factoryUtilPct >= 105) pushbackReasons.push(`Asia Tier-1 Mill at ${baseFlow.factoryUtilPct.toFixed(0)}% (${fmtInt(baseFlow.overtimeUnits)} overtime units).`);
  else if (baseFlow.factoryUtilPct >= 94) pushbackReasons.push(`Asia Tier-1 Mill nearing regular shift cap (${baseFlow.factoryUtilPct.toFixed(0)}%).`);
  if (baseFlow.moqSurplusUnits > 0) pushbackReasons.push(`Supplier ${Math.round(effMinOceanPct)}% MOQ floor locks +${fmtInt(baseFlow.moqSurplusUnits)} surplus ocean units.`);
  if (effLead >= 48 || effOceanDistDelta >= 4_000) {
    pushbackReasons.push(effOceanDistDelta > 0
      ? `Ocean transit extended to ${Math.round(effLead)}d (+${fmtInt(effOceanDistDelta)} km detour).`
      : `Ocean transit extended to ${Math.round(effLead)}d (congestion/detour bottleneck).`);
  }
  if (shock && (factoryCapMult < 0.98 || hubCapMult < 0.98)) pushbackReasons.push(`${shock.title || 'Active shock'} tightens effective capacity.`);

  const sel = !opsResponseId
    ? null
    : (pushbackOptions.length
      ? pushbackOptions.find((o) => o.id === opsResponseId)
      : buildPushbackOptions(baseFlow, pbArgs, baseCo2, opsResponseId)[0]) || null;
  const selRation = sel ? (sel.effects.rationShare || 0) : 0;
  const effFlow = sel
    ? buildCoreFlow({
      demand, onHand, airChasePct: effAirPct,
      hubShiftPct: effShift + (sel.effects.hubShiftDelta || 0), pullForwardPct: effPull + (sel.effects.pullForwardDelta || 0),
      factoryCapMult, hubCapMult, factoryCapReliefMult, palletCapReliefMult,
      nearshoreShare: 0.08 + (sel.effects.nearshoreDelta || 0),
      extraAirUnits: sel.effects.airUnitsDelta || 0, overtimeFlex: Boolean(sel.effects.overtimeFlex),
      overflow3pl: Boolean(sel.effects.overflow3pl), rationShare: selRation,
      equalizeHubs: Boolean(sel.effects.equalizeHubs), instantAirUnits: effInstantAir, ...sciArgs,
      baseConstrainedCap: selRation > 0 ? baseFlow.constrainedSupplyUnits : null,
    })
    : baseFlow;

  const statuses = nodeStatuses(effFlow, effAirPct, effLead);
  const channels = channelFills(effFlow);
  const effAirScaleUsed = effectiveAirScaleForUnits(effFlow.totalAirUnits, effAirScale, safAirUnitsLeft);
  const graph = skipGraph ? null : buildGraph(effFlow, {
    statuses, channels, leadTimeDays: effLead, hasShock: Boolean(shock),
    airEmissionScale: effAirScaleUsed, autoHubName, manualHubName, logProf: getDomainLogisticsProfile(sciArgs.domainId),
  });
  const hubs = skipGraph ? [] : [
    { id: hubsCfg[0].id, name: autoHubName, capUnits: effFlow.northCap, loadUnits: effFlow.northLoad, utilPct: effFlow.northHubUtilPct },
    { id: hubsCfg[1].id, name: manualHubName, capUnits: effFlow.centralCap, loadUnits: effFlow.centralLoad, utilPct: effFlow.centralHubUtilPct },
  ];
  const severities = [...Object.values(statuses), ...channels.map(c => c.st)];
  const bottleneckCount = severities.filter(s => s === 'red').length;
  const tightCount = severities.filter(s => s === 'amber').length;
  const pushbackSeverity = bottleneckCount > 0 || baseFlow.peakHubUtilPct >= 100 || baseFlow.factoryUtilPct >= 105 ? 'red'
    : tightCount > 0 || baseFlow.peakHubUtilPct >= 90 || baseFlow.factoryUtilPct >= 94 || pushbackReasons.length > 0 ? 'amber' : 'none';

  const co2Tonnes = calcCo2Tonnes(effFlow.oceanUnits, effFlow.airUnits, effFlow.nearshoreUnits, effLead, effAirScale, effInstantAir, effOceanDistDelta, sciArgs.domainId, effOceanScale, safAirUnitsLeft);
  const co2PerUnitKg = round((co2Tonnes * 1000) / Math.max(1, effFlow.oceanUnits + effFlow.totalAirUnits + effFlow.nearshoreUnits), 2);

  const frozen = Math.max(0, Number(frozenCommitmentUnits) || 0);
  const scheduleChurnUnits = frozen > 0 ? Math.round(Math.abs(effFlow.rawOrder - frozen)) : 0;
  const scheduleChurnEur = Math.round(scheduleChurnUnits * CHURN_FEE_EUR);
  const vc = useVintageChurn
    ? computeLateChurn({
      consensusUnits: vintageConsensusUnits ?? demand, prevLag1Total, prevLag2Total,
      consensusByFamily: vintageConsensusByFamily ?? consensusByFamily, prevLag1ByFamily, prevLag2ByFamily, domainId: sciArgs.domainId,
    })
    : null;
  const frozenChurnUnits = vc ? vc.totalChurnUnits : scheduleChurnUnits;
  const frozenChurnTaxEur = vc ? vc.lateChurnTaxEur : scheduleChurnEur;

  return {
    graph, hubs, bottleneckCount, tightCount,
    factoryUtilPct: effFlow.factoryUtilPct, factoryEffUtilPct: effFlow.factoryEffUtilPct,
    northHubUtilPct: effFlow.northHubUtilPct, centralHubUtilPct: effFlow.centralHubUtilPct,
    peakHubUtilPct: effFlow.peakHubUtilPct, basePeakHubUtilPct: baseFlow.peakHubUtilPct,
    mitigatedPeakHubUtilPct: effFlow.peakHubUtilPct, rawPeakHubUtilPct: baseFlow.peakHubUtilPct,
    overtimeUnits: effFlow.overtimeUnits, overflowUnits: effFlow.overflowUnits,
    absorbed3plUnits: effFlow.absorbed3plUnits, oceanUnits: effFlow.oceanUnits,
    minOceanOrderPct: effFlow.minOceanOrderPct, moqFloorUnits: effFlow.moqFloorUnits, moqSurplusUnits: effFlow.moqSurplusUnits,
    oceanDistanceDelta: effFlow.oceanDistanceDelta, oceanDistanceKm: effFlow.oceanDistanceKm,
    airUnits: effFlow.airUnits, instantAirUnits: effInstantAir,
    totalAirUnits: effFlow.totalAirUnits, nearshoreUnits: effFlow.nearshoreUnits,
    airEmissionScale: effAirScaleUsed, oceanEmissionScale: effOceanScale,
    rationShare: effFlow.rationShare, pullForwardHoldCostEur: effFlow.pullForwardHoldCostEur,
    plannedOrderUnits: effFlow.rawOrder, rawOrder: effFlow.rawOrder,
    demand: effFlow.demand, effectiveDemand: effFlow.effectiveDemand,
    factoryLoad: effFlow.factoryLoad, regCap: effFlow.regCap, otCap: effFlow.otCap,
    effFactoryCap: effFlow.effFactoryCap, factoryCapShortfall: effFlow.factoryCapShortfall,
    northCap: effFlow.northCap, centralCap: effFlow.centralCap,
    northLoad: effFlow.northLoad, centralLoad: effFlow.centralLoad,
    overtimeFlex: effFlow.overtimeFlex, overflow3pl: effFlow.overflow3pl,
    appliedFactoryCapReliefMult: factoryCapReliefMult, appliedPalletCapReliefMult: palletCapReliefMult,
    frozenChurnUnits, frozenChurnTaxEur, lateChurnTaxEur: frozenChurnTaxEur,
    scheduleChurnUnits, scheduleChurnEur,
    opsResponseCostEur: sel ? sel.effects.directCostEur : 0,
    selectedOpsResponseId: sel ? sel.id : null,
    selectedOpsTrustDelta: sel ? sel.trustDelta : 0,
    selectedOpsEffects: sel ? { ...sel.effects, effectiveHubShiftPct: effFlow.effectiveHubShiftPct, effectivePullForwardPct: effFlow.effectivePullForwardPct } : null,
    hasPushback: pushbackSeverity !== 'none', pushbackSeverity, pushbackReasons, pushbackOptions,
    constrainedSupplyUnits: effFlow.constrainedSupplyUnits, co2Tonnes, co2PerUnitKg,
    pipelineHint: Array.isArray(pipeline) ? Math.round(pipeline.reduce((a, b) => a + (Number(b) || 0), 0)) : 0,
  };
}
