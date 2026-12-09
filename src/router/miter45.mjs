/**
 * Collision-Safe 45-Degree Trace Corner Mitering Optimizer.
 * Converts sharp 90-degree orthogonal bends into clean 45-degree high-speed chamfers
 * while verifying zero clearance violation against foreign pads, vias, traces, and irregular board edges.
 */

import { isPointInFeasibleBoard, pointToSegmentDistance, segmentToSegmentDistance } from '../geometry/polygon.mjs';
import { round } from '../units.mjs';

function segLength(t) {
  return Math.hypot(t.endX - t.startX, t.endY - t.startY);
}

function isOrthogonal(t) {
  return Math.abs(t.startX - t.endX) < 0.1 || Math.abs(t.startY - t.endY) < 0.1;
}

function isDiagSafe(diag, netName, allTraces, allVias, allPads, pcb, keepouts, clearanceMil, edgeMarginMil, ignoreSet) {
  const hw = diag.width / 2;
  const len = segLength(diag);
  const steps = Math.max(2, Math.ceil(len / 10));
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const px = diag.startX + (diag.endX - diag.startX) * f;
    const py = diag.startY + (diag.endY - diag.startY) * f;
    if (!isPointInFeasibleBoard(px, py, pcb.outerRing, keepouts, edgeMarginMil + hw)) return false;
  }

  for (const p of allPads) {
    if (p.layerId !== 12 && p.layerId !== diag.layerId) continue;
    if (p.net === netName) continue;
    const padR = Math.hypot(p.width, p.height) / 2;
    if (pointToSegmentDistance(p.x, p.y, diag.startX, diag.startY, diag.endX, diag.endY) - hw - padR < clearanceMil) {
      return false;
    }
  }

  for (const v of allVias) {
    if (v.net === netName) continue;
    if (pointToSegmentDistance(v.x, v.y, diag.startX, diag.startY, diag.endX, diag.endY) - hw - v.viaDiameter / 2 < clearanceMil) {
      return false;
    }
  }

  for (const o of allTraces) {
    if (o.layerId !== diag.layerId || ignoreSet.has(o)) continue;
    if (o.net === netName) continue;
    if (segmentToSegmentDistance(diag.startX, diag.startY, diag.endX, diag.endY, o.startX, o.startY, o.endX, o.endY) - hw - o.width / 2 < clearanceMil) {
      return false;
    }
  }
  return true;
}

/**
 * Chamfer eligible 90° trace corners into 45° corners across all routed traces.
 * Returns { traces, stats: { totalCorners, miteredCorners, miterRatePct } }.
 */
export function apply45DegreeMitering(traces, vias, pads, pcb, stackup, constraints = {}) {
  const keepouts = [...pcb.cutoutRings, ...(constraints.keepouts || [])];
  const clearanceMil = Math.max(stackup.minClearanceMil + 3, 9.5);
  const edgeMarginMil = Math.max(stackup.minEdgeClearanceMil + 3, 18);
  const work = traces.map((t) => ({ ...t }));

  // Build vertex adjacency per (layerId, net)
  const keyOf = (layerId, net, x, y) => `${layerId}::${net}::${Math.round(x * 10)}:${Math.round(y * 10)}`;

  let totalCorners = 0;
  let miteredCorners = 0;

  // Iterate cleanly by finding degree-2 orthogonal vertices belonging to same net & layer
  const vertexMap = new Map();
  for (const t of work) {
    const k1 = keyOf(t.layerId, t.net, t.startX, t.startY);
    const k2 = keyOf(t.layerId, t.net, t.endX, t.endY);
    if (!vertexMap.has(k1)) vertexMap.set(k1, []);
    if (!vertexMap.has(k2)) vertexMap.set(k2, []);
    vertexMap.get(k1).push({ t, end: 'start' });
    vertexMap.get(k2).push({ t, end: 'end' });
  }

  // Avoid mitering right on top of a pad center or via center
  const isPinnedPoint = (x, y) => {
    for (const p of pads) if (Math.hypot(p.x - x, p.y - y) < 2) return true;
    for (const v of vias) if (Math.hypot(v.x - x, v.y - y) < 2) return true;
    return false;
  };

  const addedDiags = [];

  for (const entries of vertexMap.values()) {
    if (entries.length !== 2) continue;
    const [e1, e2] = entries;
    const t1 = e1.t;
    const t2 = e2.t;
    if (t1 === t2 || t1.width !== t2.width) continue;
    if (!isOrthogonal(t1) || !isOrthogonal(t2)) continue;

    const vx = e1.end === 'start' ? t1.startX : t1.endX;
    const vy = e1.end === 'start' ? t1.startY : t1.endY;
    if (isPinnedPoint(vx, vy)) continue;

    const o1x = e1.end === 'start' ? t1.endX : t1.startX;
    const o1y = e1.end === 'start' ? t1.endY : t1.startY;
    const o2x = e2.end === 'start' ? t2.endX : t2.startX;
    const o2y = e2.end === 'start' ? t2.endY : t2.startY;

    const dx1 = o1x - vx;
    const dy1 = o1y - vy;
    const dx2 = o2x - vx;
    const dy2 = o2y - vy;
    const len1 = Math.hypot(dx1, dy1);
    const len2 = Math.hypot(dx2, dy2);
    if (len1 < 12 || len2 < 12) continue;

    // Must be perpendicular (dot product ~ 0)
    const dot = (dx1 * dx2 + dy1 * dy2) / (len1 * len2);
    if (Math.abs(dot) > 0.05) continue;

    totalCorners++;

    // Chamfer leg size: up to 10 mil or 20% of shorter adjacent segment (preserves clean straight runs for meanders)
    const maxChamfer = t1.isMeander || t2.isMeander ? 5 : 10;
    const chamfer = round(Math.min(maxChamfer, len1 * 0.2, len2 * 0.2), 2);
    if (chamfer < 3) continue;

    const p1x = round(vx + (dx1 / len1) * chamfer, 2);
    const p1y = round(vy + (dy1 / len1) * chamfer, 2);
    const p2x = round(vx + (dx2 / len2) * chamfer, 2);
    const p2y = round(vy + (dy2 / len2) * chamfer, 2);

    const diag = {
      net: t1.net,
      layerId: t1.layerId,
      startX: p1x,
      startY: p1y,
      endX: p2x,
      endY: p2y,
      width: t1.width,
      isMeander: Boolean(t1.isMeander || t2.isMeander),
      isMiter: true,
    };

    const ignoreSet = new Set([t1, t2]);
    if (isDiagSafe(diag, t1.net, [...work, ...addedDiags], vias, pads, pcb, keepouts, clearanceMil, edgeMarginMil, ignoreSet)) {
      if (e1.end === 'start') {
        t1.startX = p1x;
        t1.startY = p1y;
      } else {
        t1.endX = p1x;
        t1.endY = p1y;
      }
      if (e2.end === 'start') {
        t2.startX = p2x;
        t2.startY = p2y;
      } else {
        t2.endX = p2x;
        t2.endY = p2y;
      }
      addedDiags.push(diag);
      miteredCorners++;
    }
  }

  return {
    traces: [...work, ...addedDiags],
    stats: {
      totalCorners,
      miteredCorners,
      miterRatePct: totalCorners > 0 ? round((miteredCorners / totalCorners) * 100, 1) : 100,
    },
  };
}
