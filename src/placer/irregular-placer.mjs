/**
 * Irregular-Board Constraint-Aware Modular Placer.
 *
 * Guarantees:
 * 1. Respects arbitrary concave board outlines (e.g. L-shape, chamfered, circular) + internal cutouts/keepouts.
 * 2. Preserves locked edge connectors / mounting components untouched.
 * 3. Zero component courtyard overlaps & strict board-edge clearance.
 * 4. Minimizes weighted HPWL (higher weight for high-speed diff/equal-length nets) + functional module cohesion.
 */

import { computeComponentBbox, computeComponentPads } from '../eprj3/model.mjs';
import { aabbIntersects, isBoxInFeasibleBoard, obbToAabb } from '../geometry/polygon.mjs';
import { round } from '../units.mjs';

const MODULE_ORDER = { EDGE_IO: 0, CORE: 1, HIGH_SPEED: 2, POWER: 3, ANALOG_PERIPH: 4 };

function buildNetWeights(constraints = {}) {
  const weights = new Map();
  for (const dp of constraints.differentialPairs || []) {
    if (dp.pos) weights.set(dp.pos, 4.0);
    if (dp.neg) weights.set(dp.neg, 4.0);
  }
  for (const grp of constraints.equalLengthGroups || []) {
    for (const n of grp.nets || []) weights.set(n, Math.max(weights.get(n) || 1, 3.0));
  }
  return weights;
}

/**
 * Compute weighted HPWL (Half-Perimeter Wire Length) in mil across all multi-pin nets.
 */
export function computeTotalHpwl(compStateMap, pcb, netWeights = new Map()) {
  const netPts = new Map();
  for (const st of compStateMap.values()) {
    for (const p of st.pads) {
      if (!p.net) continue;
      if (!netPts.has(p.net)) netPts.set(p.net, []);
      netPts.get(p.net).push([p.x, p.y]);
    }
  }
  let unweighted = 0;
  let weighted = 0;
  for (const [net, pts] of netPts.entries()) {
    if (pts.length < 2) continue;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [x, y] of pts) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const hpwl = maxX - minX + (maxY - minY);
    unweighted += hpwl;
    weighted += hpwl * (netWeights.get(net) || 1.0);
  }
  return { unweighted: round(unweighted, 2), weighted: round(weighted, 2) };
}

function evalComponentState(comp, x, y, angle, pcb) {
  const virtualComp = { ...comp, x, y, angle };
  const pads = computeComponentPads(virtualComp, comp.fp, pcb.padNetMap);
  const bbox = computeComponentBbox(pads, x, y);
  return { id: comp.id, comp, x, y, angle, pads, bbox };
}

/**
 * Run deterministic irregular-board modular placement.
 */
