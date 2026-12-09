/**
 * Quantitative Baseline vs Layout-AI Markdown Benchmark Report Generator v2.
 * Includes Differential Coupling Ratio, 45° Miter Rate, 3W Crosstalk, Power Rail IR-Drop, and Offline+Live Audit.
 */

export function renderLayoutMarkdown(result) {
  const b = result.benchmark;
  const base = b.baseline;
  const opt = b.optimized;
  const si = b.signalIntegrity;
  const pi = b.powerIntegrity;
  const audit = b.offlineAudit;
  const lines = [];

  lines.push(`# Layout 工程师 AI 助手量化评测报告 — ${result.projectName}`);
  lines.push('');
  lines.push(`> 叠层工艺：**${b.stackup.name}** (\`${b.stackup.id}\`, εr=${b.stackup.er}, H=${b.stackup.dielectricHeightMm}mm)  `);
  lines.push(`> 执行模式：${result.dryRun ? '演练预览 (Dry-Run)' : '端到端写回 `.epcb2` + 闭环复验'}`);
  lines.push('');

  lines.push('## 1. 对标工程基线核心指标量化对比 (Baseline vs Layout-AI)');
  lines.push('');
  lines.push('| 评测维度 | 原始工程基线 (Baseline) | Layout-AI 交付结果 | 改善 / 状态 |');
  lines.push('| :--- | :---: | :---: | :---: |');
  lines.push(`| **布通率 (Routability)** | ${base.routabilityPct}% (${base.routedConnections}/${base.totalConnections}) | **${opt.routabilityPct}% (${opt.routedConnections}/${opt.totalConnections})** | ${opt.routabilityPct === 100 ? '✅ 100% 全布通' : '⚠️ 部分受限'} (R&R 轮次=${opt.ripupRoundsUsed}) |`);
  lines.push(`| **器件越界 / 碰撞数** | 越界 ${base.outOfBoundsComponents} / 碰撞 ${base.overlappingComponents} | **越界 ${opt.outOfBoundsComponents} / 碰撞 ${opt.overlappingComponents}** | ${opt.outOfBoundsComponents === 0 && opt.overlappingComponents === 0 ? '✅ 零越界零碰撞' : '⚠️ 存在冲突'} |`);
  lines.push(`| **总半周线长 (HPWL)** | ${base.hpwlMm} mm | **${opt.hpwlMm} mm** | 📉 缩短 ${opt.hpwlReductionPct}% |`);
  lines.push(`| **45° 高速斜角倒角率** | 0% | **${si.miterStats.miterRatePct}% (${si.miterStats.miteredCorners}/${si.miterStats.totalCorners})** | ✅ 消除直角阻抗突变 |`);
  lines.push(`| **高速 3W 串扰合规率** | — | **${si.crosstalk3w.compliancePct}%** (${si.crosstalk3w.hs3wViolations} 处风险) | ${si.crosstalk3w.hs3wViolations === 0 ? '✅ 低串扰' : '⚠️ 需关注'} |`);
  lines.push(`| **异形电源地铺铜** | ${base.pourCount} 块 | **${opt.pourCount} 块内缩异形铺铜 + ${opt.stitchingViaCount} 缝合孔** | ✅ 贴合异形外框 |`);
  lines.push(`| **地回路等效电感 ($L_{GND}$)** | ~${base.gndReturnInductanceNh} nH | **~${opt.gndReturnInductanceNh} nH** | 📉 降低 ${opt.gndInductanceReductionPct}% |`);
  lines.push(`| **离线几何 DFM/DRC 自检** | — | **${audit.passed ? '✅ PASS (0 Error)' : `❌ ${audit.totalGeometricErrors} Errors`}** | 间距=${audit.clearanceViolations} · 板边=${audit.edgeViolations} · 过孔=${audit.viaViolations} |`);

  if (result.formatValidation && !result.formatValidation.skipped) {
    lines.push(`| **\`lceda-pro format validate\`** | — | **${result.formatValidation.ok ? '✅ PASS (0 Error)' : '❌ FAIL'}** | 官方源码 Schema 核验 |`);
  }
  if (result.edaLiveVerify && !result.edaLiveVerify.skipped) {
    const lv = result.edaLiveVerify;
    lines.push(
      `| **嘉立创 EDA 实机无头复验** | — | **v${lv.editorVersion} · 实机 DRC=${lv.drcViolationCount} · 飞线=${lv.ratlineTotal} · 原生覆铜=${lv.pourRebuilt ? '已重建' : '否'}** | ${lv.drcViolationCount === 0 && lv.ratlineTotal === 0 ? '✅ 零 DRC 量产级交付' : '⚠️ 需复核'} |`,
    );
  }
  lines.push('');

  if (si.differentialPairs.length > 0) {
    lines.push('## 2. 高速差分对阻抗与耦合度 (Hammerstad-Jensen 物理模型)');
    lines.push('');
    lines.push('| 差分对 | 正/负网络 | 目标阻抗 | 求解线宽 / 间距 | 达成阻抗 ($Z_{diff}$) | 布线模式 | 耦合平行率 |');
    lines.push('| :--- | :--- | :---: | :---: | :---: | :---: | :---: |');
    for (const dp of si.differentialPairs) {
      lines.push(
        `| \`${dp.name}\` | \`${dp.pos}\` / \`${dp.neg}\` | ${dp.targetZdiffOhm} Ω | ${dp.widthMm}mm / ${dp.spacingMm}mm | **${dp.achievedZdiffOhm} Ω** | \`${dp.routingMode}\` | **${dp.coupledRatioPct}%** |`,
      );
    }
    lines.push('');
  }

  if (b.timingSummary.length > 0) {
    lines.push('## 3. 高速等长绕线与时序裕量 (Timing Margin)');
    lines.push('');
    lines.push('| 组名 | 类型 | 绕线前偏差 | 绕线后偏差 | 约束上限 | 时序裕量 | 状态 |');
    lines.push('| :--- | :--- | :---: | :---: | :---: | :---: | :---: |');
    for (const t of b.timingSummary) {
      lines.push(
        `| \`${t.name}\` | ${t.kind} | ${t.beforeSkewMm}mm (${t.beforeSkewPs}ps) | **${t.afterSkewMm}mm (${t.afterSkewPs}ps)** | ≤ ${t.maxSkewMm}mm | **${t.timingMarginPs >= 0 ? '+' : ''}${t.timingMarginPs}ps (${t.timingMarginPct}%)** | ${t.converged ? '✅ 收敛' : '🛡️ 受限'} |`,
      );
    }
    lines.push('');
  }

  if (pi.rails.length > 0) {
    lines.push(`## 4. 电源完整性直流压降估算 (PI IR-Drop @ ${pi.loadCurrentMa} mA)`);
    lines.push('');
    lines.push('| 电源轨 | 负载电流 | 等效直流电阻 $R_{DC}$ | 压降 IR-Drop |');
    lines.push('| :--- | :---: | :---: | :---: |');
    for (const r of pi.rails) {
      lines.push(`| \`${r.net}\` | ${r.loadCurrentMa} mA | ${r.effectiveRdcMohm} mΩ | **${r.irDropMv} mV** |`);
    }
    lines.push('');
  }

  lines.push('## 5. 逐网络物理寄生参数提取 ($R_{DC}$ / $C$ / $L$ / $t_{pd}$)');
  lines.push('');
  lines.push('| 网络名 | 物理长度 (mm) | 过孔数 | $R_{DC}$ (mΩ) | $C$ (pF) | $L$ (nH) | $t_{pd}$ (ps) |');
  lines.push('| :--- | :---: | :---: | :---: | :---: | :---: | :---: |');
  for (const [net, p] of Object.entries(b.parasiticsSummary.perNet)) {
    lines.push(`| \`${net}\` | ${p.lengthMm} | ${p.viaCount} | ${p.rDcMohm} | ${p.cTotalPf} | ${p.lTotalNh} | ${p.delayPs} |`);
  }
  return lines.join('\n');
}
