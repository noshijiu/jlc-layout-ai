/**
 * 2D Irregular / Concave Polygon & PCB Computational Geometry Engine.
 * Supports arbitrary concave board outlines (L-shape, chamfered, circular), internal cutouts/keepouts,
 * signed edge clearance, inward polygon offsetting for copper pours, and exact OBB/segment collision checks.
 */

const EPS = 1e-6;

export function degToRad(deg) {
  return (deg * Math.PI) / 180;
}

export function transformFootprintPoint(lx, ly, cx, cy, angleDeg, isBottom) {
  const mx = isBottom ? -lx : lx;
  const my = ly;
  const rad = degToRad(angleDeg || 0);
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: cx + mx * cos - my * sin,
    y: cy + mx * sin + my * cos,
  };
}

export function obbToAabb(cx, cy, w, h, angleDeg = 0) {
  const rad = degToRad(angleDeg || 0);
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  const hw = (w * c + h * s) / 2;
  const hh = (w * s + h * c) / 2;
  return { minX: cx - hw, minY: cy - hh, maxX: cx + hw, maxY: cy + hh };
}

export function aabbIntersects(a, b, pad = 0) {
  return (
    a.minX - pad <= b.maxX &&
    a.maxX + pad >= b.minX &&
    a.minY - pad <= b.maxY &&
    a.maxY + pad >= b.minY
  );
}

export function pointToSegmentDistance(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < EPS) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function cross(ax, ay, bx, by) {
  return ax * by - ay * bx;
}

export function segmentsIntersect(x1, y1, x2, y2, x3, y3, x4, y4) {
  const d1 = cross(x4 - x3, y4 - y3, x1 - x3, y1 - y3);
  const d2 = cross(x4 - x3, y4 - y3, x2 - x3, y2 - y3);
  const d3 = cross(x2 - x1, y2 - y1, x3 - x1, y3 - y1);
  const d4 = cross(x2 - x1, y2 - y1, x4 - x1, y4 - y1);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  const onSeg = (ax, ay, bx, by, px, py) =>
    Math.min(ax, bx) - EPS <= px &&
    px <= Math.max(ax, bx) + EPS &&
    Math.min(ay, by) - EPS <= py &&
    py <= Math.max(ay, by) + EPS;
  if (Math.abs(d1) < EPS && onSeg(x3, y3, x4, y4, x1, y1)) return true;
  if (Math.abs(d2) < EPS && onSeg(x3, y3, x4, y4, x2, y2)) return true;
  if (Math.abs(d3) < EPS && onSeg(x1, y1, x2, y2, x3, y3)) return true;
  if (Math.abs(d4) < EPS && onSeg(x1, y1, x2, y2, x4, y4)) return true;
  return false;
}

export function segmentToSegmentDistance(x1, y1, x2, y2, x3, y3, x4, y4) {
  if (segmentsIntersect(x1, y1, x2, y2, x3, y3, x4, y4)) return 0;
  return Math.min(
    pointToSegmentDistance(x1, y1, x3, y3, x4, y4),
    pointToSegmentDistance(x2, y2, x3, y3, x4, y4),
    pointToSegmentDistance(x3, y3, x1, y1, x2, y2),
    pointToSegmentDistance(x4, y4, x1, y1, x2, y2),
  );
}

/**
 * Parse JLCEDA POLY path into an ordered polygon vertex ring [[x, y], ...] (without duplicating closing vertex).
 */
export function parsePolyPathToRing(path) {
  if (!Array.isArray(path) || path.length === 0) return [];
  if (path[0] === 'CIRCLE' && path.length >= 4) {
    const [, cx, cy, r] = path;
    const ring = [];
    const n = 32;
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n;
      ring.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    return ring;
  }

  const pts = [];
  let i = 0;
  while (i < path.length) {
    const tok = path[i];
    if (typeof tok === 'number' && typeof path[i + 1] === 'number') {
      pts.push([tok, path[i + 1]]);
      i += 2;
    } else if (tok === 'L' || tok === 'M') {
      i += 1;
    } else if (tok === 'ARC' || tok === 'CARC') {
      if (typeof path[i + 2] === 'number' && typeof path[i + 3] === 'number') {
        pts.push([path[i + 2], path[i + 3]]);
        i += 4;
      } else {
        i += 1;
      }
    } else {
      i += 1;
    }
  }
  // Remove duplicated closing vertex if equal to first
  if (pts.length >= 2) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-3) {
      pts.pop();
    }
  }
  return pts;
}

export function polygonSignedArea(ring) {
  let area = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % n];
    area += x1 * y2 - x2 * y1;
  }
  return area / 2;
}

export function polygonArea(ring) {
  return Math.abs(polygonSignedArea(ring));
}

export function polygonBbox(ring) {
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

export function ringToSegments(ring) {
  const segs = [];
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % n];
    if (Math.hypot(x2 - x1, y2 - y1) > EPS) {
      segs.push([x1, y1, x2, y2]);
    }
  }
  return segs;
}

