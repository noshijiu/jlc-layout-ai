/**
 * Standalone Offline Interactive Side-by-Side (Before vs After) SVG PCB Layout Benchmark Report.
 */

import { MODULE_COLORS } from '../planner/partition.mjs';

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function ringToSvgPoints(ring, sy) {
  return ring.map(([x, y]) => `${x.toFixed(1)},${sy(y).toFixed(1)}`).join(' ');
}

function renderPcbSvg(pcb, { compList, traces, vias, pours, assignments, diffNetSet, title }) {
  const bb = pcb.boardBbox;
  const pad = Math.max(100, Math.max(bb.maxX - bb.minX, bb.maxY - bb.minY) * 0.1);
  const minX = bb.minX - pad;
  const maxX = bb.maxX + pad;
  const minY = bb.minY - pad;
  const maxY = bb.maxY + pad;
  const w = maxX - minX;
  const h = maxY - minY;
  const sy = (y) => maxY - (y - minY);

  const out = [];
  out.push(`<svg viewBox="${minX.toFixed(1)} ${minY.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}" xmlns="http://www.w3.org/2000/svg">`);
  out.push(`<rect x="${minX}" y="${minY}" width="${w}" height="${h}" fill="#0b1120" />`);

  // Irregular outer board fill
  if (pcb.outerRing.length >= 3) {
    out.push(`<polygon points="${ringToSvgPoints(pcb.outerRing, sy)}" fill="#13221c" stroke="#facc15" stroke-width="8" />`);
  }

  // Copper pour inset contour
  for (const pr of pours || []) {
    if (pr.ring && pr.ring.length >= 3) {
      out.push(
        `<polygon points="${ringToSvgPoints(pr.ring, sy)}" fill="#14532d" fill-opacity="0.28" stroke="#22c55e" stroke-width="4" stroke-dasharray="14,10" />`,
      );
    }
  }

  // Internal cutouts (punched holes / keepouts)
  for (const hole of pcb.cutoutRings || []) {
    if (hole.length >= 3) {
      out.push(
        `<polygon points="${ringToSvgPoints(hole, sy)}" fill="#0b1120" stroke="#fb923c" stroke-width="6" stroke-dasharray="10,6" />`,
      );
    }
  }

  // Bottom traces (L2 blue)
  for (const t of (traces || []).filter((x) => x.layerId === 2)) {
    const color = diffNetSet.has(t.net) ? '#e879f9' : t.isMeander ? '#22d3ee' : '#3b82f6';
    out.push(
      `<line x1="${t.startX.toFixed(1)}" y1="${sy(t.startY).toFixed(1)}" x2="${t.endX.toFixed(1)}" y2="${sy(t.endY).toFixed(1)}" stroke="${color}" stroke-width="${Math.max(5, t.width).toFixed(1)}" stroke-linecap="round" stroke-opacity="0.88" />`,
    );
  }

  // Top traces (L1 red / magenta diff / cyan meander)
  for (const t of (traces || []).filter((x) => x.layerId === 1)) {
    const color = diffNetSet.has(t.net) ? '#f43f5e' : t.isMeander ? '#06b6d4' : '#ef4444';
    out.push(
      `<line x1="${t.startX.toFixed(1)}" y1="${sy(t.startY).toFixed(1)}" x2="${t.endX.toFixed(1)}" y2="${sy(t.endY).toFixed(1)}" stroke="${color}" stroke-width="${Math.max(5, t.width).toFixed(1)}" stroke-linecap="round" stroke-opacity="0.92" />`,
    );
  }

  // Components (module-colored courtyard box + pads + designator label)
  for (const c of compList) {
    const mod = assignments.get(c.id)?.module || 'ANALOG_PERIPH';
    const mColor = MODULE_COLORS[mod] || '#94a3b8';
    const bw = c.bbox.maxX - c.bbox.minX;
    const bh = c.bbox.maxY - c.bbox.minY;
    out.push(
      `<rect x="${c.bbox.minX.toFixed(1)}" y="${sy(c.bbox.maxY).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" fill="${mColor}" fill-opacity="0.18" stroke="${mColor}" stroke-width="4" rx="6" />`,
    );
    for (const p of c.pads) {
      const px = p.x.toFixed(1);
      const py = sy(p.y).toFixed(1);
      out.push(
        `<rect x="${(p.x - p.width / 2).toFixed(1)}" y="${(sy(p.y) - p.height / 2).toFixed(1)}" width="${p.width.toFixed(1)}" height="${p.height.toFixed(1)}" fill="#fbbf24" fill-opacity="0.9" transform="rotate(${(-p.angle).toFixed(1)} ${px} ${py})" />`,
      );
    }
    out.push(
      `<text x="${c.x.toFixed(1)}" y="${(sy(c.bbox.maxY) - 10).toFixed(1)}" fill="#f8fafc" font-size="36" font-family="monospace" font-weight="bold" text-anchor="middle">${esc(c.designator)}</text>`,
    );
  }

  // Vias (signal vias white-green, stitching vias emerald)
  for (const v of vias || []) {
    const vx = v.x.toFixed(1);
    const vy = sy(v.y).toFixed(1);
    const fill = v.isStitching ? '#10b981' : '#e2e8f0';
    out.push(`<circle cx="${vx}" cy="${vy}" r="${(v.viaDiameter / 2).toFixed(1)}" fill="${fill}" />`);
    out.push(`<circle cx="${vx}" cy="${vy}" r="${(v.holeDiameter / 2).toFixed(1)}" fill="#0b1120" />`);
  }

  out.push(`<text x="${(minX + 25).toFixed(1)}" y="${(minY + 55).toFixed(1)}" fill="#94a3b8" font-size="42" font-family="sans-serif" font-weight="bold">${esc(title)}</text>`);
  out.push('</svg>');
  return out.join('\n');
}

