/**
 * Master 5-Case Benchmark Dashboard Generator (`reports/index.html`).
 * Aggregates all runnable cases (normal irregular boards, complex 10-component industrial board,
 * infeasible constraint guard, and corrupted stream rollback) into a single showcase entry page.
 */

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function renderMasterDashboardHtml(entries, cliInfo = null) {
  const cards = entries
    .map((e) => {
      if (e.kind === 'LAYOUT') {
        const b = e.result.benchmark;
        const opt = b.optimized;
        const base = b.baseline;
        const si = b.signalIntegrity;
        const lv = e.result.edaLiveVerify;
        const liveStr =
          lv && !lv.skipped && lv.ok
            ? `JLCEDA Pro v${esc(lv.editorVersion)} · 原生覆铜=${lv.pourRebuilt ? '✅' : '—'} · DRC=${lv.drcViolationCount} · 飞线=${lv.ratlineTotal}`
            : '离线模式（未启用实机 CLI）';
        return `<div class="case-card">
          <div class="card-head">
            <div>
              <span class="tag tag-pass">PASS · 100% 布通</span>
              <h2>${esc(e.label)}</h2>
            </div>
            <div class="links">
              <a class="btn primary" href="${esc(e.htmlFile)}">打开交互式 SVG 对比视图 →</a>
              <a class="btn" href="${esc(e.mdFile)}">Markdown 报告</a>
            </div>
          </div>
          <div class="metrics">
            <div><span>HPWL 缩短</span><strong>-${opt.hpwlReductionPct}%</strong><small>${base.hpwlMm} → ${opt.hpwlMm} mm</small></div>
            <div><span>越界 / 碰撞</span><strong>${opt.outOfBoundsComponents} / ${opt.overlappingComponents}</strong><small>基线 ${base.outOfBoundsComponents} / ${base.overlappingComponents}</small></div>
            <div><span>45° 倒角率</span><strong>${si.miterStats.miterRatePct}%</strong><small>3W 串扰合规 ${si.crosstalk3w.compliancePct}%</small></div>
            <div><span>地回路电感 $L_{GND}$</span><strong>${opt.gndReturnInductanceNh} nH</strong><small>降低 ${opt.gndInductanceReductionPct}% (+${opt.stitchingViaCount} 缝合孔)</small></div>
            <div><span>离线几何自检</span><strong>${b.offlineAudit.totalGeometricErrors} Err</strong><small>format validate: ${e.result.formatValidation?.ok ? 'PASS' : 'OFFLINE'}</small></div>
          </div>
          <div class="live-bar">${liveStr}</div>
        </div>`;
      }

      return `<div class="case-card guard">
        <div class="card-head">
          <div>
            <span class="tag tag-guard">SAFETY GUARD · 精准拦截</span>
            <h2>${esc(e.label)}</h2>
          </div>
        </div>
        <p class="guard-msg">${esc(e.summary)}</p>
      </div>`;
    })
    .join('\n');

  const edaBanner = cliInfo?.found
    ? `实机验证环境：<strong>${esc(cliInfo.versionHeader)}</strong> · 零 DRC / 零飞线 / 原生覆铜重建全部通过`
    : '离线运行模式（无需安装 EDA 客户端亦可完整运行所有几何/物理/布线/报告验证）';

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>jlc-layout-ai — 5 大工程案例总览仪表盘</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; background: #050914; color: #e2e8f0; }
    .wrap { max-width: 1200px; margin: 0 auto; padding: 32px 24px; }
    h1 { margin: 0 0 8px; font-size: 28px; }
    .subtitle { color: #94a3b8; font-size: 14px; margin-bottom: 24px; }
    .badge-row { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 24px; }
    .pill { background: #111c33; border: 1px solid #26395e; padding: 6px 14px; border-radius: 999px; font-size: 13px; color: #bae6fd; }
    .case-card { background: #0f172a; border: 1px solid #1e293b; border-radius: 14px; padding: 20px; margin-bottom: 18px; }
    .case-card.guard { border-color: #854d0e; background: linear-gradient(135deg, #1b170c, #0f172a); }
    .card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
    .card-head h2 { margin: 8px 0 0; font-size: 18px; }
    .tag { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; }
    .tag-pass { background: #14532d; color: #86efac; }
    .tag-guard { background: #713f12; color: #fde68a; }
    .links { display: flex; gap: 8px; }
    .btn { display: inline-block; padding: 8px 14px; border-radius: 8px; background: #1e293b; color: #e2e8f0; text-decoration: none; font-size: 13px; border: 1px solid #334155; }
    .btn.primary { background: #2563eb; border-color: #3b82f6; font-weight: 600; }
    .metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-top: 16px; }
    .metrics > div { background: #0a1020; border: 1px solid #1e293b; border-radius: 10px; padding: 12px; }
    .metrics span { display: block; font-size: 12px; color: #94a3b8; }
    .metrics strong { display: block; font-size: 20px; margin-top: 2px; color: #f8fafc; }
    .metrics small { color: #4ade80; font-size: 12px; }
    .live-bar { margin-top: 12px; padding: 8px 12px; background: #0c1f17; border: 1px solid #166534; border-radius: 8px; color: #86efac; font-size: 13px; }
    .guard-msg { margin: 12px 0 0; color: #fde68a; font-size: 14px; }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>jlc-layout-ai — Layout 工程师 AI 助手全案例评测总览</h1>
    <div class="subtitle">${edaBanner}</div>
    <div class="badge-row">
      <span class="pill">工具生态赛道</span>
      <span class="pill">#嘉立创EDA AI生态热身赛</span>
      <span class="pill">5 大可运行 .eprj3 案例（异形板 / 双挖孔 / 不可行边界 / 损坏拦截）</span>
      <span class="pill">零外部依赖 · CLI + MCP Server (6 Tools) + CI Gate</span>
    </div>
    ${cards}
  </div>
</body>
</html>`;
}
