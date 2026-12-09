/**
 * Unified High-Speed Routing Pipeline v2:
 * 1) Coupled Parallel Differential-Pair Routing (stackup-solved Zdiff width & spacing)
 * 2) Negotiated Rip-Up & Reroute (PathFinder-style priority promotion for dense boards)
 * 3) Collision-Checked Trombone Meander Length-Matching Convergence
 * 4) Collision-Safe 45-Degree High-Speed Corner Mitering
 */

import { solveDiffPairGeometry } from '../stackup.mjs';
import { round } from '../units.mjs';
import { tryRouteCoupledDiffPair } from './diff-coupled.mjs';
import { tuneEqualLengthGroups } from './diff-meander.mjs';
import { RoutingGrid } from './grid-router.mjs';
import { apply45DegreeMitering } from './miter45.mjs';

const POWER_NET_RE = /^(VCC|VDD|VBUS|VIN|VBAT|3V3|5V|12V|1V8|GND|PGND|AGND)$/i;

function buildMstEdges(pads) {
  if (pads.length < 2) return [];
  const inTree = new Set([0]);
  const edges = [];
  while (inTree.size < pads.length) {
    let bestU = -1;
    let bestV = -1;
    let bestD = Infinity;
    for (const u of inTree) {
      for (let v = 0; v < pads.length; v++) {
        if (inTree.has(v)) continue;
        const d = Math.abs(pads[u].x - pads[v].x) + Math.abs(pads[u].y - pads[v].y);
        if (d < bestD) {
          bestD = d;
          bestU = u;
          bestV = v;
        }
      }
    }
    if (bestV === -1) break;
    inTree.add(bestV);
    edges.push([pads[bestU], pads[bestV]]);
  }
  return edges;
}

function computeCoupledRatioPct(dp, traces) {
  const pairTraces = traces.filter((t) => t.net === dp.pos || t.net === dp.neg);
  const totalLen = pairTraces.reduce((s, t) => s + Math.hypot(t.endX - t.startX, t.endY - t.startY), 0);
  if (totalLen < 1) return 0;
  const coupledLen = pairTraces
    .filter((t) => t.isDiffCoupled)
    .reduce((s, t) => s + Math.hypot(t.endX - t.startX, t.endY - t.startY), 0);
  return round((coupledLen / totalLen) * 100, 1);
}

function runSingleRoutingAttempt(pcb, placedPads, netPads, diffSolutions, diffNetInfo, eqNetSet, priorityBoostMap, stackup, constraints) {
  const grid = new RoutingGrid(pcb, placedPads, stackup, constraints);
  const allTraces = [];
  const allVias = [];
  const unroutedConnections = [];
  let totalConnections = 0;
  let routedConnections = 0;

  const coupledCompletedNets = new Set();
  const coupledStatusByPair = new Map();

  // Phase 1: True Coupled Parallel Differential-Pair Routing
  for (const dp of diffSolutions) {
    const pPads = netPads.get(dp.pos) || [];
    const nPads = netPads.get(dp.neg) || [];
    if (pPads.length === 2 && nPads.length === 2) {
      const cRes = tryRouteCoupledDiffPair(dp, pPads, nPads, grid, allTraces, allVias, placedPads, pcb, stackup, constraints);
      if (cRes.ok) {
        allTraces.push(...cRes.traces);
        allVias.push(...cRes.vias);
        totalConnections += 2;
        routedConnections += 2;
        coupledCompletedNets.add(dp.pos);
        coupledCompletedNets.add(dp.neg);
        coupledStatusByPair.set(dp.name, { mode: 'COUPLED_PARALLEL', coupled: true });
      } else {
        coupledStatusByPair.set(dp.name, { mode: 'INDEPENDENT_ASTAR_FALLBACK', coupled: false, note: cRes.reason });
      }
    }
  }

  // Phase 2: Priority-ordered 2-layer A* routing with Rip-Up priority boosts
  const routableNets = [...netPads.entries()]
    .filter(([n, pads]) => pads.length >= 2 && !coupledCompletedNets.has(n))
    .sort(([nA, pA], [nB, pB]) => {
      const boostA = priorityBoostMap.get(nA) || 0;
      const boostB = priorityBoostMap.get(nB) || 0;
      if (boostA !== boostB) return boostB - boostA; // Higher rip-up boost routes first!
      const prio = (n) => (diffNetInfo.has(n) ? 0 : eqNetSet.has(n) ? 1 : POWER_NET_RE.test(n) ? 3 : 2);
      const pa = prio(nA);
      const pb = prio(nB);
      if (pa !== pb) return pa - pb;
      return pA.length - pB.length;
    });

  const sigWidthMil = Math.max(stackup.minTraceWidthMil, Number(constraints.signalWidthMil || 8));
  const pwrWidthMil = Math.max(stackup.minTraceWidthMil, Number(constraints.powerWidthMil || 12));

  for (const [netName, pads] of routableNets) {
    const mstEdges = buildMstEdges(pads);
    const widthMil = diffNetInfo.has(netName)
      ? diffNetInfo.get(netName).widthMil
      : POWER_NET_RE.test(netName)
        ? pwrWidthMil
        : sigWidthMil;

    for (const [padA, padB] of mstEdges) {
      totalConnections++;
      const res = grid.routeTwoPads(padA, padB, netName, widthMil, {
        allowLayerChange: true,
        viaCost: diffNetInfo.has(netName) ? 24 : 14,
      });
      if (res.ok) {
        routedConnections++;
        allTraces.push(...res.traces);
        allVias.push(...res.vias);
      } else {
        unroutedConnections.push({
          net: netName,
          from: `${padA.designator}.${padA.num}`,
          to: `${padB.designator}.${padB.num}`,
          reason: res.reason,
        });
      }
    }
  }

  return {
    totalConnections,
    routedConnections,
    unroutedConnections,
    traces: allTraces,
    vias: allVias,
    coupledStatusByPair,
  };
}

