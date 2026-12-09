/**
 * Coupled Parallel Differential-Pair Router.
 * Routes differential pair (P/N) together along a shared centerline corridor so both traces run
 * strictly side-by-side at stackup-solved pitch = width + spacing, minimizing common-mode conversion & skew.
 * Automatically falls back to tight independent A* routing if an obstacle blocks the dual-lane corridor.
 */

import { isPointInFeasibleBoard, pointToSegmentDistance, segmentToSegmentDistance } from '../geometry/polygon.mjs';
import { round } from '../units.mjs';

function isSegClear(seg, netName, otherNet, allTraces, allVias, allPads, pcb, keepouts, clearanceMil, edgeMarginMil) {
  const hw = seg.width / 2;
  const len = Math.hypot(seg.endX - seg.startX, seg.endY - seg.startY);
  const steps = Math.max(2, Math.ceil(len / 15));
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const px = seg.startX + (seg.endX - seg.startX) * f;
    const py = seg.startY + (seg.endY - seg.startY) * f;
    if (!isPointInFeasibleBoard(px, py, pcb.outerRing, keepouts, edgeMarginMil + hw)) return false;
  }

  for (const p of allPads) {
    if (p.layerId !== 12 && p.layerId !== seg.layerId) continue;
    if (p.net === netName) continue;
    const padHalfW = p.width / 2;
    const padHalfH = p.height / 2;
    const d = pointToSegmentDistance(p.x, p.y, seg.startX, seg.startY, seg.endX, seg.endY) - hw - Math.max(padHalfW, padHalfH);
    if (d < clearanceMil) return false;
  }

  for (const v of allVias) {
    if (v.net === netName) continue;
    if (pointToSegmentDistance(v.x, v.y, seg.startX, seg.startY, seg.endX, seg.endY) - hw - v.viaDiameter / 2 < clearanceMil) {
      return false;
    }
  }

  for (const o of allTraces) {
    if (o.layerId !== seg.layerId) continue;
    if (o.net === netName || o.net === otherNet) continue;
    if (segmentToSegmentDistance(seg.startX, seg.startY, seg.endX, seg.endY, o.startX, o.startY, o.endX, o.endY) - hw - o.width / 2 < clearanceMil) {
      return false;
    }
  }
  return true;
}

/**
 * Attempt a clean, single-layer coupled parallel route between two 2-pin differential pairs
 * (pSrc -> pDst and nSrc -> nDst) using symmetrical L / Z-shaped parallel trunks.
 */
