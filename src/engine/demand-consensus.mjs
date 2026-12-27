/**
 * Demand Consensus & Commercial Trust physics (zero dependencies).
 * Models stakeholder inputs with hidden evidence quality, chronic bias,
 * auto-debiasing governance, and Commercial Trust dynamics.
 */
import { FAMILY_IDS } from './catalog.mjs';
import { getDomainFamMap, getDomainPack, resolveDomainId } from './domain-packs.mjs';
import { resolvePackLabel } from './label-pack.mjs';
import { clamp, createRng, round } from './rng.mjs';

const fmtInt = (val) => {
  const n = Math.round(Number(val) || 0);
  return `${n < 0 ? '-' : ''}${String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
};

const RATIONALES = Object.freeze({
  sales_vp: Object.freeze({
    strong: 'Confirmed flagship end-cap placements signed with two tier-1 retail chains.',
    mixed: 'Early sell-in interest on Hero Launches; pending confirmed reorder velocity.',
    weak: 'Field optimism ahead of seasonal trade show; limited sell-through backing.',
  }),
  ecom_lead: Object.freeze({
    strong: 'Paid social & search ROAS tracking +32% above plan with locked ad budget.',
    mixed: 'Organic conversion up modestly; email cadence still ramping for peak.',
    weak: 'Projected promo virality without historical cohort benchmark.',
  }),
  ka_dir: Object.freeze({
    strong: 'Major account confirmed temporary DC destocking for the next four weeks.',
    mixed: 'Buyer flagged cautious open-to-buy envelopes; baseline may soften slightly.',
    weak: 'Conservative buffer against quarterly bonus target miss; no PO cancellations.',
  }),
});

const FASHION_RATIONALES = Object.freeze({
  sales_vp: Object.freeze({
    strong: 'Tier-1 doors locked committed pre-orders on fast-trend hero capsules.',
    mixed: 'Showroom buzz on AW/SS trend drops; pending confirmed reorder velocity.',
    weak: 'Brand optimism ahead of seasonal launch window; thin sell-through proof.',
  }),
  ecom_lead: Object.freeze({
    strong: 'Wholesale pre-order book and digital sell-through tracking firmly ahead of plan.',
    mixed: 'Main-collection reorders trending up modestly; weather timing still uncertain.',
    weak: 'Assumed reorder surge without comparable prior-season cohort data.',
  }),
  ka_dir: Object.freeze({
    strong: 'Key accounts confirmed temporary NOOS replenishment pause for four weeks.',
    mixed: 'Buyers holding cautious open-to-buy budgets on core denim replenishment.',
    weak: 'Conservative cushion against brand sell-through targets; no order cuts.',
  }),
});

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function getShockBias(shock) {
  if (!shock) return { demandLift: 0, kind: 'none' };
  const id = String(shock.id || '');
  if (id.includes('viral') || id.includes('spike') || id.includes('wholesale_wave')) return { demandLift: 0.14, kind: 'spike' };
  if (id.includes('miss') || id.includes('q4') || id.includes('weather_delay') || id.includes('cold_spring')) return { demandLift: -0.10, kind: 'miss' };
  return { demandLift: 0, kind: 'other' };
}

// The market and sales team observe related signals. Neither depends on
// the forecast method the planner chooses later in the meeting.
export function generateMarketSignals({
  monthIdx = 0,
  scenarioId = 'balanced_year',
  shock = null,
  seed = 2026,
  domainId = null,
} = {}) {
  const effectiveDomainId = resolveDomainId({ domainId, scenarioId });
  const isFashion = effectiveDomainId === 'fashion_house';
  const { stakeholders } = getDomainPack(effectiveDomainId);
  const m = ((Math.trunc(monthIdx) % 12) + 12) % 12;
  const comboSeed = (Math.trunc(seed) ^ Math.imul(m + 1, 2654435761) ^ hashString(`${scenarioId}:${shock?.id || ''}`)) >>> 0;
  const rng = createRng(comboSeed);
  const shockInfo = getShockBias(shock);

  return stakeholders.map((person) => {
    const roll = rng();

    let evidenceQuality;
    let deltaPct;
    let trueSignalPct;

    if (person.id === 'sales_vp') {
      // Chronically optimistic (CG +12.5% / Fashion +14.0% historical bias), occasionally strong evidence on spikes.
      evidenceQuality = (shockInfo.kind === 'spike' && roll > 0.72) ? 'strong' : (shockInfo.kind === 'spike' && roll > 0.40) || roll > 0.76 ? 'mixed' : 'weak';
      const baseOpt = (isFashion ? 16.5 : 15) + rng() * 9 + shockInfo.demandLift * 45;
      deltaPct = round(clamp(baseOpt, 4, 34), 1);
      trueSignalPct = evidenceQuality === 'strong'
        ? round(clamp(deltaPct * (0.78 + rng() * 0.14), 2, 26), 1)
        : evidenceQuality === 'mixed'
          ? round(clamp(deltaPct * 0.45 + shockInfo.demandLift * 25, -8, 18), 1)
          : round(clamp(1.5 + rng() * 3.5 + shockInfo.demandLift * 35, -10, 14), 1);
    } else if (person.id === 'ecom_lead') {
      // High-FVA operator (CG +2.8% / Fashion +3.0%): predominantly strong, occasionally weak.
      evidenceQuality = roll < 0.14 ? 'weak' : roll > 0.30 ? 'strong' : 'mixed';
      const lift = (isFashion ? 6.2 : 6) + rng() * 9 + shockInfo.demandLift * 55;
      deltaPct = round(clamp(lift, -6, 28), 1);
      trueSignalPct = evidenceQuality === 'strong'
        ? round(clamp(deltaPct * (0.86 + rng() * 0.14), -8, 26), 1)
        : evidenceQuality === 'weak'
          ? round(clamp(1.0 + (rng() - 0.5) * 4 + shockInfo.demandLift * 25, -8, 14), 1)
          : round(clamp(deltaPct * 0.55 + (rng() - 0.5) * 3, -8, 20), 1);
    } else {
      // Cautious sandbagger (CG -6.5% / Fashion -5.0% bias).
      evidenceQuality = shockInfo.kind === 'miss' && roll > 0.35 ? 'strong' : roll > 0.72 ? 'mixed' : 'weak';
      const cut = (isFashion ? -4.0 : -5.5) - rng() * 4.5 + shockInfo.demandLift * 22;
      deltaPct = round(clamp(cut, -16, 6), 1);
      trueSignalPct = evidenceQuality === 'strong'
        ? round(clamp(deltaPct * 0.85, -15, 6), 1)
        : evidenceQuality === 'mixed'
          ? round(clamp(deltaPct * 0.45, -12, 4), 1)
          : round(clamp(-0.5 + (rng() - 0.5) * 2.5 + shockInfo.demandLift * 20, -10, 6), 1);
    }

    return { person, evidenceQuality, deltaPct, trueSignalPct };
  });
}

/** @param {Parameters<typeof generateMarketSignals>[0] & {statByFamily?: object, salesBaseByFamily?: object, labelPack?: object}} options */
export function generateSalesInputs(options = {}) {
  const { statByFamily = {}, salesBaseByFamily = statByFamily, labelPack = null, ...market } = options;
  const domainId = resolveDomainId(market);
  const famMap = getDomainFamMap(domainId);
  const rationales = domainId === 'fashion_house' ? FASHION_RATIONALES : RATIONALES;
  const proposals = generateMarketSignals(market).map(({ person, evidenceQuality, deltaPct, trueSignalPct }) => {
    const family = famMap[person.familyId];
    const statUnits = Math.max(0, Math.round(Number(statByFamily[person.familyId] ?? 0)));
    const salesBaseUnits = Math.max(0, Math.round(Number(salesBaseByFamily[person.familyId] ?? 0)));
    const salesUnits = Math.max(0, Math.round(salesBaseUnits * (1 + deltaPct / 100)));
    return {
      stakeholderId: person.id,
      stakeholderName: person.name,
      familyId: person.familyId,
      familyName: domainId === 'fashion_house' ? resolvePackLabel(labelPack, `brands.${person.familyId}`, family.name) : family.name,
      statUnits, salesBaseUnits,
      salesUnits,
      deltaPct,
      rationale: rationales[person.id][evidenceQuality],
      evidenceQuality,
      trueSignalPct,
      historicalBiasPct: person.historicalBiasPct,
      historicalFvaPp: person.historicalFvaPp,
    };
  });

  const totalStatUnits = FAMILY_IDS.reduce((s, fid) => s + Math.max(0, Math.round(Number(statByFamily[fid] ?? 0))), 0);
  const totalSalesUnits = proposals.reduce((s, p) => s + p.salesUnits, 0);
  const aggregateDeltaPct = totalStatUnits > 0
    ? round(((totalSalesUnits - totalStatUnits) / totalStatUnits) * 100, 1)
    : 0;

  return { proposals, totalSalesUnits, totalStatUnits, aggregateDeltaPct };
}

function normalizeAuditedSet(auditedIds) {
  if (!auditedIds) return new Set();
  if (auditedIds instanceof Set) return auditedIds;
  if (Array.isArray(auditedIds)) return new Set(auditedIds);
  return new Set();
}

function debiasProposalUnits(proposal, isAudited) {
  const { deltaPct, historicalBiasPct, historicalFvaPp, evidenceQuality } = proposal;
  const statUnits = proposal.salesBaseUnits ?? proposal.statUnits;
  if (statUnits <= 0) return 0;

  let adjustedDelta = deltaPct;
  if (historicalFvaPp < 0) {
    // Strip chronic historical bias from negative-FVA submitters without peeking at hidden evidence when unaudited.
    const stripFactor = isAudited
      ? evidenceQuality === 'weak' ? 1.0 : evidenceQuality === 'mixed' ? 0.85 : 0.45
      : 0.85;
    adjustedDelta = deltaPct - historicalBiasPct * stripFactor;
    if (isAudited && evidenceQuality === 'weak') {
      // Weak audited proposals are trimmed harder toward statistical baseline.
      adjustedDelta *= 0.45;
    }
  } else if (deltaPct > 0) {
    // Positive-FVA operators keep strong evidence-backed uplifts intact once audited.
    if (!isAudited) {
      adjustedDelta = deltaPct - Math.max(0, historicalBiasPct) * 0.20;
    } else if (evidenceQuality === 'strong') {
      adjustedDelta = deltaPct - Math.max(0, historicalBiasPct) * 0.10;
    } else if (evidenceQuality === 'weak') {
      adjustedDelta = deltaPct * 0.50;
    } else {
      adjustedDelta = deltaPct - Math.max(0, historicalBiasPct) * 0.25;
    }
  }

  return Math.max(0, Math.round(statUnits * (1 + adjustedDelta / 100)));
}

/**
 * Computes consensus demand, governance flags, bias exposure, and Commercial Trust delta.
 */
export function computeConsensusDemand({
  statByFamily = {},
  proposals = [],
  salesWeightPct = 50,
  familyWeights = {},
  autoDebias = false,
  auditedIds = [],
  currentTrust = 70,
  budgetUnits = null,
  blindConsensus = false,
  domainId = null,
  scenarioId = null,
  labelPack = null,
} = {}) {
  const effectiveDomainId = resolveDomainId({ domainId, scenarioId });
  const isFashion = effectiveDomainId === 'fashion_house';
  const famMap = getDomainFamMap(effectiveDomainId);
  const audited = normalizeAuditedSet(auditedIds);
  const byFamily = Object.fromEntries(proposals.map((p) => [p.familyId, p]));

  const consensusByFamily = {};
  const debiasedByFamily = {};
  const familyBiasById = {};
  const touchlessFamilies = [];
  const exceptionFamilies = [];

  let totalStatUnits = 0;
  let totalConsensusUnits = 0;
  let totalDebiasedUnits = 0;
  let totalTrueUnits = 0;
  let totalAbsBiasUnits = 0;
  let maxAbsFamilyBiasPct = 0;
  let worstBiasFamilyId = null;
  let weightedSalesShare = 0;
  let trustDelta = 0;
  let unDebiasedOptimismUnits = 0;
  let totalClippedUnits = 0;

  for (const fid of FAMILY_IDS) {
    const stat = Math.max(0, Math.round(Number(statByFamily[fid] ?? 0)));
    const p = byFamily[fid];
    const override = familyWeights && Object.prototype.hasOwnProperty.call(familyWeights, fid)
      ? familyWeights[fid]
      : undefined;
    const wRaw = clamp(Number(override ?? salesWeightPct) / 100, 0, 1);

    if (!p) {
      consensusByFamily[fid] = stat;
      debiasedByFamily[fid] = stat;
      familyBiasById[fid] = 0;
      totalStatUnits += stat;
      totalConsensusUnits += stat;
      totalDebiasedUnits += stat;
      totalTrueUnits += stat;
      touchlessFamilies.push(fid);
      continue;
    }

    const isAudited = audited.has(p.stakeholderId) || audited.has(fid);
    const rawSalesUnits = Math.max(0, Math.round(p.salesUnits));
    const debiasedUnits = debiasProposalUnits(p, isAudited);
    const effectiveSalesUnits = autoDebias ? debiasedUnits : rawSalesUnits;
    const consensusUnits = Math.max(0, Math.round(stat * (1 - wRaw) + effectiveSalesUnits * wRaw));
    const trueUnits = Math.max(0, (p.salesBaseUnits ?? stat) * (1 + (p.trueSignalPct ?? 0) / 100));

    consensusByFamily[fid] = consensusUnits;
    debiasedByFamily[fid] = debiasedUnits;
    const famBias = trueUnits > 0 ? round(((consensusUnits - trueUnits) / trueUnits) * 100, 1) : 0;
    familyBiasById[fid] = famBias;
    if (Math.abs(famBias) > maxAbsFamilyBiasPct) {
      maxAbsFamilyBiasPct = Math.abs(famBias);
      worstBiasFamilyId = fid;
    }
    totalAbsBiasUnits += Math.abs(consensusUnits - trueUnits);
    totalClippedUnits += Math.abs(rawSalesUnits - debiasedUnits) * wRaw;

    totalStatUnits += stat;
    totalConsensusUnits += consensusUnits;
    totalDebiasedUnits += debiasedUnits;
    totalTrueUnits += trueUnits;
    weightedSalesShare += stat * wRaw;

    if (!autoDebias && p.historicalBiasPct > 5 && consensusUnits > trueUnits) {
      unDebiasedOptimismUnits += consensusUnits - trueUnits;
    }

    const isTouchless = Math.abs(rawSalesUnits - stat) <= stat * 0.06 && (p.historicalFvaPp >= 0 || autoDebias);
    if (isTouchless) touchlessFamilies.push(fid);
    else exceptionFamilies.push(fid);

    // Trust physics: reward backing strong evidence & auditing weak proposals; penalize rubber-stamping bias.
    if (p.evidenceQuality === 'strong' && p.historicalFvaPp > 0) {
      if (wRaw < 0.25) trustDelta -= 3.5;
      else if (wRaw < 0.50) trustDelta -= 0.8;
      else trustDelta += 1.6;
    } else if (p.evidenceQuality === 'weak') {
      if (wRaw < 0.25) {
        trustDelta += isAudited ? 0.8 : -1.2;
      } else if (wRaw >= 0.65) {
        if (autoDebias) trustDelta += isAudited ? 0.6 : 0.1;
        else trustDelta += isAudited ? -1.0 : -2.2;
      } else {
        trustDelta += isAudited ? 0.9 : 0.0;
      }
    } else {
      // Mixed evidence rewards balanced, audited weighting.
      if (wRaw >= 0.25 && wRaw <= 0.70) trustDelta += isAudited ? 0.9 : 0.5;
      else trustDelta += isAudited ? -0.2 : -0.8;
    }
    if (autoDebias && isAudited) trustDelta += 0.4;
  }

  trustDelta = round(clamp(trustDelta, -8, 6), 1);
  const nextTrust = round(clamp(Number(currentTrust ?? 70) + trustDelta, 0, 100), 1);
  const effectiveSalesSharePct = totalStatUnits > 0
    ? round((weightedSalesShare / totalStatUnits) * 100, 1)
    : 0;
  const biasWarningPct = totalTrueUnits > 0
    ? round(((totalConsensusUnits - totalTrueUnits) / totalTrueUnits) * 100, 1)
    : 0;
  const weightedAbsBiasPct = totalTrueUnits > 0
    ? round((totalAbsBiasUnits / totalTrueUnits) * 100, 1)
    : 0;
  maxAbsFamilyBiasPct = round(maxAbsFamilyBiasPct, 1);
  const hasBiasOffsetMasking = Math.abs(biasWarningPct) < 3.5 && maxAbsFamilyBiasPct >= 8;
  const biasSeverity = maxAbsFamilyBiasPct >= 10 || weightedAbsBiasPct >= 6 || Math.abs(biasWarningPct) >= 6
    ? 'red'
    : maxAbsFamilyBiasPct >= 6 || weightedAbsBiasPct >= 3.5 || Math.abs(biasWarningPct) >= 3.5
      ? 'amber'
      : 'ok';

  const highFvaLbl = isFashion ? 'Wholesale & E-com' : 'D2C';
  let fvaRiskNote = 'Balanced consensus aligned with statistical signal and evidence quality.';
  if (effectiveSalesSharePct < 1) {
    fvaRiskNote = autoDebias
      ? 'Statistical baseline adopted (0% Sales weight — Auto-Debias inactive on zero commercial input).'
      : `Statistical baseline adopted (0% Sales weight — verify strong ${highFvaLbl} evidence isn’t ignored).`;
  } else if (unDebiasedOptimismUnits > totalStatUnits * 0.025) {
    const heroLbl = isFashion ? resolvePackLabel(labelPack, 'brands.hero', famMap.hero.name) : 'Hero';
    fvaRiskNote = `Un-debiased optimism inflates ${heroLbl}/channel plan by +${fmtInt(unDebiasedOptimismUnits)} units above market signal; markdown risk elevated.`;
  } else if (hasBiasOffsetMasking) {
    const rawWf = famMap[worstBiasFamilyId]?.name || worstBiasFamilyId;
    const wf = isFashion ? resolvePackLabel(labelPack, `brands.${worstBiasFamilyId}`, rawWf) : rawWf;
    fvaRiskNote = `Opposing family biases cancel at aggregate level (${biasWarningPct >= 0 ? '+' : ''}${biasWarningPct.toFixed(1)}% net), masking ${wf} (${familyBiasById[worstBiasFamilyId] >= 0 ? '+' : ''}${familyBiasById[worstBiasFamilyId].toFixed(1)}%).`;
  } else if (biasWarningPct < -4) {
    fvaRiskNote = `Plan sits meaningfully below market signal — verify ${highFvaLbl} uplift wasn’t zeroed out.`;
  } else if (autoDebias) {
    fvaRiskNote = totalClippedUnits >= totalStatUnits * 0.005
      ? `Auto-debiasing trimmed ${fmtInt(totalClippedUnits)} biased units while preserving evidence-backed ${highFvaLbl} momentum.`
      : 'Auto-debiasing active — minor net offset across families at current commercial weight.';
  }

  const auditFeeEur = Math.max(0, audited.size - 1) * 4_500;

  const hasBudget = budgetUnits !== null && budgetUnits !== undefined
    && Number.isFinite(Number(budgetUnits)) && Number(budgetUnits) > 0;
  const resolvedBudgetUnits = hasBudget ? Math.round(Number(budgetUnits)) : null;
  const budgetGapUnits = hasBudget ? Math.round(totalConsensusUnits - resolvedBudgetUnits) : null;
  const isBlind = Boolean(blindConsensus);
  const enforcingBiasDetected = !isBlind
    && hasBudget
    && Math.abs(totalConsensusUnits - resolvedBudgetUnits) < Math.abs(totalStatUnits - resolvedBudgetUnits) * 0.75
    && Math.abs(biasWarningPct) >= 2.5;
  const enforcingBiasNote = enforcingBiasDetected
    ? `Enforcing Bias alert: consensus (${fmtInt(totalConsensusUnits)} u) bends toward the ${fmtInt(resolvedBudgetUnits)} u budget target while diverging ${biasWarningPct >= 0 ? '+' : ''}${biasWarningPct.toFixed(1)}% from market signal. Enable Blind Consensus to separate forecast from target.`
    : '';

  return {
    consensusByFamily,
    debiasedByFamily,
    totalConsensusUnits,
    totalDebiasedUnits,
    trimmedUnits: Math.round(totalClippedUnits),
    effectiveSalesSharePct,
    trustDelta,
    nextTrust,
    touchlessFamilies,
    exceptionFamilies,
    biasWarningPct,
    weightedAbsBiasPct,
    maxAbsFamilyBiasPct,
    worstBiasFamilyId,
    familyBiasById,
    hasBiasOffsetMasking,
    biasSeverity,
    fvaRiskNote,
    auditFeeEur,
    blindConsensus: isBlind,
    budgetUnits: resolvedBudgetUnits,
    budgetGapUnits,
    enforcingBiasDetected,
    enforcingBiasNote,
  };
}
