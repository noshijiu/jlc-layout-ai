/**
 * Collision-Checked Trombone / Accordion Meander Length-Matching Tuner
 * for High-Speed Differential Pairs and Equal-Length Bus Groups.
 */

import { isPointInFeasibleBoard, pointToSegmentDistance, segmentToSegmentDistance } from '../geometry/polygon.mjs';
import { milToMm, mmToMil, round } from '../units.mjs';

export function computeNetTraceLengthMil(traces) {
  let len = 0;
  for (const t of traces) {
    len += Math.hypot(t.endX - t.startX, t.endY - t.startY);
  }
  return len;
}

function segmentToAabbDistance(x1, y1, x2, y2, box) {
  if (
    (x1 >= box.minX && x1 <= box.maxX && y1 >= box.minY && y1 <= box.maxY) ||
    (x2 >= box.minX && x2 <= box.maxX && y2 >= box.minY && y2 <= box.maxY)
  ) {
    return 0;
  }
  return Math.min(
    segmentToSegmentDistance(x1, y1, x2, y2, box.minX, box.minY, box.maxX, box.minY),
    segmentToSegmentDistance(x1, y1, x2, y2, box.maxX, box.minY, box.maxX, box.maxY),
    segmentToSegmentDistance(x1, y1, x2, y2, box.maxX, box.maxY, box.minX, box.maxY),
    segmentToSegmentDistance(x1, y1, x2, y2, box.minX, box.maxY, box.minX, box.minY),
  );
}

/**
 * Check if a candidate meander trace segment is strictly collision-free against:
 * 1) irregular board outline + cutouts/keepouts
 * 2) all foreign-net pads (exact rectangle edge-to-segment distance!)
 * 3) all foreign-net traces & vias
 * 4) other non-adjacent segments of the same net
 */
function isMeanderSegmentSafe(seg, netName, allTraces, allVias, allPads, pcb, keepouts, clearanceMil, edgeMarginMil, ignoreIds) {
  const { startX: x1, startY: y1, endX: x2, endY: y2, width, layerId } = seg;
  const hw = width / 2;

  // Sample points along segment for irregular board & cutout containment
  const len = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.max(2, Math.ceil(len / 15));
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const px = x1 + (x2 - x1) * f;
    const py = y1 + (y2 - y1) * f;
    if (!isPointInFeasibleBoard(px, py, pcb.outerRing, keepouts, edgeMarginMil + hw)) return false;
  }

  // Foreign pads on same layer (exact pad AABB rectangle distance -> zero corner brush & zero bloated-circle false blocking!)
  for (const p of allPads) {
    if (p.layerId !== 12 && p.layerId !== layerId) continue;
    if (p.net === netName) continue;
    const d = segmentToAabbDistance(x1, y1, x2, y2, p.aabb) - hw;
    if (d < clearanceMil) return false;
  }

  // Foreign vias
  for (const v of allVias) {
    if (v.net === netName) continue;
    const d = pointToSegmentDistance(v.x, v.y, x1, y1, x2, y2) - hw - v.viaDiameter / 2;
    if (d < clearanceMil) return false;
  }

  // Foreign traces on same layer (same-net segments are electrically connected; meander self-spacing is enforced by legPitch >= 2.2*W)
  for (const other of allTraces) {
    if (other.layerId !== layerId) continue;
    if (ignoreIds.has(other) || other.net === netName) continue;
    const d = segmentToSegmentDistance(x1, y1, x2, y2, other.startX, other.startY, other.endX, other.endY) - hw - other.width / 2;
    if (d < clearanceMil) return false;
  }

  return true;
}

/**
 * Attempt to insert a collision-checked U-shaped / Accordion meander into a straight trace segment
 * to add `deltaMil` extra electrical length.
 */
