/**
 * Standalone Offline Interactive Pro HTML/SVG Side-by-Side (Before vs After) PCB Viewer.
 * Features:
 * - Mouse-wheel Zoom & Drag Pan on both Before and After SVGs + Reset View button
 * - Live Layer Visibility Toggles (L1 Top, L2 Bottom, Copper Pour, Module Zones, Stitching Vias)
 * - Rich hover tooltips on traces, pads, and vias
 * - Complete SI/PI/DFM benchmark dashboard (Routability, HPWL, Zdiff Coupling, 45° Miter %, 3W Crosstalk, IR-Drop, Live 0-DRC)
 */

import { MODULE_COLORS } from '../planner/partition.mjs';
import { milToMm, round } from '../units.mjs';

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function ringToSvgPoints(ring, sy) {
  return ring.map(([x, y]) => `${x.toFixed(1)},${sy(y).toFixed(1)}`).join(' ');
}

function renderPcbSvg(pcb, { svgId, compList, traces, vias, pours, assignments, diffNetSet, title }) {
  const bb = pcb.boardBbox;
  const pad = Math.max(120, Math.max(bb.maxX - bb.minX, bb.maxY - bb.minY) * 0.1);
  const minX = bb.minX - pad;
  const maxX = bb.maxX + pad;
  const minY = bb.minY - pad;
  const maxY = bb.maxY + pad;
  const w = maxX - minX;
  const h = maxY - minY;
  const sy = (y) => maxY - (y - minY);

  const out = [];
  out.push(
    `<svg id="${svgId}" class="pcb-svg" data-vb="${minX.toFixed(1)} ${minY.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}" viewBox="${minX.toFixed(1)} ${minY.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}" xmlns="http://www.w3.org/2000/svg">`,
  );
  out.push(`<rect x="${minX}" y="${minY}" width="${w}" height="${h}" fill="#0a0f1d" />`);

  // Irregular board outer substrate
  if (pcb.outerRing.length >= 3) {
    out.push(`<polygon points="${ringToSvgPoints(pcb.outerRing, sy)}" fill="#12241d" stroke="#facc15" stroke-width="8" />`);
  }

  // Layer: Copper Pour
  out.push('<g class="layer-pour">');
  for (const pr of pours || []) {
    if (pr.ring && pr.ring.length >= 3) {
      out.push(
        `<polygon points="${ringToSvgPoints(pr.ring, sy)}" fill="#166534" fill-opacity="0.30" stroke="#22c55e" stroke-width="4" stroke-dasharray="14,10"><title>异形铺铜 ${esc(pr.name)} (Net: ${esc(pr.net)}, L${pr.layerId})</title></polygon>`,
      );
    }
  }
  out.push('</g>');

  // Internal Cutouts
  for (const hole of pcb.cutoutRings || []) {
    if (hole.length >= 3) {
      out.push(
        `<polygon points="${ringToSvgPoints(hole, sy)}" fill="#0a0f1d" stroke="#fb923c" stroke-width="6" stroke-dasharray="10,6"><title>内部挖孔 / 禁布区 Cutout</title></polygon>`,
      );
    }
  }

  // Layer: L2 Bottom Copper Traces
  out.push('<g class="layer-l2">');
  for (const t of (traces || []).filter((x) => x.layerId === 2)) {
    const color = diffNetSet.has(t.net) ? '#e879f9' : t.isMeander ? '#22d3ee' : '#3b82f6';
    const lenMm = round(milToMm(Math.hypot(t.endX - t.startX, t.endY - t.startY)), 2);
    out.push(
      `<line x1="${t.startX.toFixed(1)}" y1="${sy(t.startY).toFixed(1)}" x2="${t.endX.toFixed(1)}" y2="${sy(t.endY).toFixed(1)}" stroke="${color}" stroke-width="${Math.max(5, t.width).toFixed(1)}" stroke-linecap="round" stroke-opacity="0.88"><title>L2 | Net: ${esc(t.net)} | W=${t.width}mil | L=${lenMm}mm${t.isMeander ? ' [Meander]' : ''}${t.isMiter ? ' [45° Miter]' : ''}</title></line>`,
    );
  }
  out.push('</g>');

  // Layer: L1 Top Copper Traces
  out.push('<g class="layer-l1">');
  for (const t of (traces || []).filter((x) => x.layerId === 1)) {
    const color = t.isDiffCoupled ? '#f43f5e' : diffNetSet.has(t.net) ? '#fb7185' : t.isMeander ? '#06b6d4' : '#ef4444';
    const lenMm = round(milToMm(Math.hypot(t.endX - t.startX, t.endY - t.startY)), 2);
    out.push(
      `<line x1="${t.startX.toFixed(1)}" y1="${sy(t.startY).toFixed(1)}" x2="${t.endX.toFixed(1)}" y2="${sy(t.endY).toFixed(1)}" stroke="${color}" stroke-width="${Math.max(5, t.width).toFixed(1)}" stroke-linecap="round" stroke-opacity="0.93"><title>L1 | Net: ${esc(t.net)} | W=${t.width}mil | L=${lenMm}mm${t.isDiffCoupled ? ' [Coupled Diff-Pair]' : ''}${t.isMeander ? ' [Meander]' : ''}${t.isMiter ? ' [45° Miter]' : ''}</title></line>`,
    );
  }
  out.push('</g>');

  // Layer: Module Zones & Components
  out.push('<g class="layer-zones">');
  for (const c of compList) {
    const mod = assignments.get(c.id)?.module || 'ANALOG_PERIPH';
    const mColor = MODULE_COLORS[mod] || '#94a3b8';
    const bw = c.bbox.maxX - c.bbox.minX;
    const bh = c.bbox.maxY - c.bbox.minY;
    out.push(
      `<rect x="${c.bbox.minX.toFixed(1)}" y="${sy(c.bbox.maxY).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" fill="${mColor}" fill-opacity="0.18" stroke="${mColor}" stroke-width="4" rx="6"><title>${esc(c.designator)} | 模块: ${mod} | (${c.x}, ${c.y}) mil</title></rect>`,
    );
  }
  out.push('</g>');

  // Pads & Designators (always visible)
  out.push('<g class="layer-pads">');
  for (const c of compList) {
    for (const p of c.pads) {
      const px = p.x.toFixed(1);
      const py = sy(p.y).toFixed(1);
      out.push(
        `<rect x="${(p.x - p.width / 2).toFixed(1)}" y="${(sy(p.y) - p.height / 2).toFixed(1)}" width="${p.width.toFixed(1)}" height="${p.height.toFixed(1)}" fill="#fbbf24" fill-opacity="0.92" transform="rotate(${(-p.angle).toFixed(1)} ${px} ${py})"><title>${esc(c.designator)}.${esc(p.num)} | Net: ${esc(p.net)}</title></rect>`,
      );
    }
    out.push(
      `<text x="${c.x.toFixed(1)}" y="${(sy(c.bbox.maxY) - 10).toFixed(1)}" fill="#f8fafc" font-size="36" font-family="monospace" font-weight="bold" text-anchor="middle">${esc(c.designator)}</text>`,
    );
  }
  out.push('</g>');

  // Vias
  out.push('<g class="layer-vias">');
  for (const v of vias || []) {
    const vx = v.x.toFixed(1);
    const vy = sy(v.y).toFixed(1);
    const cls = v.isStitching ? 'via-stitch' : 'via-sig';
    const fill = v.isStitching ? '#10b981' : '#e2e8f0';
    out.push(
      `<g class="${cls}"><circle cx="${vx}" cy="${vy}" r="${(v.viaDiameter / 2).toFixed(1)}" fill="${fill}" /><circle cx="${vx}" cy="${vy}" r="${(v.holeDiameter / 2).toFixed(1)}" fill="#0a0f1d" /><title>${v.isStitching ? 'GND 缝合过孔' : '信号过孔'} | Net: ${esc(v.net)} | ${v.holeDiameter}/${v.viaDiameter}mil</title></g>`,
    );
  }
  out.push('</g>');

  out.push(`<text x="${(minX + 25).toFixed(1)}" y="${(minY + 55).toFixed(1)}" fill="#94a3b8" font-size="42" font-family="sans-serif" font-weight="bold">${esc(title)}</text>`);
  out.push('</svg>');
  return out.join('\n');
}

