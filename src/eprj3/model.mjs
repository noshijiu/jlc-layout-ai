/**
 * High-level PCB Layout Model built from parsed .epcb2 stream.
 * Separates outer irregular board polygon from internal cutouts (by area),
 * resolves footprint-local pads into PCB global coordinates, and builds the electrical netlist.
 */

import {
  obbToAabb,
  parsePolyPathToRing,
  polygonArea,
  polygonBbox,
  transformFootprintPoint,
} from '../geometry/polygon.mjs';

const OUTLINE_LAYER_ID = 11;

export function computeComponentPads(comp, fp, padNetMap) {
  const isBottom = comp.layerId === 2;
  const pads = [];
  if (!fp) return pads;
  for (const padRec of fp.pads) {
    const pb = padRec.body;
    const pos = transformFootprintPoint(pb.centerX || 0, pb.centerY || 0, comp.x, comp.y, comp.angle, isBottom);
    const def = pb.defaultPad || {};
    const hole = pb.hole || {};
    let padLayer = pb.layerId;
    if (padLayer === 1 && isBottom) padLayer = 2;
    else if (padLayer === 2 && isBottom) padLayer = 1;
    const w = Number(def.width || 0);
    const h = Number(def.height || 0);
    const holeDia = Number(hole.width || hole.height || 0);
    const totalAngle = (comp.angle + Number(pb.padAngle || 0) + Number(pb.relativeAngle || 0)) % 360;
    const net = padNetMap.get(`${comp.id}::${pb.num}`) ?? pb.netName ?? '';
    pads.push({
      id: `${comp.id}:${pb.num}`,
      compId: comp.id,
      designator: comp.designator,
      num: String(pb.num),
      net,
      layerId: padLayer,
      isThruHole: padLayer === 12 || holeDia > 0,
      x: pos.x,
      y: pos.y,
      width: w,
      height: h,
      shape: def.padType || 'RECT',
      angle: totalAngle,
      holeDiameter: holeDia,
      aabb: obbToAabb(pos.x, pos.y, w, h, totalAngle),
    });
  }
  return pads;
}

export function computeComponentBbox(pads, fallbackX = 0, fallbackY = 0) {
  if (!pads || pads.length === 0) {
    return { minX: fallbackX - 30, minY: fallbackY - 30, maxX: fallbackX + 30, maxY: fallbackY + 30 };
  }
  return {
    minX: Math.min(...pads.map((p) => p.aabb.minX)),
    minY: Math.min(...pads.map((p) => p.aabb.minY)),
    maxX: Math.max(...pads.map((p) => p.aabb.maxX)),
    maxY: Math.max(...pads.map((p) => p.aabb.maxY)),
  };
}

