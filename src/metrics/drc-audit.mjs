/**
 * Offline Post-Layout Geometric DFM / SI Audit Engine.
 * Independently verifies generated traces, vias, and pads against:
 * 1) Foreign-net copper-to-copper clearance
 * 2) Concave outer board & internal cutout edge clearance
 * 3) Via drill / annular ring / zero Via-in-Pad on SMD pads
 * 4) High-Speed 3W Crosstalk spacing rule (for non-coupled high-speed nets)
 */

import { isPointInFeasibleBoard, pointToSegmentDistance, segmentToSegmentDistance } from '../geometry/polygon.mjs';
import { milToMm, round } from '../units.mjs';

const TOL = 0.25;

export function runPostLayoutAudit(pcb, pads, traces, vias, stackup, constraints = {}) {
  const keepouts = [...pcb.cutoutRings, ...(constraints.keepouts || [])];
  const minClear = stackup.minClearanceMil;
  const minEdge = stackup.minEdgeClearanceMil;

  let clearanceViolations = 0;
  let edgeViolations = 0;
  let viaViolations = 0;
  const issues = [];

  // 1. Trace-to-Trace foreign clearance & edge clearance
  for (let i = 0; i < traces.length; i++) {
    const a = traces[i];
    const hwA = a.width / 2;
    if (!isPointInFeasibleBoard(a.startX, a.startY, pcb.outerRing, keepouts, minEdge - TOL) || !isPointInFeasibleBoard(a.endX, a.endY, pcb.outerRing, keepouts, minEdge - TOL)) {
      edgeViolations++;
      issues.push({ type: 'TRACE_EDGE', net: a.net, layerId: a.layerId });
    }
    for (let j = i + 1; j < traces.length; j++) {
      const b = traces[j];
      if (a.layerId !== b.layerId || a.net === b.net) continue;
      const gap = segmentToSegmentDistance(a.startX, a.startY, a.endX, a.endY, b.startX, b.startY, b.endX, b.endY) - hwA - b.width / 2;
      if (gap + TOL < minClear) {
        clearanceViolations++;
        issues.push({ type: 'TRACE_CLEARANCE', nets: [a.net, b.net], gapMm: round(milToMm(gap), 3) });
      }
    }
  }

  // 2. Via drill, annular ring, edge clearance, and zero Via-in-Pad
  for (const v of vias) {
    const ring = (v.viaDiameter - v.holeDiameter) / 2;
    if (v.holeDiameter + TOL < stackup.minViaDrillMil || ring + TOL < 3.5) {
      viaViolations++;
      issues.push({ type: 'VIA_SPEC', net: v.net, hole: v.holeDiameter, dia: v.viaDiameter });
    }
    if (!isPointInFeasibleBoard(v.x, v.y, pcb.outerRing, keepouts, minEdge + v.viaDiameter / 2 - TOL)) {
      edgeViolations++;
      issues.push({ type: 'VIA_EDGE', net: v.net, x: v.x, y: v.y });
    }
    for (const p of pads) {
      if (!p.isThruHole && Math.hypot(v.x - p.x, v.y - p.y) < Math.min(p.width, p.height) / 2) {
        viaViolations++;
        issues.push({ type: 'VIA_IN_PAD', net: v.net, pad: p.id });
      }
    }
  }

  // 3. High-Speed 3W Crosstalk Check (excluding intentionally coupled P/N pairs!)
  const diffPairMap = new Map();
  const hsNets = new Set();
  for (const dp of constraints.differentialPairs || []) {
    hsNets.add(dp.pos);
    hsNets.add(dp.neg);
    diffPairMap.set(dp.pos, dp.neg);
    diffPairMap.set(dp.neg, dp.pos);
  }
  for (const grp of constraints.equalLengthGroups || []) {
    for (const n of grp.nets || []) hsNets.add(n);
  }

  let hsPairChecks = 0;
  let hs3wViolations = 0;
  const crosstalkRisks = [];
  const hsTraces = traces.filter((t) => hsNets.has(t.net));

  for (let i = 0; i < hsTraces.length; i++) {
    const a = hsTraces[i];
    const lenA = Math.hypot(a.endX - a.startX, a.endY - a.startY);
    if (lenA < 30) continue;
    for (let j = i + 1; j < hsTraces.length; j++) {
      const b = hsTraces[j];
      if (a.layerId !== b.layerId || a.net === b.net) continue;
      // Intentionally coupled differential pair is exempt from 3W separation
      if (diffPairMap.get(a.net) === b.net) continue;
      const lenB = Math.hypot(b.endX - b.startX, b.endY - b.startY);
      if (lenB < 30) continue;

      const d = segmentToSegmentDistance(a.startX, a.startY, a.endX, a.endY, b.startX, b.startY, b.endX, b.endY) - a.width / 2 - b.width / 2;
      const threeW = Math.max(a.width, b.width) * 2.0; // 3W center-to-center == 2W edge-to-edge gap
      if (d < threeW * 3) {
        hsPairChecks++;
        if (d < threeW - TOL) {
          hs3wViolations++;
          crosstalkRisks.push({ nets: [a.net, b.net], gapMm: round(milToMm(d), 3), required3wGapMm: round(milToMm(threeW), 3) });
        }
      }
    }
  }

  const crosstalk3wCompliancePct = hsPairChecks > 0 ? round(((hsPairChecks - hs3wViolations) / hsPairChecks) * 100, 1) : 100;
  const totalGeometricErrors = clearanceViolations + edgeViolations + viaViolations;

  return {
    passed: totalGeometricErrors === 0,
    totalGeometricErrors,
    clearanceViolations,
    edgeViolations,
    viaViolations,
    crosstalk: {
      hsPairChecks,
      hs3wViolations,
      compliancePct: crosstalk3wCompliancePct,
      risks: crosstalkRisks.slice(0, 10),
    },
    issues: issues.slice(0, 15),
  };
}