export function runHighSpeedRouting(pcb, placedPads, stackup, constraints = {}) {
  const netPads = new Map();
  for (const p of placedPads) {
    if (!p.net) continue;
    if (!netPads.has(p.net)) netPads.set(p.net, []);
    netPads.get(p.net).push(p);
  }

  const diffPairs = constraints.differentialPairs || [];
  const eqGroups = constraints.equalLengthGroups || [];
  const diffNetInfo = new Map();
  const diffSolutions = [];

  for (const dp of diffPairs) {
    const targetZ = Number(dp.targetZdiffOhm || 90);
    const geom = solveDiffPairGeometry(targetZ, stackup);
    diffSolutions.push({ ...dp, targetZdiffOhm: targetZ, ...geom });
    diffNetInfo.set(dp.pos, { widthMil: Math.max(stackup.minTraceWidthMil, geom.widthMil), pairName: dp.name });
    diffNetInfo.set(dp.neg, { widthMil: Math.max(stackup.minTraceWidthMil, geom.widthMil), pairName: dp.name });
  }

  const eqNetSet = new Set();
  for (const grp of eqGroups) for (const n of grp.nets || []) eqNetSet.add(n);

  // Negotiated Rip-Up & Reroute Loop (up to 4 iterations until 100% routed)
  const maxRipupRounds = Number(constraints.maxRipupRounds || 4);
  const priorityBoostMap = new Map();
  let bestAttempt = null;
  let ripupRoundsUsed = 0;

  for (let roundIdx = 0; roundIdx < maxRipupRounds; roundIdx++) {
    ripupRoundsUsed = roundIdx;
    const attempt = runSingleRoutingAttempt(
      pcb,
      placedPads,
      netPads,
      diffSolutions,
      diffNetInfo,
      eqNetSet,
      priorityBoostMap,
      stackup,
      constraints,
    );
    if (!bestAttempt || attempt.routedConnections > bestAttempt.routedConnections) {
      bestAttempt = attempt;
    }
    if (attempt.unroutedConnections.length === 0) break;

    // Promote every failed net's routing priority for the next rip-up round
    for (const fail of attempt.unroutedConnections) {
      priorityBoostMap.set(fail.net, (priorityBoostMap.get(fail.net) || 0) + 10);
    }
  }

  let allTraces = bestAttempt.traces;
  const allVias = bestAttempt.vias;

  // Phase 3: Collision-Safe 45-Degree High-Speed Corner Mitering (run BEFORE length matching so miters never drift final skew!)
  const enableMiter = constraints.enable45Miter !== false;
  let miterStats = { totalCorners: 0, miteredCorners: 0, miterRatePct: 0 };
  if (enableMiter) {
    const mitered = apply45DegreeMitering(allTraces, allVias, placedPads, pcb, stackup, constraints);
    allTraces = mitered.traces;
    miterStats = mitered.stats;
  }

  // Phase 4: Collision-Checked Trombone Meander Length Matching (exact post-miter convergence!)
  const tuningGroups = [
    ...diffPairs.map((dp) => ({
      name: dp.name || `${dp.pos}/${dp.neg}`,
      kind: 'DIFF_PAIR',
      nets: [dp.pos, dp.neg],
      maxSkewMm: Number(dp.maxSkewMm ?? 0.35),
      targetLengthMm: dp.targetLengthMm || 0,
    })),
    ...eqGroups.map((g) => ({
      name: g.name,
      kind: 'EQUAL_LENGTH_BUS',
      nets: g.nets,
      maxSkewMm: Number(g.maxSkewMm ?? 0.5),
      targetLengthMm: g.targetLengthMm || 0,
    })),
  ];

  const lengthMatchingResults = tuneEqualLengthGroups(tuningGroups, allTraces, allVias, placedPads, pcb, stackup, constraints);

  // Enrich differential pair solutions with actual coupled parallelism ratio
  const enrichedDiffSolutions = diffSolutions.map((dp) => {
    const st = bestAttempt.coupledStatusByPair.get(dp.name) || { mode: 'INDEPENDENT_ASTAR', coupled: false };
    return {
      ...dp,
      routingMode: st.mode,
      coupledParallel: st.coupled,
      coupledRatioPct: computeCoupledRatioPct(dp, allTraces),
    };
  });

  return {
    totalConnections: bestAttempt.totalConnections,
    routedConnections: bestAttempt.routedConnections,
    routabilityPct:
      bestAttempt.totalConnections > 0 ? round((bestAttempt.routedConnections / bestAttempt.totalConnections) * 100, 1) : 100,
    unroutedConnections: bestAttempt.unroutedConnections,
    ripupRoundsUsed,
    miterStats,
    diffSolutions: enrichedDiffSolutions,
    lengthMatchingResults,
    traces: allTraces,
    vias: allVias,
  };
}
