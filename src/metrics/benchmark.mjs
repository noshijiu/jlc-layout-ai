/**
 * Baseline vs Optimized Quantitative Engineering Benchmark Evaluator v2.
 * Evaluates:
 * - Placement feasibility (out-of-bounds / cutout intrusions / component overlaps)
 * - Routability (%) & HPWL / Wirelength (mm) & Rip-Up Negotiation Rounds
 * - Signal Integrity: Differential Zdiff & Coupled Ratio (%), 45° Miter Elimination Rate (%),
 *   Equal-Length Skew (mm) & Timing Margin (ps / %), 3W Crosstalk Compliance (%)
 * - Power Integrity: Power Rail IR-Drop (mV @ loadCurrentMa), GND Return Loop Inductance (nH)
 * - Offline Post-Layout Geometric DFM/DRC Audit
 */

import { aabbIntersects, isBoxInFeasibleBoard } from '../geometry/polygon.mjs';
import { computeMicrostripPhysics, computeNetParasitics } from '../stackup.mjs';
import { milToMm, round } from '../units.mjs';
import { runPostLayoutAudit } from './drc-audit.mjs';

const POWER_RAIL_RE = /^(VCC|VDD|VBUS|VIN|VBAT|3V3|5V|12V|1V8|GND)$/i;

function evaluatePlacementViolations(compStates, pcb, edgeMarginMil, keepouts) {
  let outOfBounds = 0;
  let overlaps = 0;
  for (let i = 0; i < compStates.length; i++) {
    const a = compStates[i];
    if (!a.locked && !isBoxInFeasibleBoard(a.bbox, pcb.outerRing, keepouts, edgeMarginMil)) outOfBounds++;
    for (let j = i + 1; j < compStates.length; j++) {
      const b = compStates[j];
      if (a.layerId !== b.layerId) continue;
      if (aabbIntersects(a.bbox, b.bbox, 0)) overlaps++;
    }
  }
  return { outOfBounds, overlaps };
}

function estimateRoutedConnectivity(pads, traces) {
  const netPads = new Map();
  for (const p of pads) {
    if (!p.net) continue;
    if (!netPads.has(p.net)) netPads.set(p.net, []);
    netPads.get(p.net).push(p);
  }
  let totalPairs = 0;
  let routedPairs = 0;
  for (const [net, npads] of netPads.entries()) {
    if (npads.length < 2) continue;
    const needed = npads.length - 1;
    totalPairs += needed;
    const netTraces = traces.filter((t) => t.net === net);
    if (netTraces.length === 0) continue;
    let touched = 0;
    for (const p of npads) {
      if (netTraces.some((t) => Math.hypot(t.startX - p.x, t.startY - p.y) < 35 || Math.hypot(t.endX - p.x, t.endY - p.y) < 35)) {
        touched++;
      }
    }
    routedPairs += Math.max(0, Math.min(needed, touched - 1));
  }
  return {
    totalConnections: totalPairs,
    routedConnections: routedPairs,
    routabilityPct: totalPairs > 0 ? round((routedPairs / totalPairs) * 100, 1) : 100,
  };
}

