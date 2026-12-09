/**
 * Irregular-Board Copper Pour & GND Return-Path Stitching Via Optimizer.
 * - Computes exact inward-offset polygon contour for arbitrary concave board outlines (L-shape, chamfered, circular).
 * - Places collision-free GND stitching vias in open interior spaces to lower return loop inductance & ground bounce.
 */

import {
  isPointInFeasibleBoard,
  offsetPolygonInward,
  pointToSegmentDistance,
  ringToJlcPolyPath,
} from '../geometry/polygon.mjs';
import { round } from '../units.mjs';

export function generateCopperPoursAndStitching(pcb, placedPads, routedTraces, routedVias, stackup, constraints = {}) {
  const pourNet = constraints.pourNet || 'GND';
  const pourLayers = constraints.pourLayers || [2]; // Default solid Bottom GND plane (L2)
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

  // Place collision-free GND stitching vias if enabled & pourNet exists
  const stitchingVias = [];
  const enableStitching = constraints.enableStitchingVias !== false;
  if (enableStitching && pcb.nets.has(pourNet) && pcb.outerRing.length >= 3) {
    const pitch = Number(constraints.stitchingPitchMil || 280);
    const viaDrill = Math.max(stackup.minViaDrillMil, 12);
    const viaDia = Math.max(stackup.minViaDiameterMil, viaDrill + 10);
    const viaClearance = viaDia / 2 + Math.max(stackup.minClearanceMil + 10, 18);
    const edgeMargin = Math.max(stackup.minEdgeClearanceMil + viaDia / 2 + 12, 36);
    const bb = pcb.boardBbox;
    const maxVias = Number(constraints.maxStitchingVias || 16);

    const existingVias = [...routedVias];

    for (let x = bb.minX + pitch / 2; x <= bb.maxX - pitch / 2 && stitchingVias.length < maxVias; x += pitch) {
      for (let y = bb.minY + pitch / 2; y <= bb.maxY - pitch / 2 && stitchingVias.length < maxVias; y += pitch) {
        const vx = round(x, 2);
        const vy = round(y, 2);
        if (!isPointInFeasibleBoard(vx, vy, pcb.outerRing, keepouts, edgeMargin)) continue;

        let safe = true;
        // Avoid all pads (especially SMD pads -> zero Via-in-Pad!)
        for (const p of placedPads) {
          const padR = Math.hypot(p.width, p.height) / 2;
          if (Math.hypot(vx - p.x, vy - p.y) < padR + viaClearance + 10) {
            safe = false;
            break;
          }
        }
        if (!safe) continue;

        // Avoid all traces on both layers
        for (const t of routedTraces) {
          if (pointToSegmentDistance(vx, vy, t.startX, t.startY, t.endX, t.endY) < t.width / 2 + viaClearance) {
            safe = false;
            break;
          }
        }
        if (!safe) continue;

        // Avoid existing vias
        for (const v of existingVias) {
          if (Math.hypot(vx - v.x, vy - v.y) < v.viaDiameter / 2 + viaClearance + 20) {
            safe = false;
            break;
          }
        }
        if (!safe) continue;

        const sv = {
          net: pourNet,
          x: vx,
          y: vy,
          holeDiameter: viaDrill,
          viaDiameter: viaDia,
          isStitching: true,
        };
        stitchingVias.push(sv);
        existingVias.push(sv);
      }
    }
  }

  return { pours, stitchingVias };
}