export function tryRouteCoupledDiffPair(dp, posPads, negPads, grid, existingTraces, existingVias, allPads, pcb, stackup, constraints = {}) {
  if (posPads.length !== 2 || negPads.length !== 2) return { ok: false, coupled: false };

  // Match pad pairs by closest component (posPads[0] & negPads[0] on component A, posPads[1] & negPads[1] on component B)
  let [pA, pB] = posPads;
  let [nA, nB] = negPads;
  if (Math.hypot(pA.x - nB.x, pA.y - nB.y) < Math.hypot(pA.x - nA.x, pA.y - nA.y)) {
    [nA, nB] = [nB, nA];
  }

  const widthMil = Math.max(stackup.minTraceWidthMil, dp.widthMil);
  const spacingMil = Math.max(stackup.minClearanceMil + 1, dp.spacingMil);
  const pitchMil = round(widthMil + spacingMil, 2);
  const halfP = pitchMil / 2;

  const keepouts = [...pcb.cutoutRings, ...(constraints.keepouts || [])];
  const clearanceMil = Math.max(stackup.minClearanceMil + 2, 8);
  const edgeMarginMil = Math.max(stackup.minEdgeClearanceMil + 4, 18);

  const layerId = pA.layerId === 2 && pB.layerId === 2 ? 2 : 1;

  // Determine dominant travel axis (horizontal vs vertical)
  const midAx = (pA.x + nA.x) / 2;
  const midAy = (pA.y + nA.y) / 2;
  const midBx = (pB.x + nB.x) / 2;
  const midBy = (pB.y + nB.y) / 2;
  const horizDom = Math.abs(midBx - midAx) >= Math.abs(midBy - midAy);

  // Determine sign order so P and N never cross each other!
  const pAboveA = horizDom ? pA.y >= nA.y : pA.x >= nA.x;
  const pAboveB = horizDom ? pB.y >= nB.y : pB.x >= nB.x;
  if (pAboveA !== pAboveB) {
    // Polarity swapped across components -> needs via swap via A* fallback
    return { ok: false, coupled: false, reason: 'POLARITY_SWAP_NEEDS_VIA' };
  }

  const signP = pAboveA ? 1 : -1;
  const signN = -signP;

  // Try several clean corridor offsets (straight Z-route at different midpoint bends)
  const fracCandidates = [0.5, 0.35, 0.65, 0.25, 0.75];
  const leadOffsets = [55, 75, 40, 95];

  for (const lead of leadOffsets) {
    for (const frac of fracCandidates) {
      const pSegs = [];
      const nSegs = [];
      const addSeg = (arr, net, x1, y1, x2, y2, isCoupled = false) => {
        if (Math.hypot(x2 - x1, y2 - y1) > 0.2) {
          arr.push({ net, layerId, startX: round(x1, 2), startY: round(y1, 2), endX: round(x2, 2), endY: round(y2, 2), width: widthMil, isDiffCoupled: isCoupled });
        }
      };

      if (horizDom) {
        const dirX = Math.sign(midBx - midAx) || 1;
        const xEnterA = midAx + dirX * lead;
        const xEnterB = midBx - dirX * lead;
        if ((xEnterB - xEnterA) * dirX < 30) continue;

        const yMidA = midAy;
        const yMidB = midBy;
        const xTurn = round(xEnterA + (xEnterB - xEnterA) * frac, 2);

        // Coupled parallel Z-path (preserving exact pitchMil on both horizontal and vertical trunks!)
        const pTurnX = round(xTurn - signP * Math.sign(yMidB - yMidA || 1) * halfP, 2);
        const nTurnX = round(xTurn - signN * Math.sign(yMidB - yMidA || 1) * halfP, 2);

        // Breakout A -> coupled entry
        addSeg(pSegs, dp.pos, pA.x, pA.y, xEnterA, yMidA + signP * halfP, false);
        addSeg(nSegs, dp.neg, nA.x, nA.y, xEnterA, yMidA + signN * halfP, false);

        // Coupled trunk 1 (horizontal)
        addSeg(pSegs, dp.pos, xEnterA, yMidA + signP * halfP, pTurnX, yMidA + signP * halfP, true);
        addSeg(nSegs, dp.neg, xEnterA, yMidA + signN * halfP, nTurnX, yMidA + signN * halfP, true);

        // Coupled trunk 2 (vertical)
        addSeg(pSegs, dp.pos, pTurnX, yMidA + signP * halfP, pTurnX, yMidB + signP * halfP, true);
        addSeg(nSegs, dp.neg, nTurnX, yMidA + signN * halfP, nTurnX, yMidB + signN * halfP, true);

        // Coupled trunk 3 (horizontal)
        addSeg(pSegs, dp.pos, pTurnX, yMidB + signP * halfP, xEnterB, yMidB + signP * halfP, true);
        addSeg(nSegs, dp.neg, nTurnX, yMidB + signN * halfP, xEnterB, yMidB + signN * halfP, true);

        // Coupled exit -> breakout B
        addSeg(pSegs, dp.pos, xEnterB, yMidB + signP * halfP, pB.x, pB.y, false);
        addSeg(nSegs, dp.neg, xEnterB, yMidB + signN * halfP, nB.x, nB.y, false);
      } else {
        const dirY = Math.sign(midBy - midAy) || 1;
        const yEnterA = midAy + dirY * lead;
        const yEnterB = midBy - dirY * lead;
        if ((yEnterB - yEnterA) * dirY < 30) continue;

        const xMidA = midAx;
        const xMidB = midBx;
        const yTurn = round(yEnterA + (yEnterB - yEnterA) * frac, 2);
        const pTurnY = round(yTurn - signP * Math.sign(xMidB - xMidA || 1) * halfP, 2);
        const nTurnY = round(yTurn - signN * Math.sign(xMidB - xMidA || 1) * halfP, 2);

        addSeg(pSegs, dp.pos, pA.x, pA.y, xMidA + signP * halfP, yEnterA, false);
        addSeg(nSegs, dp.neg, nA.x, nA.y, xMidA + signN * halfP, yEnterA, false);

        addSeg(pSegs, dp.pos, xMidA + signP * halfP, yEnterA, xMidA + signP * halfP, pTurnY, true);
        addSeg(nSegs, dp.neg, xMidA + signN * halfP, yEnterA, xMidA + signN * halfP, nTurnY, true);

        addSeg(pSegs, dp.pos, xMidA + signP * halfP, pTurnY, xMidB + signP * halfP, pTurnY, true);
        addSeg(nSegs, dp.neg, xMidA + signN * halfP, nTurnY, xMidB + signN * halfP, nTurnY, true);

        addSeg(pSegs, dp.pos, xMidB + signP * halfP, pTurnY, xMidB + signP * halfP, yEnterB, true);
        addSeg(nSegs, dp.neg, xMidB + signN * halfP, nTurnY, xMidB + signN * halfP, yEnterB, true);

        addSeg(pSegs, dp.pos, xMidB + signP * halfP, yEnterB, pB.x, pB.y, false);
        addSeg(nSegs, dp.neg, xMidB + signN * halfP, yEnterB, nB.x, nB.y, false);
      }

      // Check P vs N mutual spacing (must stay >= minClearance) & clearance vs all other objects!
      let valid = true;
      for (const ps of pSegs) {
        if (!isSegClear(ps, dp.pos, dp.neg, existingTraces, existingVias, allPads, pcb, keepouts, clearanceMil, edgeMarginMil)) {
          valid = false;
          break;
        }
      }
      if (!valid) continue;
      for (const ns of nSegs) {
        if (!isSegClear(ns, dp.neg, dp.pos, existingTraces, existingVias, allPads, pcb, keepouts, clearanceMil, edgeMarginMil)) {
          valid = false;
          break;
        }
      }
      if (!valid) continue;

      // Verify P and N never intersect or violate minClearance between themselves
      for (const ps of pSegs) {
        for (const ns of nSegs) {
          const gap = segmentToSegmentDistance(ps.startX, ps.startY, ps.endX, ps.endY, ns.startX, ns.startY, ns.endX, ns.endY) - widthMil;
          if (gap < stackup.minClearanceMil - 0.1) {
            valid = false;
            break;
          }
        }
        if (!valid) break;
      }
      if (!valid) continue;

      // Success! Mark both coupled traces on the RoutingGrid so subsequent nets avoid them!
      for (const ps of pSegs) grid.markSegment(ps.startX, ps.startY, ps.endX, ps.endY, ps.layerId, dp.pos, widthMil);
      for (const ns of nSegs) grid.markSegment(ns.startX, ns.startY, ns.endX, ns.endY, ns.layerId, dp.neg, widthMil);

      return { ok: true, coupled: true, traces: [...pSegs, ...nSegs], vias: [] };
    }
  }

  return { ok: false, coupled: false, reason: 'OBSTACLE_BLOCKED_COUPLED_CORRIDOR' };
}