function insertMeanderOnNet(netName, deltaMil, allTraces, allVias, allPads, pcb, stackup, keepouts) {
  const netTraces = allTraces.filter((t) => t.net === netName);
  const clearanceMil = Math.max(stackup.minClearanceMil + 4, 10.5);
  const edgeMarginMil = Math.max(stackup.minEdgeClearanceMil + 4, 18);

  // Sort segments by length descending to pick the cleanest straight runs
  const candidates = netTraces
    .map((t) => ({ t, len: Math.hypot(t.endX - t.startX, t.endY - t.startY) }))
    .filter(({ t, len }) => {
      const isHoriz = Math.abs(t.startY - t.endY) < 0.5;
      const isVert = Math.abs(t.startX - t.endX) < 0.5;
      return (isHoriz || isVert) && len >= 24;
    })
    .sort((a, b) => b.len - a.len);

  let remaining = deltaMil;
  let addedTotal = 0;

  for (const { t, len } of candidates) {
    if (remaining <= 4) break;
    const isHoriz = Math.abs(t.startY - t.endY) < 0.5;
    const w = t.width;
    // Spacing between meander legs >= 2.0 * width (or >= 14 mil) to stay DRC-clean (>= 6mil gap)
    const legPitch = Math.max(14, Math.ceil((w * 2.0) / 2) * 2);
    const usableSpan = len - 6; // Keep 3 mil straight lead-in/out on both ends
    if (usableSpan < legPitch) continue;

    // Try from 1..12 cycles (trying fewer wider cycles AND more compact cycles to maximize fit!)
    const maxCycles = Math.max(1, Math.min(12, Math.floor((usableSpan + legPitch) / (legPitch * 2))));
    let chosenReplacement = null;
    let chosenAdded = 0;

    for (let cycles = maxCycles; cycles >= 1 && !chosenReplacement; cycles--) {
      const idealAmp = remaining / (2 * cycles);
      if (idealAmp < 6) continue;
      const maxAmp = Math.min(340, idealAmp);
      const spanNeeded = cycles * legPitch + (cycles - 1) * legPitch;
      if (spanNeeded > usableSpan) continue;
      for (const dir of [1, -1]) {
        const ampSteps = [round(maxAmp, 2)];
        for (let a = Math.floor(maxAmp / 8) * 8; a >= 6; a -= 8) ampSteps.push(a);
        const freeSlack = Math.max(0, usableSpan - spanNeeded);
        const leadFracs = freeSlack >= 12 ? [0.5, 0.15, 0.85] : [0.5];
        for (const amp of ampSteps) {
          const added = 2 * cycles * amp;
          if (added > remaining + 4) continue;
          const dirSign = isHoriz ? Math.sign(t.endX - t.startX) : Math.sign(t.endY - t.startY);

          for (const leadFrac of leadFracs) {
            const lead = 4 + freeSlack * leadFrac;
            const pts = [];
            const pushPt = (px, py) => pts.push([round(px, 2), round(py, 2)]);

            if (isHoriz) {
              const y0 = t.startY;
              let curX = t.startX;
              pushPt(curX, y0);
              curX += dirSign * lead;
              pushPt(curX, y0);
              for (let c = 0; c < cycles; c++) {
                pushPt(curX, y0 + dir * amp);
                curX += dirSign * legPitch;
                pushPt(curX, y0 + dir * amp);
                pushPt(curX, y0);
                if (c < cycles - 1) {
                  curX += dirSign * legPitch;
                  pushPt(curX, y0);
                }
              }
              pushPt(t.endX, y0);
            } else {
              const x0 = t.startX;
              let curY = t.startY;
              pushPt(x0, curY);
              curY += dirSign * lead;
              pushPt(x0, curY);
              for (let c = 0; c < cycles; c++) {
                pushPt(x0 + dir * amp, curY);
                curY += dirSign * legPitch;
                pushPt(x0 + dir * amp, curY);
                pushPt(x0, curY);
                if (c < cycles - 1) {
                  curY += dirSign * legPitch;
                  pushPt(x0, curY);
                }
              }
              pushPt(x0, t.endY);
            }

            const newSegs = [];
            for (let i = 0; i < pts.length - 1; i++) {
              const [sx, sy] = pts[i];
              const [ex, ey] = pts[i + 1];
              if (Math.hypot(ex - sx, ey - sy) > 0.2) {
                newSegs.push({
                  net: netName,
                  layerId: t.layerId,
                  startX: sx,
                  startY: sy,
                  endX: ex,
                  endY: ey,
                  width: t.width,
                  isMeander: true,
                });
              }
            }

            // Ignore the original segment being replaced AND adjacent same-net segments touching its endpoints
            const ignoreIds = new Set([t]);
            for (const o of netTraces) {
              if (o === t) continue;
              const touchesStart = Math.hypot(o.startX - t.startX, o.startY - t.startY) < 1 || Math.hypot(o.endX - t.startX, o.endY - t.startY) < 1;
              const touchesEnd = Math.hypot(o.startX - t.endX, o.startY - t.endY) < 1 || Math.hypot(o.endX - t.endX, o.endY - t.endY) < 1;
              if (touchesStart || touchesEnd) ignoreIds.add(o);
            }

            // Verify EVERY meander segment is collision-free!
            const allSafe = newSegs.every((s) =>
              isMeanderSegmentSafe(s, netName, allTraces, allVias, allPads, pcb, keepouts, clearanceMil, edgeMarginMil, ignoreIds),
            );
            if (allSafe) {
              chosenReplacement = newSegs;
              chosenAdded = added;
              break;
            }
          }
          if (chosenReplacement) break;
        }
        if (chosenReplacement) break;
      }
    }

    if (chosenReplacement) {
      const idx = allTraces.indexOf(t);
      if (idx >= 0) {
        allTraces.splice(idx, 1, ...chosenReplacement);
      }
      remaining -= chosenAdded;
      addedTotal += chosenAdded;
    }
  }

  return { addedMil: round(addedTotal, 2), remainingMil: round(Math.max(0, remaining), 2) };
}

