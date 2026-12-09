/**
 * 2-Layer Obstacle-Aware A* Grid Router for Arbitrary Irregular Boards.
 * - Strictly honors concave outer outlines, internal cutouts/keepouts, and pad/via/trace clearances.
 * - Uses binary Min-Heap A* with layer-direction preference (L1 horizontal, L2 vertical) and via cost.
 * - Guarantees clean pad-center connection stubs so JLCEDA Pro reports 0 unrouted ratlines.
 */

import { isPointInFeasibleBoard, pointToSegmentDistance } from '../geometry/polygon.mjs';

class MinHeap {
  constructor() {
    this.data = [];
  }
  get size() {
    return this.data.length;
  }
  push(item) {
    this.data.push(item);
    let i = this.data.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.data[p].f <= this.data[i].f) break;
      [this.data[p], this.data[i]] = [this.data[i], this.data[p]];
      i = p;
    }
  }
  pop() {
    if (this.data.length === 0) return null;
    const top = this.data[0];
    const last = this.data.pop();
    if (this.data.length > 0) {
      this.data[0] = last;
      let i = 0;
      const n = this.data.length;
      while (true) {
        let best = i;
        const l = i * 2 + 1;
        const r = i * 2 + 2;
        if (l < n && this.data[l].f < this.data[best].f) best = l;
        if (r < n && this.data[r].f < this.data[best].f) best = r;
        if (best === i) break;
        [this.data[i], this.data[best]] = [this.data[best], this.data[i]];
        i = best;
      }
    }
    return top;
  }
}

export class RoutingGrid {
  constructor(pcb, pads, stackup, constraints = {}) {
    this.pcb = pcb;
    this.pads = pads;
    this.stackup = stackup;
    this.keepouts = [...pcb.cutoutRings, ...(constraints.keepouts || [])];
    this.step = Number(constraints.routingGridMil || 20);
    this.bb = pcb.boardBbox;
    this.minX = Math.floor(this.bb.minX / this.step) * this.step;
    this.minY = Math.floor(this.bb.minY / this.step) * this.step;
    this.cols = Math.ceil((this.bb.maxX - this.minX) / this.step) + 1;
    this.rows = Math.ceil((this.bb.maxY - this.minY) / this.step) + 1;
    this.edgeMargin = Math.max(stackup.minEdgeClearanceMil + 6, 18);

    // Precompute board feasibility mask (1 = inside irregular board & outside cutouts)
    this.boardMask = new Uint8Array(this.cols * this.rows);
    for (let gy = 0; gy < this.rows; gy++) {
      const y = this.toWorldY(gy);
      for (let gx = 0; gx < this.cols; gx++) {
        const x = this.toWorldX(gx);
        if (isPointInFeasibleBoard(x, y, pcb.outerRing, this.keepouts, this.edgeMargin)) {
          this.boardMask[gy * this.cols + gx] = 1;
        }
      }
    }

    // Track occupied copper cells per layer (layer 0 = L1 Top, layer 1 = L2 Bottom): stores netName or null
    this.occ = [new Array(this.cols * this.rows).fill(null), new Array(this.cols * this.rows).fill(null)];
    this.viaOcc = new Array(this.cols * this.rows).fill(null);

    // Pre-mark pad footprints as owned by their respective net (10mil clearance avoids false conflict between 60mil SOIC pins)
    this.padClearance = Math.max(stackup.minClearanceMil + 3, 10);
    this.padOwners = [new Array(this.cols * this.rows).fill(null), new Array(this.cols * this.rows).fill(null)];
    for (const p of pads) {
      const layers = p.layerId === 12 ? [0, 1] : p.layerId === 2 ? [1] : [0];
      const clear = Math.max(stackup.minClearanceMil + 4, 11);
      const gx0 = Math.max(0, Math.floor((p.aabb.minX - clear - this.minX) / this.step));
      const gx1 = Math.min(this.cols - 1, Math.ceil((p.aabb.maxX + clear - this.minX) / this.step));
      const gy0 = Math.max(0, Math.floor((p.aabb.minY - clear - this.minY) / this.step));
      const gy1 = Math.min(this.rows - 1, Math.ceil((p.aabb.maxY + clear - this.minY) / this.step));
      for (const l of layers) {
        for (let gy = gy0; gy <= gy1; gy++) {
          const wy = this.toWorldY(gy);
          if (wy < p.aabb.minY - clear || wy > p.aabb.maxY + clear) continue;
          for (let gx = gx0; gx <= gx1; gx++) {
            const wx = this.toWorldX(gx);
            if (wx < p.aabb.minX - clear || wx > p.aabb.maxX + clear) continue;
            const idx = gy * this.cols + gx;
            const owner = p.net || '__UNNETTED__';
            if (this.padOwners[l][idx] === null) {
              this.padOwners[l][idx] = owner;
            } else if (this.padOwners[l][idx] !== owner) {
              this.padOwners[l][idx] = '__CONFLICT__';
            }
          }
        }
      }
    }
  }

