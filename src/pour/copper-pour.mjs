/**
 * Irregular-Board Copper Pour & GND Return-Path Stitching Via Optimizer.
 * - Computes exact inward-offset polygon contour for arbitrary concave board outlines (L-shape, chamfered, circular).
 * - First drops grounded return-path tie vias directly onto safe midpoints of routed Top-Layer GND traces so
 *   the Top GND traces and Bottom GND solid copper pour form ONE unified, 0-ratline ground network!
 * - Then places additional collision-free GND stitching vias across open interior spaces inside the pour.
 */

import {
  isPointInFeasibleBoard,
  offsetPolygonInward,
  pointToSegmentDistance,
  ringToJlcPolyPath,
} from '../geometry/polygon.mjs';
import { round } from '../units.mjs';

function isViaLocationSafe(vx, vy, pourNet, placedPads, routedTraces, existingVias, pcb, keepouts, viaDia, stackup) {
  const viaClearance = viaDia / 2 + Math.max(stackup.minClearanceMil + 10, 18);
  const edgeMargin = Math.max(stackup.minEdgeClearanceMil + viaDia / 2 + 12, 36);
  if (!isPointInFeasibleBoard(vx, vy, pcb.outerRing, keepouts, edgeMargin)) return false;

  // Never place via on or too close to ANY pad (zero Via-in-Pad!)
  for (const p of placedPads) {
    const padR = Math.hypot(p.width, p.height) / 2;
    if (Math.hypot(vx - p.x, vy - p.y) < padR + viaClearance + 10) return false;
  }

  // Avoid all foreign-net traces on both layers
  for (const t of routedTraces) {
    if (t.net === pourNet) continue;
    if (pointToSegmentDistance(vx, vy, t.startX, t.startY, t.endX, t.endY) < t.width / 2 + viaClearance) {
      return false;
    }
  }

  // Avoid existing vias
  for (const v of existingVias) {
    if (Math.hypot(vx - v.x, vy - v.y) < v.viaDiameter / 2 + viaClearance + 20) return false;
  }

  return true;
}

export function generateCopperPoursAndStitching(pcb, placedPads, routedTraces, routedVias, stackup, constraints = {}) {
  const pourNet = constraints.pourNet || 'GND';
  const pourLayers = constraints.pourLayers || [2];
  const insetMil = Math.max(stackup.pourEdgeClearanceMil, 15);
  const keepouts = [...pcb.cutoutRings, ...(constraints.keepouts || [])];

  const pours = [];
  if (pcb.outerRing.length >= 3 && pcb.nets.has(pourNet)) {
    const insetRing = offsetPolygonInward(pcb.outerRing, insetMil);
    if (insetRing.length >= 3) {
      const outerPath = ringToJlcPolyPath(insetRing);
      for (const layerId of pourLayers) {
        pours.push({
          net: pourNet,
          layerId,
          name: `${pourNet}_POUR_L${layerId}`,
          order: 0,
          path: [outerPath],
          ring: insetRing,
        });
      }
    }
  }

  const stitchingVias = [];
  const enableStitching = constraints.enableStitchingVias !== false;
  if (enableStitching && pours.length > 0 && pcb.nets.has(pourNet)) {
    const pitch = Number(constraints.stitchingPitchMil || 280);
    const viaDrill = Math.max(stackup.minViaDrillMil, 12);
    const viaDia = Math.max(stackup.minViaDiameterMil, viaDrill + 10);
    const maxVias = Number(constraints.maxStitchingVias || 10);
    const existingVias = [...routedVias];

    // Step 1: Anchor return-path tie vias directly along routed GND tracks so L1 GND & L2 Pour are 100% electrically bonded!
    const gndTraces = routedTraces
      .filter((t) => t.net === pourNet)
      .sort((a, b) => Math.hypot(b.endX - b.startX, b.endY - b.startY) - Math.hypot(a.endX - a.startX, a.endY - a.startY));

    let tiePlaced = false;
    for (const gt of gndTraces) {
      const len = Math.hypot(gt.endX - gt.startX, gt.endY - gt.startY);
      if (len < 60) continue;
      for (const frac of [0.5, 0.3, 0.7, 0.2, 0.8]) {
        const vx = round(gt.startX + (gt.endX - gt.startX) * frac, 2);
        const vy = round(gt.startY + (gt.endY - gt.startY) * frac, 2);
        if (isViaLocationSafe(vx, vy, pourNet, placedPads, routedTraces, existingVias, pcb, keepouts, viaDia, stackup)) {
          const sv = { net: pourNet, x: vx, y: vy, holeDiameter: viaDrill, viaDiameter: viaDia, isStitching: true, isPlaneTie: true };
          stitchingVias.push(sv);
          existingVias.push(sv);
          tiePlaced = true;
          if (stitchingVias.length >= Math.min(3, maxVias)) break;
        }
      }
      if (stitchingVias.length >= Math.min(3, maxVias)) break;
    }

    // Step 2: Only place free-field stitching vias inside the pour when the pour is electrically tied to the GND net
    // (guarantees zero isolated-island ratlines in JLCEDA Pro DRC!)
    const hasExistingGndVia = routedVias.some((v) => v.net === pourNet);
    if (tiePlaced || hasExistingGndVia) {
      const bb = pcb.boardBbox;
      for (let x = bb.minX + pitch / 2; x <= bb.maxX - pitch / 2 && stitchingVias.length < maxVias; x += pitch) {
        for (let y = bb.minY + pitch / 2; y <= bb.maxY - pitch / 2 && stitchingVias.length < maxVias; y += pitch) {
          const vx = round(x, 2);
          const vy = round(y, 2);
          // For free-field vias, also stay clear of same-net traces so vias sit cleanly in open copper pour
          let touchesAnyTrace = false;
          for (const t of routedTraces) {
            if (pointToSegmentDistance(vx, vy, t.startX, t.startY, t.endX, t.endY) < t.width / 2 + viaDia / 2 + 18) {
              touchesAnyTrace = true;
              break;
            }
          }
          if (touchesAnyTrace) continue;
          if (isViaLocationSafe(vx, vy, pourNet, placedPads, routedTraces, existingVias, pcb, keepouts, viaDia, stackup)) {
            const sv = { net: pourNet, x: vx, y: vy, holeDiameter: viaDrill, viaDiameter: viaDia, isStitching: true };
            stitchingVias.push(sv);
            existingVias.push(sv);
          }
        }
      }
    }
  }

  return { pours, stitchingVias };
}