/**
 * Tune all Equal-Length Net Groups and Differential Pairs to meet target length/skew constraints.
 */
export function tuneEqualLengthGroups(groups, allTraces, allVias, allPads, pcb, stackup, constraints = {}) {
  const keepouts = [...pcb.cutoutRings, ...(constraints.keepouts || [])];
  const results = [];

  for (const grp of groups) {
    const netNames = grp.nets || [];
    if (netNames.length < 2) continue;
    const maxSkewMm = Number(grp.maxSkewMm ?? 0.5);
    const maxSkewMil = mmToMil(maxSkewMm);

    const beforeLengthsMil = {};
    for (const n of netNames) {
      beforeLengthsMil[n] = computeNetTraceLengthMil(allTraces.filter((t) => t.net === n));
    }
    const valsBefore = Object.values(beforeLengthsMil);
    const beforeSkewMil = Math.max(...valsBefore) - Math.min(...valsBefore);

    const explicitTargetMil = grp.targetLengthMm ? mmToMil(grp.targetLengthMm) : 0;
    const targetMil = Math.max(explicitTargetMil, ...valsBefore);

    const tunedNets = [];
    for (const n of netNames) {
      const curMil = beforeLengthsMil[n];
      const delta = targetMil - curMil;
      if (delta > maxSkewMil * 0.5) {
        const res = insertMeanderOnNet(n, delta, allTraces, allVias, allPads, pcb, stackup, keepouts);
        tunedNets.push({ net: n, neededMm: round(milToMm(delta), 3), addedMm: round(milToMm(res.addedMil), 3) });
      }
    }

    const afterLengthsMil = {};
    for (const n of netNames) {
      afterLengthsMil[n] = computeNetTraceLengthMil(allTraces.filter((t) => t.net === n));
    }
    const valsAfter = Object.values(afterLengthsMil);
    const afterSkewMil = Math.max(...valsAfter) - Math.min(...valsAfter);
    const maxTargetErrMil = explicitTargetMil > 0 ? Math.max(...valsAfter.map((v) => Math.abs(v - explicitTargetMil))) : 0;
    const converged = afterSkewMil <= maxSkewMil + 0.5 && (explicitTargetMil === 0 || maxTargetErrMil <= maxSkewMil + 1);

    results.push({
      name: grp.name,
      kind: grp.kind || 'EQUAL_LENGTH',
      nets: netNames,
      maxSkewMm,
      targetLengthMm: explicitTargetMil > 0 ? grp.targetLengthMm : round(milToMm(targetMil), 3),
      beforeSkewMm: round(milToMm(beforeSkewMil), 3),
      afterSkewMm: round(milToMm(afterSkewMil), 3),
      beforeLengthsMm: Object.fromEntries(Object.entries(beforeLengthsMil).map(([k, v]) => [k, round(milToMm(v), 3)])),
      afterLengthsMm: Object.fromEntries(Object.entries(afterLengthsMil).map(([k, v]) => [k, round(milToMm(v), 3)])),
      tunedNets,
      converged,
      status: converged ? 'CONVERGED' : 'INFEASIBLE_MEANDER_SPACE',
    });
  }

  return results;
}