  toWorldX(gx) {
    return this.minX + gx * this.step;
  }
  toWorldY(gy) {
    return this.minY + gy * this.step;
  }
  toGridX(x) {
    return Math.max(0, Math.min(this.cols - 1, Math.round((x - this.minX) / this.step)));
  }
  toGridY(y) {
    return Math.max(0, Math.min(this.rows - 1, Math.round((y - this.minY) / this.step)));
  }

  isCellFree(gx, gy, layerIdx, netName) {
    if (gx < 0 || gy < 0 || gx >= this.cols || gy >= this.rows) return false;
    const idx = gy * this.cols + gx;
    if (!this.boardMask[idx]) return false;
    const occNet = this.occ[layerIdx][idx];
    if (occNet !== null && occNet !== netName) return false;
    const padNet = this.padOwners[layerIdx][idx];
    if (padNet !== null && padNet !== netName) return false;
    return true;
  }

  isViaSafe(gx, gy, netName) {
    if (!this.isCellFree(gx, gy, 0, netName) || !this.isCellFree(gx, gy, 1, netName)) return false;
    // Enforce hole-to-hole spacing against ALL existing vias (even same-net!) + no via-in-pad on SMD pads
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = gx + dx;
        const ny = gy + dy;
        if (nx < 0 || ny < 0 || nx >= this.cols || ny >= this.rows) continue;
        const idx = ny * this.cols + nx;
        const vOwner = this.viaOcc[idx];
        if (vOwner !== null) return false;
        // Prevent via-in-pad on SMD pads
        if (dx === 0 && dy === 0) {
          for (const p of this.pads) {
            if (!p.isThruHole) {
              const wx = this.toWorldX(gx);
              const wy = this.toWorldY(gy);
              if (wx >= p.aabb.minX - 16 && wx <= p.aabb.maxX + 16 && wy >= p.aabb.minY - 16 && wy <= p.aabb.maxY + 16) {
                return false;
              }
            }
          }
        }
      }
    }
    return true;
  }

  /**
   * Mark a routed segment & its clearance halo on the grid.
   */
  markSegment(x1, y1, x2, y2, layerId, netName, widthMil = 8) {
    const l = layerId === 2 ? 1 : 0;
    const halfClear = widthMil / 2 + this.stackup.minClearanceMil + 3;
    const gx0 = Math.max(0, Math.floor((Math.min(x1, x2) - halfClear - this.minX) / this.step));
    const gx1 = Math.min(this.cols - 1, Math.ceil((Math.max(x1, x2) + halfClear - this.minX) / this.step));
    const gy0 = Math.max(0, Math.floor((Math.min(y1, y2) - halfClear - this.minY) / this.step));
    const gy1 = Math.min(this.rows - 1, Math.ceil((Math.max(y1, y2) + halfClear - this.minY) / this.step));
    for (let gy = gy0; gy <= gy1; gy++) {
      const wy = this.toWorldY(gy);
      for (let gx = gx0; gx <= gx1; gx++) {
        const wx = this.toWorldX(gx);
        if (pointToSegmentDistance(wx, wy, x1, y1, x2, y2) <= halfClear) {
          const idx = gy * this.cols + gx;
          if (this.occ[l][idx] === null) this.occ[l][idx] = netName;
        }
      }
    }
  }

  markVia(x, y, netName, viaDiaMil) {
    const r = viaDiaMil / 2 + Math.max(this.stackup.minClearanceMil, 7.0) + 6;
    const gx0 = Math.max(0, Math.floor((x - r - this.minX) / this.step));
    const gx1 = Math.min(this.cols - 1, Math.ceil((x + r - this.minX) / this.step));
    const gy0 = Math.max(0, Math.floor((y - r - this.minY) / this.step));
    const gy1 = Math.min(this.rows - 1, Math.ceil((y + r - this.minY) / this.step));
    for (let gy = gy0; gy <= gy1; gy++) {
      const wy = this.toWorldY(gy);
      for (let gx = gx0; gx <= gx1; gx++) {
        const wx = this.toWorldX(gx);
        if (Math.hypot(wx - x, wy - y) <= r) {
          const idx = gy * this.cols + gx;
          if (this.occ[0][idx] === null) this.occ[0][idx] = netName;
          if (this.occ[1][idx] === null) this.occ[1][idx] = netName;
          if (this.viaOcc[idx] === null) this.viaOcc[idx] = netName;
        }
      }
    }
  }

  /**
   * Find closest legal grid entry node near a pad (within 3 cells).
   */
  findPadEntry(pad, netName) {
    const prefLayer = pad.layerId === 2 ? 1 : 0;
    const gx0 = this.toGridX(pad.x);
    const gy0 = this.toGridY(pad.y);
    if (this.isCellFree(gx0, gy0, prefLayer, netName)) return { gx: gx0, gy: gy0, layer: prefLayer };

    for (let r = 1; r <= 4; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const gx = gx0 + dx;
          const gy = gy0 + dy;
          if (this.isCellFree(gx, gy, prefLayer, netName)) return { gx, gy, layer: prefLayer };
        }
      }
    }
    // Fallback: pad center itself on preferred layer
    return { gx: gx0, gy: gy0, layer: prefLayer };
  }

  /**
   * Route a two-pad connection using 2-layer A* search.
   */
  routeTwoPads(padA, padB, netName, widthMil = 8, options = {}) {
    const start = this.findPadEntry(padA, netName);
    const goal = this.findPadEntry(padB, netName);
    const allowLayerChange = options.allowLayerChange !== false;
    const viaCost = options.viaCost ?? 14;
    const maxExpansions = options.maxExpansions ?? 45000;

    const totalNodes = 2 * this.cols * this.rows;
    const keyOf = (l, gx, gy) => (l * this.rows + gy) * this.cols + gx;
    const gScore = new Float32Array(totalNodes).fill(Infinity);
    const parent = new Int32Array(totalNodes).fill(-1);
    const closed = new Uint8Array(totalNodes);

    const startKey = keyOf(start.layer, start.gx, start.gy);
    const goalKey = keyOf(goal.layer, goal.gx, goal.gy);
    gScore[startKey] = 0;

    const heap = new MinHeap();
    const h = (gx, gy, l) => Math.abs(gx - goal.gx) + Math.abs(gy - goal.gy) + (l === goal.layer ? 0 : 2);
    heap.push({ key: startKey, gx: start.gx, gy: start.gy, l: start.layer, f: h(start.gx, start.gy, start.layer) });

    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    let expansions = 0;
    let found = false;

    while (heap.size > 0 && expansions < maxExpansions) {
      const cur = heap.pop();
      if (closed[cur.key]) continue;
      closed[cur.key] = 1;
      expansions++;

      if (cur.key === goalKey) {
        found = true;
        break;
      }

      const curG = gScore[cur.key];

      // 4 orthogonal moves on same layer
      for (const [dx, dy] of dirs) {
        const nx = cur.gx + dx;
        const ny = cur.gy + dy;
        const nKey = keyOf(cur.l, nx, ny);
        if (nx < 0 || ny < 0 || nx >= this.cols || ny >= this.rows || closed[nKey]) continue;
        if (nKey !== goalKey && !this.isCellFree(nx, ny, cur.l, netName)) continue;

        // Slight direction preference (L1 prefers horizontal, L2 prefers vertical) to minimize crossings
        const dirPenalty = (cur.l === 0 && dy !== 0) || (cur.l === 1 && dx !== 0) ? 0.15 : 0;
        const ng = curG + 1 + dirPenalty;
        if (ng < gScore[nKey]) {
          gScore[nKey] = ng;
          parent[nKey] = cur.key;
          heap.push({ key: nKey, gx: nx, gy: ny, l: cur.l, f: ng + h(nx, ny, cur.l) });
        }
      }

      // Layer change via (strictly enforce via safety so we never drop a via onto an SMD pad!)
      if (allowLayerChange) {
        const otherL = cur.l === 0 ? 1 : 0;
        const vKey = keyOf(otherL, cur.gx, cur.gy);
        if (!closed[vKey] && this.isViaSafe(cur.gx, cur.gy, netName)) {
          const ng = curG + viaCost;
          if (ng < gScore[vKey]) {
            gScore[vKey] = ng;
            parent[vKey] = cur.key;
            heap.push({ key: vKey, gx: cur.gx, gy: cur.gy, l: otherL, f: ng + h(cur.gx, cur.gy, otherL) });
          }
        }
      }
    }

    if (!found) {
      return { ok: false, traces: [], vias: [], reason: `网络 "${netName}" (${padA.designator}.${padA.num} -> ${padB.designator}.${padB.num}) A* 避障搜索无可行通路` };
    }

    // Reconstruct path
    const rawPath = [];
    let k = goalKey;
    while (k !== -1) {
      const l = Math.floor(k / (this.cols * this.rows));
      const rem = k % (this.cols * this.rows);
      const gy = Math.floor(rem / this.cols);
      const gx = rem % this.cols;
      rawPath.push({ l, gx, gy, x: this.toWorldX(gx), y: this.toWorldY(gy) });
      k = parent[k];
    }
    rawPath.reverse();

    const traces = [];
    const vias = [];
    const viaDrill = Math.max(this.stackup.minViaDrillMil, 12);
    const viaDia = Math.max(this.stackup.minViaDiameterMil, viaDrill + 10);

    // Connect padA exact center to first grid point
    const first = rawPath[0];
    if (Math.hypot(first.x - padA.x, first.y - padA.y) > 0.2) {
      traces.push({ net: netName, layerId: first.l === 1 ? 2 : 1, startX: padA.x, startY: padA.y, endX: first.x, endY: first.y, width: widthMil });
    }

    // Compress collinear grid steps into minimal segments & emit vias on layer switches
    let segStart = rawPath[0];
    let prev = rawPath[0];
    let curDx = 0;
    let curDy = 0;

    for (let i = 1; i < rawPath.length; i++) {
      const node = rawPath[i];
      if (node.l !== prev.l) {
        if (Math.hypot(prev.x - segStart.x, prev.y - segStart.y) > 0.2) {
          traces.push({ net: netName, layerId: prev.l === 1 ? 2 : 1, startX: segStart.x, startY: segStart.y, endX: prev.x, endY: prev.y, width: widthMil });
        }
        vias.push({ net: netName, x: node.x, y: node.y, holeDiameter: viaDrill, viaDiameter: viaDia });
        segStart = node;
        curDx = 0;
        curDy = 0;
      } else {
        const dx = Math.sign(node.gx - prev.gx);
        const dy = Math.sign(node.gy - prev.gy);
        if ((curDx !== 0 || curDy !== 0) && (dx !== curDx || dy !== curDy)) {
          traces.push({ net: netName, layerId: prev.l === 1 ? 2 : 1, startX: segStart.x, startY: segStart.y, endX: prev.x, endY: prev.y, width: widthMil });
          segStart = prev;
        }
        curDx = dx;
        curDy = dy;
      }
      prev = node;
    }

    if (Math.hypot(prev.x - segStart.x, prev.y - segStart.y) > 0.2) {
      traces.push({ net: netName, layerId: prev.l === 1 ? 2 : 1, startX: segStart.x, startY: segStart.y, endX: prev.x, endY: prev.y, width: widthMil });
    }

    // Connect last grid point to padB exact center
    if (Math.hypot(prev.x - padB.x, prev.y - padB.y) > 0.2) {
      traces.push({ net: netName, layerId: prev.l === 1 ? 2 : 1, startX: prev.x, startY: prev.y, endX: padB.x, endY: padB.y, width: widthMil });
    }

    // Mark occupied copper on grid
    for (const t of traces) this.markSegment(t.startX, t.startY, t.endX, t.endY, t.layerId, netName, widthMil);
    for (const v of vias) this.markVia(v.x, v.y, netName, viaDia);

    return { ok: true, traces, vias };
  }
}