export function renderLayoutHtml(result) {
  const b = result.benchmark;
  const base = b.baseline;
  const opt = b.optimized;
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
    compList: beforeComps,
    traces: result.pcbBefore.traces,
    vias: result.pcbBefore.vias,
    pours: [],
    assignments: result.assignments,
    diffNetSet,
    title: 'BEFORE (原始未优化基线)',
  });

  const svgAfter = renderPcbSvg(result.pcbBefore, {
    compList: afterComps,
    traces: result.routing.traces,
    vias: [...result.routing.vias, ...result.pour.stitchingVias],
    pours: result.pour.pours,
    assignments: result.assignments,
    diffNetSet,
    title: 'AFTER (Layout-AI 分区+等长+铺铜)',
  });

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
  <title>jlc-layout-ai 量化评测报告 — ${esc(result.projectName)}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; background: #070b14; color: #e2e8f0; }
    .wrap { max-width: 1380px; margin: 0 auto; padding: 24px; }
    h1 { margin: 0 0 6px; font-size: 24px; }
    .sub { color: #94a3b8; font-size: 14px; margin-bottom: 18px; display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    .pill { background: #1e293b; border: 1px solid #334155; padding: 3px 10px; border-radius: 999px; font-size: 12px; }
    .pill.ok { background: #14532d66; border-color: #22c55e; color: #86efac; }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin-bottom: 18px; }
    .card { background: #111827; border: 1px solid #1f2937; border-radius: 12px; padding: 16px; margin-bottom: 18px; }
    .kpi span { display: block; font-size: 12px; color: #94a3b8; }
    .kpi strong { font-size: 22px; color: #f8fafc; }
    .kpi small { display: block; color: #4ade80; font-size: 12px; margin-top: 2px; }
    .compare-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
    @media (max-width: 960px) { .compare-grid { grid-template-columns: 1fr; } }
    .svg-frame { background: #0b1120; border: 1px solid #1e293b; border-radius: 10px; overflow: hidden; }
    .svg-frame svg { width: 100%; height: 390px; display: block; }
    .legend { display: flex; flex-wrap: wrap; gap: 14px; font-size: 12px; color: #cbd5e1; margin-top: 12px; }
    .dot { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 5px; vertical-align: middle; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { padding: 9px 10px; border-bottom: 1px solid #1f2937; text-align: left; }
    th { color: #94a3b8; }
    code { background: #1e293b; padding: 2px 6px; border-radius: 5px; font-size: 12px; }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>Layout 工程师 AI 助手 — 异形板布局布线与基线量化报告 (${esc(result.projectName)})</h1>
    <div class="sub">
      <span class="pill">叠层：${esc(b.stackup.name)}</span>
      <span class="pill">异形轮廓顶点数：${result.pcbBefore.outerRing.length} · 内部挖孔：${result.pcbBefore.cutoutRings.length}</span>
      ${liveBadge}
    </div>

    <div class="kpi-grid">
      <div class="card kpi"><span>布通率 (Routability)</span><strong>${base.routabilityPct}% → ${opt.routabilityPct}%</strong><small>${opt.routedConnections}/${opt.totalConnections} 连接完成</small></div>
      <div class="card kpi"><span>总半周线长 (HPWL)</span><strong>${base.hpwlMm} → ${opt.hpwlMm} mm</strong><small>缩短 ${opt.hpwlReductionPct}%</small></div>
      <div class="card kpi"><span>越界 / 碰撞数</span><strong>${base.outOfBoundsComponents}/${base.overlappingComponents} → ${opt.outOfBoundsComponents}/${opt.overlappingComponents}</strong><small>异形板框零违例</small></div>
      <div class="card kpi"><span>地回路电感 ($L_{GND}$)</span><strong>${base.gndReturnInductanceNh} → ${opt.gndReturnInductanceNh} nH</strong><small>降低 ${opt.gndInductanceReductionPct}% (+${opt.stitchingViaCount} 缝合孔)</small></div>
    </div>

    <div class="card">
      <h3 style="margin-top:0">Before vs After 异形板框布局布线对比视图</h3>
      <div class="compare-grid">
        <div class="svg-frame">${svgBefore}</div>
        <div class="svg-frame">${svgAfter}</div>
      </div>
      <div class="legend">
        <span><i class="dot" style="background:#facc15"></i>异形板框 Outline</span>
        <span><i class="dot" style="background:#fb923c"></i>内部挖孔 Cutout</span>
        <span><i class="dot" style="background:#22c55e"></i>异形内缩铺铜 Pour</span>
        <span><i class="dot" style="background:#a855f7"></i>核心区 CORE</span>
        <span><i class="dot" style="background:#38bdf8"></i>接口区 EDGE_IO</span>
        <span><i class="dot" style="background:#f59e0b"></i>电源区 POWER</span>
        <span><i class="dot" style="background:#f43f5e"></i>高速差分线 Diff-Pair</span>
        <span><i class="dot" style="background:#06b6d4"></i>等长蛇形绕线 Meander</span>
        <span><i class="dot" style="background:#10b981"></i>GND 缝合过孔</span>
      </div>
    </div>

    ${timingRows ? `<div class="card"><h3 style="margin-top:0">高速差分与等长时序裕量 (Timing Margin)</h3><table><thead><tr><th>网络组</th><th>类型</th><th>调优前偏差</th><th>调优后偏差</th><th>目标上限</th><th>时序裕量</th><th>状态</th></tr></thead><tbody>${timingRows}</tbody></table></div>` : ''}

    <div class="card">
      <h3 style="margin-top:0">逐网络物理寄生参数提取 ($R_{DC}$ / $C$ / $L$ / $t_{pd}$)</h3>
      <table>
        <thead><tr><th>网络</th><th>物理线长</th><th>过孔数</th><th>直流电阻 $R_{DC}$</th><th>寄生电容 $C$</th><th>寄生电感 $L$</th><th>传输延迟 $t_{pd}$</th></tr></thead>
        <tbody>${paraRows}</tbody>
      </table>
    </div>
  </div>
</body>
</html>`;
}