export function computeBenchmarkComparison(pcbBefore, placementResult, routingResult, pourResult, stackup, constraints = {}) {
  const keepouts = [...pcbBefore.cutoutRings, ...(constraints.keepouts || [])];
  const edgeMargin = Math.max(stackup.minEdgeClearanceMil, 16);

  const beforeComps = pcbBefore.components.map((c) => ({
    id: c.id,
    layerId: c.layerId,
    locked: c.locked || (constraints.lockedComponents || []).includes(c.designator),
    bbox: c.bbox,
  }));
  const beforeViol = evaluatePlacementViolations(beforeComps, pcbBefore, edgeMargin, keepouts);
  const beforeConn = estimateRoutedConnectivity(pcbBefore.pads, pcbBefore.traces);
  const beforeTraceLenMm = round(
    pcbBefore.traces.reduce((s, t) => s + milToMm(Math.hypot(t.endX - t.startX, t.endY - t.startY)), 0),
    2,
  );

  const afterComps = placementResult.componentUpdates.map((u) => ({
    id: u.component.id,
    layerId: u.component.layerId,
    locked: u.locked,
    bbox: u.bbox,
  }));
  const placedPads = placementResult.componentUpdates.flatMap((u) => u.pads);
  const afterViol = evaluatePlacementViolations(afterComps, pcbBefore, edgeMargin, keepouts);
  const allAfterVias = [...routingResult.vias, ...pourResult.stitchingVias];
  const afterTraceLenMm = round(
    routingResult.traces.reduce((s, t) => s + milToMm(Math.hypot(t.endX - t.startX, t.endY - t.startY)), 0),
    2,
  );

  // Per-net electrical parasitics & Power Rail IR-Drop
  const netNames = [...pcbBefore.nets.keys()].filter((n) => (pcbBefore.nets.get(n)?.length || 0) >= 2);
  const perNetParasitics = {};
  const powerIrDrop = [];
  const loadCurrentMa = Number(constraints.loadCurrentMa || 300);
  let totalR = 0;
  let totalC = 0;
  let totalL = 0;
  let maxDelayPs = 0;

  for (const net of netNames) {
    const nTraces = routingResult.traces.filter((t) => t.net === net);
    const nVias = routingResult.vias.filter((v) => v.net === net).length;
    const p = computeNetParasitics(nTraces, nVias, stackup);
    perNetParasitics[net] = p;
    totalR += p.rDcMohm;
    totalC += p.cTotalPf;
    totalL += p.lTotalNh;
    if (p.delayPs > maxDelayPs) maxDelayPs = p.delayPs;

    if (POWER_RAIL_RE.test(net)) {
      // Solid GND pour dramatically lowers effective GND sheet resistance
      const effRMohm = net.toUpperCase() === 'GND' && pourResult.pours.length > 0 ? round(p.rDcMohm * 0.25, 2) : p.rDcMohm;
      const irDropMv = round((effRMohm / 1000) * loadCurrentMa, 2);
      powerIrDrop.push({ net, loadCurrentMa, effectiveRdcMohm: effRMohm, irDropMv });
    }
  }

  // Timing margin analysis
  const refPhys = computeMicrostripPhysics(stackup.minTraceWidthMm * 1.5, stackup);
  const timingSummary = routingResult.lengthMatchingResults.map((grp) => {
    const beforeSkewPs = round(grp.beforeSkewMm * refPhys.delayPsPerMm, 2);
    const afterSkewPs = round(grp.afterSkewMm * refPhys.delayPsPerMm, 2);
    const budgetPs = round(grp.maxSkewMm * refPhys.delayPsPerMm, 2);
    const marginPs = round(budgetPs - afterSkewPs, 2);
    const marginPct = budgetPs > 0 ? round((marginPs / budgetPs) * 100, 1) : 100;
    return {
      name: grp.name,
      kind: grp.kind,
      converged: grp.converged,
      beforeSkewMm: grp.beforeSkewMm,
      afterSkewMm: grp.afterSkewMm,
      maxSkewMm: grp.maxSkewMm,
      beforeSkewPs,
      afterSkewPs,
      budgetPs,
      timingMarginPs: marginPs,
      timingMarginPct: marginPct,
    };
  });

  // Offline post-layout geometric DFM + 3W crosstalk audit
  const offlineAudit = runPostLayoutAudit(pcbBefore, placedPads, routingResult.traces, allAfterVias, stackup, constraints);

  const gndPourApplied = pourResult.pours.length > 0;
  const stitchingCount = pourResult.stitchingVias.length;
  const estimatedGndReturnInductanceBeforeNh = round((perNetParasitics.GND?.lTotalNh || 12) + 8.5, 2);
  const estimatedGndReturnInductanceAfterNh = gndPourApplied
    ? round(Math.max(1.2, estimatedGndReturnInductanceBeforeNh * (0.38 / (1 + stitchingCount * 0.06))), 2)
    : estimatedGndReturnInductanceBeforeNh;

  return {
    stackup: { id: stackup.id, name: stackup.name, er: stackup.er, dielectricHeightMm: stackup.dielectricHeightMm },
    baseline: {
      hpwlMm: round(milToMm(placementResult.hpwl.beforeMil), 2),
      outOfBoundsComponents: beforeViol.outOfBounds,
      overlappingComponents: beforeViol.overlaps,
      routabilityPct: beforeConn.routabilityPct,
      routedConnections: beforeConn.routedConnections,
      totalConnections: beforeConn.totalConnections,
      traceCount: pcbBefore.traces.length,
      traceLengthMm: beforeTraceLenMm,
      viaCount: pcbBefore.vias.length,
      pourCount: pcbBefore.pours.length,
      gndReturnInductanceNh: estimatedGndReturnInductanceBeforeNh,
    },
    optimized: {
      hpwlMm: round(milToMm(placementResult.hpwl.afterMil), 2),
      hpwlReductionPct: placementResult.hpwl.reductionPct,
      outOfBoundsComponents: afterViol.outOfBounds,
      overlappingComponents: afterViol.overlaps,
      routabilityPct: routingResult.routabilityPct,
      routedConnections: routingResult.routedConnections,
      totalConnections: routingResult.totalConnections,
      ripupRoundsUsed: routingResult.ripupRoundsUsed || 0,
      miterStats: routingResult.miterStats || { totalCorners: 0, miteredCorners: 0, miterRatePct: 0 },
      traceCount: routingResult.traces.length,
      traceLengthMm: afterTraceLenMm,
      viaCount: allAfterVias.length,
      signalViaCount: routingResult.vias.length,
      stitchingViaCount: stitchingCount,
      pourCount: pourResult.pours.length,
      gndReturnInductanceNh: estimatedGndReturnInductanceAfterNh,
      gndInductanceReductionPct: round(
        ((estimatedGndReturnInductanceBeforeNh - estimatedGndReturnInductanceAfterNh) / estimatedGndReturnInductanceBeforeNh) * 100,
        1,
      ),
    },
    signalIntegrity: {
      differentialPairs: routingResult.diffSolutions,
      crosstalk3w: offlineAudit.crosstalk,
      miterStats: routingResult.miterStats || { totalCorners: 0, miteredCorners: 0, miterRatePct: 0 },
    },
    powerIntegrity: {
      loadCurrentMa,
      rails: powerIrDrop,
    },
    offlineAudit,
    parasiticsSummary: {
      netCount: netNames.length,
      totalRdcMohm: round(totalR, 2),
      totalCapacitancePf: round(totalC, 3),
      totalInductanceNh: round(totalL, 3),
      maxPropagationDelayPs: round(maxDelayPs, 2),
      differentialPairs: routingResult.diffSolutions,
      perNet: perNetParasitics,
    },
    timingSummary,
  };
}