/**
 * Ray-casting Point-in-Polygon test (supports arbitrary concave & irregular polygons).
 */
export function pointInPolygon(px, py, ring) {
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Minimum Euclidean distance from point (px, py) to polygon boundary.
 */
export function pointToPolygonEdgeDistance(px, py, ring) {
  let best = Infinity;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % n];
    const d = pointToSegmentDistance(px, py, x1, y1, x2, y2);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Check if a point (px, py) lies inside the outer irregular board polygon AND outside all internal cutouts/keepouts,
 * while maintaining at least `margin` distance from every outer edge and cutout boundary.
 */
export function isPointInFeasibleBoard(px, py, outerRing, cutoutRings = [], margin = 0) {
  if (!outerRing || outerRing.length < 3) return true;
  if (!pointInPolygon(px, py, outerRing)) return false;
  if (margin > 0 && pointToPolygonEdgeDistance(px, py, outerRing) < margin - 1e-4) return false;
  for (const hole of cutoutRings) {
    if (hole.length < 3) continue;
    if (pointInPolygon(px, py, hole)) return false;
    if (margin > 0 && pointToPolygonEdgeDistance(px, py, hole) < margin - 1e-4) return false;
  }
  return true;
}

/**
 * Check if an axis-aligned rectangle (e.g. component courtyard / pad bbox) fits completely inside
 * the irregular board polygon without intersecting outer edges or cutouts.
 */
export function isBoxInFeasibleBoard(box, outerRing, cutoutRings = [], margin = 0) {
  const corners = [
    [box.minX, box.minY],
    [box.maxX, box.minY],
    [box.maxX, box.maxY],
    [box.minX, box.maxY],
    [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2],
  ];
  for (const [cx, cy] of corners) {
    if (!isPointInFeasibleBoard(cx, cy, outerRing, cutoutRings, margin)) return false;
  }
  // Ensure none of the 4 box edges cross any concave outer edge or cutout edge (critical for L-shaped boards!)
  const boxEdges = [
    [box.minX, box.minY, box.maxX, box.minY],
    [box.maxX, box.minY, box.maxX, box.maxY],
    [box.maxX, box.maxY, box.minX, box.maxY],
    [box.minX, box.maxY, box.minX, box.minY],
  ];
  const allRings = [outerRing, ...cutoutRings];
  for (const ring of allRings) {
    const segs = ringToSegments(ring);
    for (const [bx1, by1, bx2, by2] of boxEdges) {
      for (const [ex1, ey1, ex2, ey2] of segs) {
        if (segmentToSegmentDistance(bx1, by1, bx2, by2, ex1, ey1, ex2, ey2) < margin - 1e-4) {
          return false;
        }
      }
    }
  }
  return true;
}

/**
 * Compute inward offset polygon for an arbitrary (possibly concave) simple polygon using edge-normal intersection.
 * Returns clockwise-oriented ring matching JLCEDA Pro TPcbPour outer-contour convention.
 */
export function offsetPolygonInward(ring, inset) {
  if (!ring || ring.length < 3) return [];
  // Normalize to CCW first so inward normal is (-dy, dx) / len
  const signed = polygonSignedArea(ring);
  const ccw = signed < 0 ? [...ring].reverse() : [...ring];
  const n = ccw.length;

  const offsetLines = [];
  for (let i = 0; i < n; i++) {
    const [x1, y1] = ccw[i];
    const [x2, y2] = ccw[(i + 1) % n];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < EPS) continue;
    const nx = -dy / len;
    const ny = dx / len;
    offsetLines.push({
      p1: [x1 + nx * inset, y1 + ny * inset],
      p2: [x2 + nx * inset, y2 + ny * inset],
      dx,
      dy,
    });
  }

  const out = [];
  const m = offsetLines.length;
  for (let i = 0; i < m; i++) {
    const l1 = offsetLines[(i - 1 + m) % m];
    const l2 = offsetLines[i];
    const det = cross(l1.dx, l1.dy, l2.dx, l2.dy);
    if (Math.abs(det) < 1e-6) {
      out.push(l2.p1);
    } else {
      const rx = l2.p1[0] - l1.p1[0];
      const ry = l2.p1[1] - l1.p1[1];
      const t = cross(rx, ry, l2.dx, l2.dy) / det;
      out.push([
        Math.round((l1.p1[0] + t * l1.dx) * 100) / 100,
        Math.round((l1.p1[1] + t * l1.dy) * 100) / 100,
      ]);
    }
  }
  // Return CW order for JLCEDA POUR outer ring convention
  return out.reverse();
}

export function ringToJlcPolyPath(ring) {
  if (!ring || ring.length < 3) return [];
  const path = [ring[0][0], ring[0][1], 'L'];
  for (let i = 1; i < ring.length; i++) {
    path.push(ring[i][0], ring[i][1]);
  }
  path.push(ring[0][0], ring[0][1]);
  return path;
}