export function renderLayoutHtml(result) {
  const b = result.benchmark;
  const base = b.baseline;
  const opt = b.optimized;
  const si = b.signalIntegrity;
  const pi = b.powerIntegrity;
  const audit = b.offlineAudit;
  const diffNetSet = new Set();
  for (const dp of result.constraints.differentialPairs || []) {
    diffNetSet.add(dp.pos);
    diffNetSet.add(dp.neg);
  }

  const beforeComps = result.pcbBefore.components.map((c) => ({
    id: c.id,
    designator: c.designator,
    x: c.x,
    y: c.y,
    pads: c.pads,
    bbox: c.bbox,
  }));
  const afterComps = result.placement.componentUpdates.map((u) => ({
    id: u.component.id,
    designator: u.designator,
    x: u.x,
    y: u.y,
    pads: u.pads,
    bbox: u.bbox,
  }));

  const svgBefore = renderPcbSvg(result.pcbBefore, {
    svgId: 'svg-before',
    compList: beforeComps,
    traces: result.pcbBefore.traces,
    vias: result.pcbBefore.vias,
    pours: [],
    assignments: result.assignments,
    diffNetSet,
    title: 'BEFORE (原始未优化基线)',
  });

  const svgAfter = renderPcbSvg(result.pcbBefore, {
    svgId: 'svg-after',
    compList: afterComps,
    traces: result.routing.traces,
    vias: [...result.routing.vias, ...result.pour.stitchingVias],
    pours: result.pour.pours,
    assignments: result.assignments,
    diffNetSet,
    title: 'AFTER (Layout-AI 分区+耦合差分+45°+等长+铺铜)',
  });

  const diffRows = si.differentialPairs
    .map(
      (dp) => `<tr>
        <td><code>${esc(dp.name)}</code></td>
        <td><code>${esc(dp.pos)}</code> / <code>${esc(dp.neg)}</code></td>
        <td>${dp.targetZdiffOhm} Ω</td>
        <td>${dp.widthMm}mm / ${dp.spacingMm}mm</td>
        <td><strong>${dp.achievedZdiffOhm} Ω</strong></td>
        <td><code>${esc(dp.routingMode)}</code></td>
        <td style="color:${dp.coupledParallel ? '#4ade80' : '#fbbf24'}"><strong>${dp.coupledRatioPct}%</strong></td>
      </tr>`,
    )
    .join('\n');

  const timingRows = b.timingSummary
    .map(
      (t) => `<tr>
        <td><code>${esc(t.name)}</code></td>
        <td>${esc(t.kind)}</td>
        <td>${t.beforeSkewMm}mm (${t.beforeSkewPs}ps)</td>
        <td><strong>${t.afterSkewMm}mm (${t.afterSkewPs}ps)</strong></td>
        <td>≤ ${t.maxSkewMm}mm</td>
        <td style="color:${t.converged ? '#4ade80' : '#fbbf24'}">${t.timingMarginPs >= 0 ? '+' : ''}${t.timingMarginPs}ps (${t.timingMarginPct}%)</td>
        <td>${t.converged ? '✅ 收敛' : '🛡️ 受限'}</td>
      </tr>`,
    )
    .join('\n');

  const irRows = pi.rails
    .map(
      (r) => `<tr><td><code>${esc(r.net)}</code></td><td>${r.loadCurrentMa} mA</td><td>${r.effectiveRdcMohm} mΩ</td><td><strong>${r.irDropMv} mV</strong></td></tr>`,
    )
    .join('\n');

  const paraRows = Object.entries(b.parasiticsSummary.perNet)
    .map(
      ([net, p]) => `<tr>
        <td><code>${esc(net)}</code></td>
        <td>${p.lengthMm} mm</td>
        <td>${p.viaCount}</td>
        <td>${p.rDcMohm} mΩ</td>
        <td>${p.cTotalPf} pF</td>
        <td>${p.lTotalNh} nH</td>
        <td>${p.delayPs} ps</td>
      </tr>`,
    )
    .join('\n');

  const liveBadge =
    result.edaLiveVerify && !result.edaLiveVerify.skipped
      ? `<span class="pill ok">JLCEDA Pro v${esc(result.edaLiveVerify.editorVersion)} · 实机 DRC=${result.edaLiveVerify.drcViolationCount} · 飞线=${result.edaLiveVerify.ratlineTotal} · 原生覆铜=${result.edaLiveVerify.pourRebuilt ? '已重建' : '否'}</span>`
      : '';

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>jlc-layout-ai 专业量化报告 — ${esc(result.projectName)}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; background: #060a14; color: #e2e8f0; }
    .wrap { max-width: 1420px; margin: 0 auto; padding: 24px; }
    h1 { margin: 0 0 8px; font-size: 24px; }
    .sub { color: #94a3b8; font-size: 13px; margin-bottom: 18px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .pill { background: #1e293b; border: 1px solid #334155; padding: 3px 10px; border-radius: 999px; font-size: 12px; }
    .pill.ok { background: #14532d66; border-color: #22c55e; color: #86efac; }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(185px, 1fr)); gap: 12px; margin-bottom: 18px; }
    .card { background: #111827; border: 1px solid #1f2937; border-radius: 12px; padding: 16px; margin-bottom: 18px; }
    .kpi span { display: block; font-size: 12px; color: #94a3b8; }
    .kpi strong { font-size: 21px; color: #f8fafc; }
    .kpi small { display: block; color: #4ade80; font-size: 12px; margin-top: 2px; }
    .toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 12px; }
    .toolbar button { background: #1e293b; color: #e2e8f0; border: 1px solid #334155; padding: 5px 11px; border-radius: 8px; cursor: pointer; font-size: 12px; }
    .toolbar button.active { background: #2563eb; border-color: #3b82f6; }
    .toolbar .sep { color: #475569; margin: 0 4px; }
    .compare-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
    @media (max-width: 960px) { .compare-grid { grid-template-columns: 1fr; } }
    .svg-frame { background: #0a0f1d; border: 1px solid #1e293b; border-radius: 10px; overflow: hidden; cursor: grab; }
    .svg-frame:active { cursor: grabbing; }
    .svg-frame svg { width: 100%; height: 420px; display: block; user-select: none; }
    .legend { display: flex; flex-wrap: wrap; gap: 14px; font-size: 12px; color: #cbd5e1; margin-top: 12px; }
    .dot { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 5px; vertical-align: middle; }
    .two-col { display: grid; grid-template-columns: 1.4fr 1fr; gap: 16px; }
    @media (max-width: 960px) { .two-col { grid-template-columns: 1fr; } }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { padding: 8px 10px; border-bottom: 1px solid #1f2937; text-align: left; }
    th { color: #94a3b8; }
    code { background: #1e293b; padding: 2px 6px; border-radius: 5px; font-size: 12px; }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>Layout 工程师 AI 助手 — 异形板布局布线与 SI/PI 基线评测 (${esc(result.projectName)})</h1>
    <div class="sub">
      <span class="pill">叠层：${esc(b.stackup.name)}</span>
      <span class="pill">异形顶点：${result.pcbBefore.outerRing.length} · 内部挖孔：${result.pcbBefore.cutoutRings.length}</span>
      <span class="pill ok">离线几何 DFM 自检：${audit.passed ? '0 Error' : `${audit.totalGeometricErrors} Errors`}</span>
      ${liveBadge}
    </div>

    <div class="kpi-grid">
      <div class="card kpi"><span>布通率 (Routability)</span><strong>${base.routabilityPct}% → ${opt.routabilityPct}%</strong><small>${opt.routedConnections}/${opt.totalConnections} 连接 · R&amp;R ${opt.ripupRoundsUsed} 轮</small></div>
      <div class="card kpi"><span>总半周线长 (HPWL)</span><strong>${base.hpwlMm} → ${opt.hpwlMm} mm</strong><small>缩短 ${opt.hpwlReductionPct}%</small></div>
      <div class="card kpi"><span>越界 / 碰撞数</span><strong>${base.outOfBoundsComponents}/${base.overlappingComponents} → ${opt.outOfBoundsComponents}/${opt.overlappingComponents}</strong><small>异形板框零违例</small></div>
      <div class="card kpi"><span>45° 高速倒角率</span><strong>${si.miterStats.miterRatePct}%</strong><small>${si.miterStats.miteredCorners}/${si.miterStats.totalCorners} 直角优化</small></div>
      <div class="card kpi"><span>3W 串扰合规率</span><strong>${si.crosstalk3w.compliancePct}%</strong><small>${si.crosstalk3w.hs3wViolations} 处高串扰风险</small></div>
      <div class="card kpi"><span>地回路电感 ($L_{GND}$)</span><strong>${base.gndReturnInductanceNh} → ${opt.gndReturnInductanceNh} nH</strong><small>降低 ${opt.gndInductanceReductionPct}% (+${opt.stitchingViaCount} 缝合孔)</small></div>
    </div>

    <div class="card">
      <h3 style="margin-top:0">Before vs After 交互式异形 PCB 对比视图（支持滚轮缩放 / 拖拽平移 / 悬停查看网络寄生）</h3>
      <div class="toolbar">
        <button class="active" onclick="toggleLayer('layer-l1', this)">顶层 L1</button>
        <button class="active" onclick="toggleLayer('layer-l2', this)">底层 L2</button>
        <button class="active" onclick="toggleLayer('layer-pour', this)">异形铺铜 Pour</button>
        <button class="active" onclick="toggleLayer('layer-zones', this)">模块分区</button>
        <button class="active" onclick="toggleLayer('via-stitch', this)">GND 缝合孔</button>
        <span class="sep">|</span>
        <button onclick="zoomAll(0.8)">放大 +</button>
        <button onclick="zoomAll(1.25)">缩小 -</button>
        <button onclick="resetAll()">重置视图</button>
      </div>
      <div class="compare-grid">
        <div class="svg-frame">${svgBefore}</div>
        <div class="svg-frame">${svgAfter}</div>
      </div>
      <div class="legend">
        <span><i class="dot" style="background:#facc15"></i>异形板框 Outline</span>
        <span><i class="dot" style="background:#fb923c"></i>内部挖孔 Cutout</span>
        <span><i class="dot" style="background:#22c55e"></i>异形内缩铺铜 Pour</span>
        <span><i class="dot" style="background:#a855f7"></i>CORE 主控区</span>
        <span><i class="dot" style="background:#38bdf8"></i>EDGE_IO 接口区</span>
        <span><i class="dot" style="background:#f59e0b"></i>POWER 电源区</span>
        <span><i class="dot" style="background:#f43f5e"></i>紧耦合差分线 Diff-Pair</span>
        <span><i class="dot" style="background:#06b6d4"></i>蛇形等长线 Meander</span>
        <span><i class="dot" style="background:#10b981"></i>GND 缝合过孔</span>
      </div>
    </div>

    ${diffRows ? `<div class="card"><h3 style="margin-top:0">高速差分对阻抗与耦合平行度 (Hammerstad-Jensen)</h3><table><thead><tr><th>差分对</th><th>网络</th><th>目标阻抗</th><th>求解线宽/间距</th><th>达成阻抗</th><th>布线模式</th><th>耦合平行率</th></tr></thead><tbody>${diffRows}</tbody></table></div>` : ''}

    <div class="two-col">
      ${timingRows ? `<div class="card"><h3 style="margin-top:0">高速等长绕线与时序裕量 (Timing Margin)</h3><table><thead><tr><th>组名</th><th>类型</th><th>调优前</th><th>调优后</th><th>约束</th><th>时序裕量</th><th>状态</th></tr></thead><tbody>${timingRows}</tbody></table></div>` : '<div class="card"></div>'}
      <div class="card"><h3 style="margin-top:0">电源完整性压降估算 (IR-Drop @ ${pi.loadCurrentMa}mA)</h3><table><thead><tr><th>电源轨</th><th>电流</th><th>等效 $R_{DC}$</th><th>IR-Drop</th></tr></thead><tbody>${irRows}</tbody></table></div>
    </div>

    <div class="card">
      <h3 style="margin-top:0">逐网络物理寄生参数提取 ($R_{DC}$ / $C$ / $L$ / $t_{pd}$)</h3>
      <table>
        <thead><tr><th>网络</th><th>物理线长</th><th>过孔数</th><th>直流电阻 $R_{DC}$</th><th>寄生电容 $C$</th><th>寄生电感 $L$</th><th>传输延迟 $t_{pd}$</th></tr></thead>
        <tbody>${paraRows}</tbody>
      </table>
    </div>
  </div>
  <script>
    function toggleLayer(cls, btn) {
      btn.classList.toggle('active');
      const show = btn.classList.contains('active');
      document.querySelectorAll('.' + cls).forEach(el => { el.style.display = show ? '' : 'none'; });
    }
    const svgs = Array.from(document.querySelectorAll('.pcb-svg'));
    function getVb(svg) { return svg.getAttribute('viewBox').split(' ').map(Number); }
    function setVb(svg, vb) { svg.setAttribute('viewBox', vb.map(v => v.toFixed(1)).join(' ')); }
    function zoomSvg(svg, factor, cxFrac = 0.5, cyFrac = 0.5) {
      const [x, y, w, h] = getVb(svg);
      const nw = w * factor, nh = h * factor;
      setVb(svg, [x + (w - nw) * cxFrac, y + (h - nh) * cyFrac, nw, nh]);
    }
    function zoomAll(factor) { svgs.forEach(s => zoomSvg(s, factor)); }
    function resetAll() { svgs.forEach(s => s.setAttribute('viewBox', s.dataset.vb)); }
    svgs.forEach(svg => {
      let dragging = false, sx = 0, sy = 0, svb = null;
      svg.addEventListener('wheel', e => {
        e.preventDefault();
        const r = svg.getBoundingClientRect();
        zoomSvg(svg, e.deltaY > 0 ? 1.15 : 0.87, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      }, { passive: false });
      svg.addEventListener('mousedown', e => { dragging = true; sx = e.clientX; sy = e.clientY; svb = getVb(svg); });
      window.addEventListener('mousemove', e => {
        if (!dragging || !svb) return;
        const r = svg.getBoundingClientRect();
        const dx = (e.clientX - sx) * (svb[2] / r.width);
        const dy = (e.clientY - sy) * (svb[3] / r.height);
        setVb(svg, [svb[0] - dx, svb[1] - dy, svb[2], svb[3]]);
      });
      window.addEventListener('mouseup', () => { dragging = false; });
    });
  </script>
</body>
</html>`;
}