export function buildLayoutPcbModel(stream) {
  const pcbDoc = stream.documents.find((d) => d.docType === 'PCB');
  if (!pcbDoc) return null;

  const footprintsByUuid = new Map();
  for (const doc of stream.documents) {
    if (doc.docType === 'FOOTPRINT') {
      const meta = doc.liveRecords.find((r) => r.header.type === 'META');
      const pads = doc.liveRecords.filter((r) => r.header.type === 'PAD');
      footprintsByUuid.set(doc.uuid, { uuid: doc.uuid, title: meta?.body?.title || doc.uuid, pads });
    }
  }

  const metaRec = pcbDoc.liveRecords.find((r) => r.header.type === 'META');
  const title = metaRec?.body?.title || 'PCB';

  const padNetMap = new Map();
  for (const rec of pcbDoc.liveRecords) {
    if (rec.header.type === 'PAD_NET') {
      try {
        const parsed = JSON.parse(rec.header.id);
        if (Array.isArray(parsed) && parsed.length >= 3) {
          padNetMap.set(`${parsed[1]}::${parsed[2]}`, rec.body.padNet || '');
        }
      } catch {
        // ignore
      }
    }
  }

  const attrsByParent = new Map();
  for (const rec of pcbDoc.liveRecords) {
    if (rec.header.type === 'ATTR') {
      const pid = rec.body.parentId || '';
      if (!attrsByParent.has(pid)) attrsByParent.set(pid, []);
      attrsByParent.get(pid).push(rec);
    }
  }

  // Board outline polygons: collect Layer 11 POLY rings + stitch any closed Layer 11 LINE loops!
  const outlineRings = [];
  const outlineLines = [];
  for (const rec of pcbDoc.liveRecords) {
    if (rec.header.type === 'POLY' && rec.body.layerId === OUTLINE_LAYER_ID) {
      const ring = parsePolyPathToRing(rec.body.path);
      if (ring.length >= 3) {
        outlineRings.push({ id: rec.header.id, ring, area: polygonArea(ring) });
      }
    } else if (rec.header.type === 'LINE' && rec.body.layerId === OUTLINE_LAYER_ID) {
      outlineLines.push([
        Number(rec.body.startX),
        Number(rec.body.startY),
        Number(rec.body.endX),
        Number(rec.body.endY),
      ]);
    }
  }

  // Stitch separate Layer-11 LINE segments into closed polygon rings (common in hand-drawn boards!)
  if (outlineLines.length >= 3) {
    const used = new Uint8Array(outlineLines.length);
    const closeEnough = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 2.0;
    for (let i = 0; i < outlineLines.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      const ring = [
        [outlineLines[i][0], outlineLines[i][1]],
        [outlineLines[i][2], outlineLines[i][3]],
      ];
      let extended = true;
      while (extended) {
        extended = false;
        const tail = ring[ring.length - 1];
        if (ring.length >= 4 && closeEnough(tail, ring[0])) {
          ring.pop();
          break;
        }
        for (let j = 0; j < outlineLines.length; j++) {
          if (used[j]) continue;
          const s = [outlineLines[j][0], outlineLines[j][1]];
          const e = [outlineLines[j][2], outlineLines[j][3]];
          if (closeEnough(tail, s)) {
            used[j] = 1;
            ring.push(e);
            extended = true;
            break;
          } else if (closeEnough(tail, e)) {
            used[j] = 1;
            ring.push(s);
            extended = true;
            break;
          }
        }
      }
      if (ring.length >= 3 && polygonArea(ring) > 100) {
        outlineRings.push({ id: `stitched_line_ring_${i}`, ring, area: polygonArea(ring) });
      }
    }
  }

  outlineRings.sort((a, b) => b.area - a.area);
  const outerRing = outlineRings.length > 0 ? outlineRings[0].ring : [];
  const cutoutRings = outlineRings.slice(1).map((r) => r.ring);
  const boardBbox = outerRing.length >= 3 ? polygonBbox(outerRing) : { minX: 0, minY: 0, maxX: 2000, maxY: 1500 };

  // Components & Pads
  const components = [];
  const pads = [];
  for (const rec of pcbDoc.liveRecords) {
    if (rec.header.type !== 'COMPONENT') continue;
    const compId = rec.header.id;
    const compAttrs = attrsByParent.get(compId) || [];
    const attrMap = {};
    let designatorRec = null;
    for (const a of compAttrs) {
      attrMap[a.body.key] = a.body.value;
      if (a.body.key === 'Designator') designatorRec = a;
    }

    const designator = String(attrMap.Designator || compId);
    const fpUuid = attrMap.Footprint || '';
    const fp = footprintsByUuid.get(fpUuid) || null;
    const comp = {
      id: compId,
      record: rec,
      designatorRec,
      designator,
      value: String(attrMap.Value || attrMap.Name || ''),
      footprintUuid: fpUuid,
      footprintName: fp?.title || '',
      layerId: rec.body.layerId || 1,
      x: Number(rec.body.x || 0),
      y: Number(rec.body.y || 0),
      angle: Number(rec.body.angle || 0),
      locked: Boolean(rec.body.locked),
      fp,
      attrs: attrMap,
      pads: [],
      bbox: null,
      courtyardSize: null,
    };
    comp.pads = computeComponentPads(comp, fp, padNetMap);
    comp.bbox = computeComponentBbox(comp.pads, comp.x, comp.y);
    comp.courtyardSize = {
      width: comp.bbox.maxX - comp.bbox.minX,
      height: comp.bbox.maxY - comp.bbox.minY,
    };
    components.push(comp);
    pads.push(...comp.pads);
  }

  // Build Netlist: netName -> array of pad objects
  const nets = new Map();
  for (const p of pads) {
    if (!p.net) continue;
    if (!nets.has(p.net)) nets.set(p.net, []);
    nets.get(p.net).push(p);
  }

  // Existing traces, vias, pours
  const traces = pcbDoc.liveRecords
    .filter((r) => r.header.type === 'LINE' && (r.body.layerId === 1 || r.body.layerId === 2))
    .map((rec) => ({
      id: rec.header.id,
      record: rec,
      layerId: rec.body.layerId,
      net: rec.body.netName || '',
      startX: Number(rec.body.startX),
      startY: Number(rec.body.startY),
      endX: Number(rec.body.endX),
      endY: Number(rec.body.endY),
      width: Number(rec.body.width),
    }));

  const vias = pcbDoc.liveRecords
    .filter((r) => r.header.type === 'VIA')
    .map((rec) => ({
      id: rec.header.id,
      record: rec,
      net: rec.body.netName || '',
      x: Number(rec.body.centerX),
      y: Number(rec.body.centerY),
      holeDiameter: Number(rec.body.holeDiameter),
      viaDiameter: Number(rec.body.viaDiameter),
    }));

  const pours = pcbDoc.liveRecords
    .filter((r) => r.header.type === 'POUR')
    .map((rec) => ({
      id: rec.header.id,
      record: rec,
      layerId: rec.body.layerId,
      net: rec.body.netName || '',
      name: rec.body.name || '',
      path: rec.body.path,
    }));

  return {
    filePath: stream.filePath,
    stream,
    pcbDoc,
    title,
    editVersion: pcbDoc.editVersion,
    outerRing,
    cutoutRings,
    boardBbox,
    boardAreaMil2: outerRing.length >= 3 ? polygonArea(outerRing) - cutoutRings.reduce((s, r) => s + polygonArea(r), 0) : 0,
    components,
    pads,
    nets,
    padNetMap,
    traces,
    vias,
    pours,
    footprintsByUuid,
  };
}