export function runIrregularModularPlacement(pcb, assignments, zonePlan, stackup, constraints = {}) {
  const keepouts = [...pcb.cutoutRings, ...(constraints.keepouts || [])];
  const edgeMargin = Math.max(stackup.minEdgeClearanceMil + 8, Number(constraints.minEdgeClearanceMil || 20));
  const compSpacing = Number(constraints.minComponentSpacingMil || 40);
  const gridStep = Number(constraints.placementGridMil || 25);
  const netWeights = buildNetWeights(constraints);

  // Baseline HPWL before placement
  const initialMap = new Map();
  for (const c of pcb.components) {
    initialMap.set(c.id, evalComponentState(c, c.x, c.y, c.angle, pcb));
  }
  const beforeHpwl = computeTotalHpwl(initialMap, pcb, netWeights);

  // Pre-generate feasible candidate grid points (coarse 80mil for global search, refined at gridStep later)
  const bb = pcb.boardBbox;
  const coarseStep = Math.max(gridStep * 2, 80);
  const candidateGrid = [];
  for (let x = Math.ceil((bb.minX + edgeMargin) / coarseStep) * coarseStep; x <= bb.maxX - edgeMargin; x += coarseStep) {
    for (let y = Math.ceil((bb.minY + edgeMargin) / coarseStep) * coarseStep; y <= bb.maxY - edgeMargin; y += coarseStep) {
      candidateGrid.push([x, y]);
    }
  }
  if (candidateGrid.length < 40) {
    candidateGrid.length = 0;
    for (let x = Math.ceil((bb.minX + edgeMargin) / gridStep) * gridStep; x <= bb.maxX - edgeMargin; x += gridStep) {
      for (let y = Math.ceil((bb.minY + edgeMargin) / gridStep) * gridStep; y <= bb.maxY - edgeMargin; y += gridStep) {
        candidateGrid.push([x, y]);
      }
    }
  }

  const placedMap = new Map();
  const unplaced = [];

  // Place locked components first
  for (const c of pcb.components) {
    const info = assignments.get(c.id);
    if (info?.locked) {
      const st = evalComponentState(c, c.x, c.y, c.angle, pcb);
      placedMap.set(c.id, st);
    }
  }

  // Sort movable components by module priority, then by descending pin count & courtyard area
  const movables = pcb.components
    .filter((c) => !assignments.get(c.id)?.locked)
    .sort((a, b) => {
      const ma = MODULE_ORDER[assignments.get(a.id)?.module] ?? 9;
      const mb = MODULE_ORDER[assignments.get(b.id)?.module] ?? 9;
      if (ma !== mb) return ma - mb;
      if (b.pads.length !== a.pads.length) return b.pads.length - a.pads.length;
      const areaA = a.courtyardSize.width * a.courtyardSize.height;
      const areaB = b.courtyardSize.width * b.courtyardSize.height;
      return areaB - areaA;
    });

  const isLegal = (candState, ignoreId = null) => {
    // 1. Inside irregular board polygon & clear of all cutouts/keepouts
    if (!isBoxInFeasibleBoard(candState.bbox, pcb.outerRing, keepouts, edgeMargin)) {
      return false;
    }
    // 2. No courtyard overlap with any already placed component on same side
    for (const [otherId, other] of placedMap.entries()) {
      if (otherId === ignoreId) continue;
      if (other.comp.layerId !== candState.comp.layerId) continue;
      if (aabbIntersects(candState.bbox, other.bbox, compSpacing)) {
        return false;
      }
    }
    return true;
  };

  // Pre-build net->connected component IDs for fast incremental HPWL evaluation
  const compNetsMap = new Map();
  for (const c of pcb.components) {
    compNetsMap.set(c.id, new Set(c.pads.map((p) => p.net).filter(Boolean)));
  }

  const diffPairs = constraints.differentialPairs || [];

  const scoreCandidate = (candState, moduleInfo) => {
    // Incremental connectivity pull toward already-placed connected pads
    let wireCost = 0;
    for (const pad of candState.pads) {
      if (!pad.net) continue;
      const w = netWeights.get(pad.net) || 1.0;
      for (const other of placedMap.values()) {
        if (other.id === candState.id) continue;
        for (const op of other.pads) {
          if (op.net === pad.net) {
            wireCost += (Math.abs(pad.x - op.x) + Math.abs(pad.y - op.y)) * w;
          }
        }
      }
    }

    // Differential-pair polarity alignment penalty: penalize orientations that twist P/N and force a crossing via!
    let polarityPenalty = 0;
    for (const dp of diffPairs) {
      const candP = candState.pads.find((p) => p.net === dp.pos);
      const candN = candState.pads.find((p) => p.net === dp.neg);
      if (!candP || !candN) continue;
      for (const other of placedMap.values()) {
        if (other.id === candState.id) continue;
        const oP = other.pads.find((p) => p.net === dp.pos);
        const oN = other.pads.find((p) => p.net === dp.neg);
        if (!oP || !oN) continue;
        const horiz = Math.abs(candState.x - other.x) >= Math.abs(candState.y - other.y);
        const candOrder = horiz ? candP.y >= candN.y : candP.x >= candN.x;
        const otherOrder = horiz ? oP.y >= oN.y : oP.x >= oN.x;
        if (candOrder !== otherOrder) polarityPenalty += 600;
      }
    }

    // Soft attraction toward assigned functional module zone anchor
    const zone = zonePlan.zones[moduleInfo.module];
    const zoneDist = zone ? Math.hypot(candState.x - zone.anchor.x, candState.y - zone.anchor.y) : 0;
    return wireCost + polarityPenalty + zoneDist * 0.35;
  };

  // Stage A: Deterministic Greedy Placement on Irregular Grid
  const anglesToTry = [0, 90, 180, 270];
  for (const comp of movables) {
    const info = assignments.get(comp.id);
    let bestState = null;
    let bestScore = Infinity;

    for (const [gx, gy] of candidateGrid) {
      // Quick coarse AABB pre-check to keep search lightning fast
      const coarse = obbToAabb(gx, gy, comp.courtyardSize.width, comp.courtyardSize.height, 0);
      if (coarse.minX < bb.minX + edgeMargin - 10 || coarse.maxX > bb.maxX - edgeMargin + 10) continue;

      for (const ang of anglesToTry) {
        const cand = evalComponentState(comp, gx, gy, ang, pcb);
        if (!isLegal(cand, comp.id)) continue;
        const sc = scoreCandidate(cand, info);
        if (sc < bestScore) {
          bestScore = sc;
          bestState = cand;
        }
      }
    }

    if (bestState) {
      placedMap.set(comp.id, bestState);
    } else {
      unplaced.push({
        designator: comp.designator,
        id: comp.id,
        module: info.module,
        courtyardMil: comp.courtyardSize,
        reason: `在异形板框与禁布区/间距约束 (${compSpacing}mil) 下未找到无碰撞合法摆放位`,
      });
    }
  }

  // Stage B: Multi-pass Coordinate Descent Refinement (shrinks total HPWL cleanly)
  const localDeltas = [
    [gridStep, 0],
    [-gridStep, 0],
    [0, gridStep],
    [0, -gridStep],
    [gridStep * 2, 0],
    [-gridStep * 2, 0],
    [0, gridStep * 2],
    [0, -gridStep * 2],
  ];

  for (let pass = 0; pass < 3; pass++) {
    let improved = false;
    for (const comp of movables) {
      const cur = placedMap.get(comp.id);
      if (!cur) continue;
      const info = assignments.get(comp.id);
      let best = cur;
      let bestCost = scoreCandidate(cur, info);

      for (const [dx, dy] of localDeltas) {
        for (const ang of anglesToTry) {
          const cand = evalComponentState(comp, cur.x + dx, cur.y + dy, ang, pcb);
          if (!isLegal(cand, comp.id)) continue;
          const cost = scoreCandidate(cand, info);
          if (cost + 1 < bestCost) {
            bestCost = cost;
            best = cand;
            improved = true;
          }
        }
      }
      if (best !== cur) placedMap.set(comp.id, best);
    }
    if (!improved) break;
  }

  const afterHpwl = computeTotalHpwl(placedMap, pcb, netWeights);

  const componentUpdates = [];
  for (const c of pcb.components) {
    const st = placedMap.get(c.id);
    if (!st) continue;
    componentUpdates.push({
      component: c,
      designator: c.designator,
      module: assignments.get(c.id)?.module || 'ANALOG_PERIPH',
      locked: Boolean(assignments.get(c.id)?.locked),
      before: { x: c.x, y: c.y, angle: c.angle },
      x: st.x,
      y: st.y,
      angle: st.angle,
      pads: st.pads,
      bbox: st.bbox,
    });
  }

  return {
    feasible: unplaced.length === 0,
    unplaced,
    placedMap,
    componentUpdates,
    hpwl: {
      beforeMil: beforeHpwl.unweighted,
      afterMil: afterHpwl.unweighted,
      reductionPct: beforeHpwl.unweighted > 0 ? round(((beforeHpwl.unweighted - afterHpwl.unweighted) / beforeHpwl.unweighted) * 100, 1) : 0,
    },
  };
}
