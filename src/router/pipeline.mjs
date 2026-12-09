/**
 * Unified End-to-End Routing Pipeline:
 * 1) Differential Pairs (Zdiff-solved width & spacing + tight parallel routing)
 * 2) Equal-Length High-Speed Bus Nets
 * 3) Power & GND Nets (wider low-Rdc traces)
 * 4) General Signal Nets (Prim MST decomposition)
 * 5) Post-Routing Collision-Checked Meander Length-Matching Convergence
 */

import { solveDiffPairGeometry } from '../stackup.mjs';
import { tuneEqualLengthGroups } from './diff-meander.mjs';
import { RoutingGrid } from './grid-router.mjs';

const POWER_NET_RE = /^(VCC|VDD|VBUS|VIN|VBAT|3V3|5V|12V|1V8|GND|PGND|AGND)$/i;

/**
 * Compute Prim's Minimum Spanning Tree pairs for a multi-pad net.
 */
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

export function runHighSpeedRouting(pcb, placedPads, stackup, constraints = {}) {
  const grid = new RoutingGrid(pcb, placedPads, stackup, constraints);

  // Build net -> pads map from newly placed pads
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
  for (const grp of eqGroups) {
    for (const n of grp.nets || []) eqNetSet.add(n);
  }

  // Priority ordering: 0 = Diff Pairs, 1 = Equal-Length HS, 2 = Signal, 3 = Power/GND
  const routableNets = [...netPads.entries()]
    .filter(([, pads]) => pads.length >= 2)
    .sort(([nA, pA], [nB, pB]) => {
      const prio = (n) => (diffNetInfo.has(n) ? 0 : eqNetSet.has(n) ? 1 : POWER_NET_RE.test(n) ? 3 : 2);
      const pa = prio(nA);
      const pb = prio(nB);
      if (pa !== pb) return pa - pb;
      return pA.length - pB.length;
    });

  const allTraces = [];
  const allVias = [];
  const unroutedConnections = [];
  let totalConnections = 0;
  let routedConnections = 0;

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

  // Build combined list of groups to length-match (Diff Pairs + Explicit Equal-Length Bus Groups)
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

  return {
    totalConnections,
    routedConnections,
    routabilityPct: totalConnections > 0 ? Math.round((routedConnections / totalConnections) * 1000) / 10 : 100,
    unroutedConnections,
    diffSolutions,
    lengthMatchingResults,
    traces: allTraces,
    vias: allVias,
  };
}
