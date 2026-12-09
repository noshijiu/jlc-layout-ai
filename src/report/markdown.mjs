/**
 * Quantitative Baseline vs Layout-AI Markdown Benchmark Report Generator.
 */

export function renderLayoutMarkdown(result) {
  const b = result.benchmark;
  const base = b.baseline;
  const opt = b.optimized;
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
  lines.push(`| **布通率 (Routability)** | ${base.routabilityPct}% (${base.routedConnections}/${base.totalConnections}) | **${opt.routabilityPct}% (${opt.routedConnections}/${opt.totalConnections})** | ${opt.routabilityPct === 100 ? '✅ 100% 全布通' : '⚠️ 部分受限'} |`);
  lines.push(`| **器件越界 / 碰撞数** | 越界 ${base.outOfBoundsComponents} / 碰撞 ${base.overlappingComponents} | **越界 ${opt.outOfBoundsComponents} / 碰撞 ${opt.overlappingComponents}** | ${opt.outOfBoundsComponents === 0 && opt.overlappingComponents === 0 ? '✅ 零越界零碰撞' : '⚠️ 存在冲突'} |`);
  lines.push(`| **总半周线长 (HPWL)** | ${base.hpwlMm} mm | **${opt.hpwlMm} mm** | ${opt.hpwlReductionPct >= 0 ? `📉 缩短 ${opt.hpwlReductionPct}%` : `📈 ${opt.hpwlReductionPct}%`} |`);
  lines.push(`| **实际走线 / 过孔** | ${base.traceCount} 段 (${base.traceLengthMm}mm) / ${base.viaCount} 过孔 | **${opt.traceCount} 段 (${opt.traceLengthMm}mm) / ${opt.signalViaCount} 信号孔 + ${opt.stitchingViaCount} 缝合孔** | — |`);
  lines.push(`| **异形电源地铺铜** | ${base.pourCount} 块 | **${opt.pourCount} 块内缩异形铺铜** | ✅ 自动贴合异形板框 |`);
  lines.push(`| **地回路等效电感 ($L_{GND}$)** | ~${base.gndReturnInductanceNh} nH | **~${opt.gndReturnInductanceNh} nH** | 📉 降低 ${opt.gndInductanceReductionPct}% |`);

  if (result.formatValidation && !result.formatValidation.skipped) {
    lines.push(`| **\`lceda-pro format validate\`** | — | **${result.formatValidation.ok ? '✅ PASS (0 Error)' : '❌ FAIL'}** | 官方源码 Schema 核验 |`);
  }
  if (result.edaLiveVerify && !result.edaLiveVerify.skipped) {
    const lv = result.edaLiveVerify;
    lines.push(
      `| **嘉立创 EDA 实机无头复验** | — | **v${lv.editorVersion} · 实机 DRC=${lv.drcViolationCount} · 飞线=${lv.ratlineTotal} · 原生覆铜=${lv.pourRebuilt ? '已重建' : '未重建'}** | ${lv.drcViolationCount === 0 && lv.ratlineTotal === 0 ? '✅ 零 DRC 量产级交付' : '⚠️ 需复核'} |`,
    );
  }
  lines.push('');

  if (b.parasiticsSummary.differentialPairs.length > 0) {
    lines.push('## 2. 高速差分对阻抗求解 (Hammerstad-Jensen 叠层物理模型)');
    lines.push('');
    lines.push('| 差分对 | 正/负网络 | 目标阻抗 | 求解线宽 / 耦合间距 | 达成阻抗 ($Z_{diff}$) | 传播延迟 |');
    lines.push('| :--- | :--- | :---: | :---: | :---: | :---: |');
    for (const dp of b.parasiticsSummary.differentialPairs) {
      lines.push(
        `| \`${dp.name}\` | \`${dp.pos}\` / \`${dp.neg}\` | ${dp.targetZdiffOhm} Ω | ${dp.widthMm}mm (${dp.widthMil}mil) / ${dp.spacingMm}mm (${dp.spacingMil}mil) | **${dp.achievedZdiffOhm} Ω** | ${dp.delayPsPerMm} ps/mm |`,
      );
    }
    lines.push('');
  }

  if (b.timingSummary.length > 0) {
    lines.push('## 3. 高速等长绕线与时序裕量 (Timing Margin)');
    lines.push('');
    lines.push('| 组名 | 类型 | 绕线前偏差 | 绕线后偏差 | 约束上限 | 时序裕量 (Timing Margin) | 收敛状态 |');
    lines.push('| :--- | :--- | :---: | :---: | :---: | :---: | :---: |');
    for (const t of b.timingSummary) {
      lines.push(
        `| \`${t.name}\` | ${t.kind} | ${t.beforeSkewMm}mm (${t.beforeSkewPs}ps) | **${t.afterSkewMm}mm (${t.afterSkewPs}ps)** | ≤ ${t.maxSkewMm}mm (${t.budgetPs}ps) | **${t.timingMarginPs >= 0 ? '+' : ''}${t.timingMarginPs}ps (${t.timingMarginPct}%)** | ${t.converged ? '✅ 收敛达标' : '🛡️ 空间受限'} |`,
      );
    }
    lines.push('');
  }

  lines.push('## 4. 关键网络寄生参数提取 ($R_{DC}$ / $L$ / $C$ / $t_{pd}$)');
  lines.push('');
  lines.push('| 网络名 | 物理长度 (mm) | 过孔数 | 直流电阻 $R_{DC}$ (mΩ) | 寄生电容 $C$ (pF) | 寄生电感 $L$ (nH) | 传输延迟 $t_{pd}$ (ps) |');
  lines.push('| :--- | :---: | :---: | :---: | :---: | :---: | :---: |');
  for (const [net, p] of Object.entries(b.parasiticsSummary.perNet)) {
    lines.push(`| \`${net}\` | ${p.lengthMm} | ${p.viaCount} | ${p.rDcMohm} | ${p.cTotalPf} | ${p.lTotalNh} | ${p.delayPs} |`);
  }
  lines.push('');

  lines.push('## 5. 模块化分区布局清单');
  lines.push('');
  lines.push('| 位号 | 功能分区 | 锁定 | 原坐标 (mil) | 布局后坐标 & 角度 (mil / °) |');
  lines.push('| :--- | :--- | :---: | :---: | :---: |');
  for (const u of result.placement.componentUpdates) {
    lines.push(
      `| **${u.designator}** | \`${u.module}\` | ${u.locked ? '🔒 固定' : '自动优化'} | (${u.before.x}, ${u.before.y}) ${u.before.angle}° | **(${u.x}, ${u.y}) ${u.angle}°** |`,
    );
  }
  return lines.join('\n');
}
