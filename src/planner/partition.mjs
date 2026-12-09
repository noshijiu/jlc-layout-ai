/**
 * Modular Functional Partitioner & Netlist Affinity Analyzer.
 * Classifies PCB components into functional domains (EDGE_IO, CORE, HIGH_SPEED, POWER, ANALOG_PERIPH)
 * and computes feasible zone anchors strictly inside arbitrary concave/irregular board polygons.
 */

import { isPointInFeasibleBoard } from '../geometry/polygon.mjs';

export const MODULE_COLORS = {
  EDGE_IO: '#38bdf8',
  CORE: '#a855f7',
  HIGH_SPEED: '#f43f5e',
  POWER: '#f59e0b',
  ANALOG_PERIPH: '#10b981',
};

const POWER_NET_RE = /^(VCC|VDD|VBUS|VIN|VBAT|3V3|5V|12V|1V8|GND|PGND|AGND)$/i;

export function classifyComponents(pcb, constraints = {}) {
  const explicitModules = constraints.modules || {};
  const lockedSet = new Set(constraints.lockedComponents || []);
  const hsNets = new Set();

  for (const dp of constraints.differentialPairs || []) {
    if (dp.pos) hsNets.add(dp.pos);
    if (dp.neg) hsNets.add(dp.neg);
  }
  for (const grp of constraints.equalLengthGroups || []) {
    for (const n of grp.nets || []) hsNets.add(n);
  }

  // Find largest pin-count IC as CORE candidate
  const sortedByPins = [...pcb.components].sort((a, b) => b.pads.length - a.pads.length);
  const primaryIc = sortedByPins.find((c) => /^U\d+$/i.test(c.designator) && c.pads.length >= 4) || null;

  const assignments = new Map();

  for (const comp of pcb.components) {
    const des = comp.designator;
    let mod = explicitModules[des] || null;
    const compNets = comp.pads.map((p) => p.net).filter(Boolean);
    const touchesHs = compNets.some((n) => hsNets.has(n));
    const powerOnly = compNets.length > 0 && compNets.every((n) => POWER_NET_RE.test(n));

    if (!mod) {
      if (comp.locked || lockedSet.has(des) || /^(USB|J|CON|P|CN)\d*$/i.test(des)) {
        mod = 'EDGE_IO';
      } else if (primaryIc && comp.id === primaryIc.id) {
        mod = 'CORE';
      } else if (touchesHs) {
        mod = 'HIGH_SPEED';
      } else if (powerOnly || /^(LDO|REG|PWR|U_PWR|FB|L\d+)/i.test(des) || /LDO|BUCK|TP4056|AMS1117/i.test(comp.value)) {
        mod = 'POWER';
      } else {
        mod = 'ANALOG_PERIPH';
      }
    }

    const isLocked = comp.locked || lockedSet.has(des) || mod === 'EDGE_IO';
    assignments.set(comp.id, {
      compId: comp.id,
      designator: des,
      module: mod,
      locked: isLocked,
      color: MODULE_COLORS[mod] || '#94a3b8',
    });
  }

  return assignments;
}

/**
 * Sample feasible interior anchor points strictly inside the irregular concave board polygon
 * (respecting cutouts and margin), then allocate distinct zone centroids for each functional module.
 */
export function allocateIrregularZones(pcb, assignments, stackup, constraints = {}) {
  const bb = pcb.boardBbox;
  const margin = Math.max(stackup.minEdgeClearanceMil + 60, 80);
  const step = 40;
  const keepouts = [...pcb.cutoutRings, ...(constraints.keepouts || [])];
  const feasiblePts = [];

  for (let x = bb.minX + margin; x <= bb.maxX - margin; x += step) {
    for (let y = bb.minY + margin; y <= bb.maxY - margin; y += step) {
      if (isPointInFeasibleBoard(x, y, pcb.outerRing, keepouts, margin)) {
        feasiblePts.push([x, y]);
      }
    }
  }

  // Fallback if board is tight: reduce margin slightly for anchor sampling
  if (feasiblePts.length === 0) {
    const tightMargin = stackup.minEdgeClearanceMil + 20;
    for (let x = bb.minX + tightMargin; x <= bb.maxX - tightMargin; x += 25) {
      for (let y = bb.minY + tightMargin; y <= bb.maxY - tightMargin; y += 25) {
        if (isPointInFeasibleBoard(x, y, pcb.outerRing, keepouts, tightMargin)) {
          feasiblePts.push([x, y]);
        }
      }
    }
  }

  if (feasiblePts.length === 0) {
    return { feasiblePointCount: 0, zones: {} };
  }

  // Compute global interior centroid (snapped to nearest feasible point so it's never inside a concave notch or cutout!)
  const avgX = feasiblePts.reduce((s, p) => s + p[0], 0) / feasiblePts.length;
  const avgY = feasiblePts.reduce((s, p) => s + p[1], 0) / feasiblePts.length;
  const pickNearest = (tx, ty) => {
    let best = feasiblePts[0];
    let bestD = Infinity;
    for (const p of feasiblePts) {
      const d = Math.hypot(p[0] - tx, p[1] - ty);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return { x: best[0], y: best[1] };
  };

  // Use locked EDGE_IO centroid as reference if available
  const lockedComps = pcb.components.filter((c) => assignments.get(c.id)?.locked);
  const edgeRef =
    lockedComps.length > 0
      ? {
          x: lockedComps.reduce((s, c) => s + c.x, 0) / lockedComps.length,
          y: lockedComps.reduce((s, c) => s + c.y, 0) / lockedComps.length,
        }
      : { x: bb.minX, y: (bb.minY + bb.maxY) / 2 };

  const coreAnchor = pickNearest(avgX, avgY);
  const hsAnchor = pickNearest((coreAnchor.x + edgeRef.x) / 2, (coreAnchor.y + edgeRef.y) / 2);
  const powerAnchor = pickNearest(edgeRef.x + (bb.maxX - bb.minX) * 0.25, bb.minY + (bb.maxY - bb.minY) * 0.22);
  const periphAnchor = pickNearest(bb.maxX - (bb.maxX - bb.minX) * 0.22, bb.maxY - (bb.maxY - bb.minY) * 0.25);

  const zones = {
    EDGE_IO: { anchor: edgeRef, color: MODULE_COLORS.EDGE_IO, label: '接口区 (EDGE_IO)' },
    CORE: { anchor: coreAnchor, color: MODULE_COLORS.CORE, label: '核心主控区 (CORE)' },
    HIGH_SPEED: { anchor: hsAnchor, color: MODULE_COLORS.HIGH_SPEED, label: '高速信号区 (HIGH_SPEED)' },
    POWER: { anchor: powerAnchor, color: MODULE_COLORS.POWER, label: '电源管理区 (POWER)' },
    ANALOG_PERIPH: { anchor: periphAnchor, color: MODULE_COLORS.ANALOG_PERIPH, label: '模拟/外设区 (ANALOG_PERIPH)' },
  };

  return { feasiblePointCount: feasiblePts.length, zones };
}
