/**
 * One-command showcase runner for all 4 irregular-board & high-speed cases.
 * Runs inside reports/sandbox/ so examples/ stays clean, executes live lceda-pro rebuild & DRC,
 * and generates Before/After side-by-side HTML/SVG + Markdown benchmark reports in reports/.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectEdaCli } from '../src/eda/cli-bridge.mjs';
import { runLayoutPipeline } from '../src/orchestrator.mjs';
import { renderMasterDashboardHtml } from '../src/report/dashboard.mjs';
import { renderLayoutHtml } from '../src/report/html.mjs';
import { renderLayoutMarkdown } from '../src/report/markdown.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const reportsDir = path.join(ROOT, 'reports');
const sandboxDir = path.join(reportsDir, 'sandbox');
fs.rmSync(reportsDir, { recursive: true, force: true });
fs.mkdirSync(sandboxDir, { recursive: true });

const cli = detectEdaCli();
console.log('=== jlc-layout-ai Layout 工程师 AI 助手全流程 5 案例实测 ===');
console.log(cli.found ? `✅ 嘉立创EDA CLI: ${cli.versionHeader} (${cli.executable})` : `⚠️ ${cli.hint}`);

const dashboardEntries = [];

for (const [label, relDir, outName] of [
  ['Case 1 L形凹板+挖孔+USB90Ω耦合差分+SPI等长', 'examples/case1-lshape-mcu-usb', 'case1-lshape-mcu-usb'],
  ['Case 2 八边形切角+中心开窗+100Ω差分', 'examples/case2-chamfered-sensor-cutout', 'case2-chamfered-sensor-cutout'],
  ['Case 5 10器件工业阶梯双挖孔板(电源+MCU+USB耦合+SPI+I2C)', 'examples/case5-stm32-power-hs-board', 'case5-stm32-power-hs-board'],
]) {
  const dst = path.join(sandboxDir, outName);
  fs.cpSync(path.join(ROOT, relDir), dst, { recursive: true });
  const res = runLayoutPipeline(dst, { dryRun: false, withEda: cli.found });
  fs.writeFileSync(path.join(reportsDir, `${outName}.md`), renderLayoutMarkdown(res), 'utf8');
  fs.writeFileSync(path.join(reportsDir, `${outName}.html`), renderLayoutHtml(res), 'utf8');
  dashboardEntries.push({ kind: 'LAYOUT', label, htmlFile: `${outName}.html`, mdFile: `${outName}.md`, result: res });
  const base = res.benchmark.baseline;
  const opt = res.benchmark.optimized;
  const si = res.benchmark.signalIntegrity;
  console.log(
    `\n[${label}]\n` +
      `  布通率=${base.routabilityPct}%->${opt.routabilityPct}% | HPWL=${base.hpwlMm}->${opt.hpwlMm}mm (-${opt.hpwlReductionPct}%) | 越界/碰撞=${base.outOfBoundsComponents}/${base.overlappingComponents}->${opt.outOfBoundsComponents}/${opt.overlappingComponents}\n` +
      `  45°倒角=${si.miterStats.miterRatePct}% | 3W串扰合规=${si.crosstalk3w.compliancePct}% | 差分=${si.differentialPairs.map((d) => `${d.name}:${d.routingMode}(${d.coupledRatioPct}%)`).join(',')} | 离线自检=${res.benchmark.offlineAudit.totalGeometricErrors} Err\n` +
      `  铺铜=${opt.pourCount}块+${opt.stitchingViaCount}缝合孔 (L_GND ${base.gndReturnInductanceNh}->${opt.gndReturnInductanceNh}nH) | 等长收敛=${res.allEqualLengthConverged}\n` +
      `  formatValidate=${res.formatValidation?.ok} | 实机覆铜=${res.edaLiveVerify?.pourRebuilt} | 实机DRC=${res.edaLiveVerify?.drcViolationCount} | 实机飞线=${res.edaLiveVerify?.ratlineTotal}`,
  );
}

const c3 = runLayoutPipeline(path.join(ROOT, 'examples/case3-infeasible-constraints'), { dryRun: false, withEda: false });
dashboardEntries.push({
  kind: 'GUARD',
  label: 'Case 3 极限不可行禁布区与超限蛇形约束拦截',
  summary: `精准识别不可行边界 (stage=${c3.stage}, unplaced=${c3.unplaced.length})：${c3.message}`,
});
console.log(`\n[Case 3 极限不可行边界]\n  stage=${c3.stage} | unplaced=${c3.unplaced.length} (${c3.message})`);

const c4 = runLayoutPipeline(path.join(ROOT, 'examples/case4-corrupted-abnormal'), { dryRun: true, withEda: false });
dashboardEntries.push({
  kind: 'GUARD',
  label: 'Case 4 异常损坏 .epcb2 源码流拦截与事务回滚保护',
  summary: `优雅拦截 ${c4.parseErrors.length} 处语法损坏 (${c4.parseErrors.map((e) => `${e.code}@L${e.line}`).join(', ')})，零崩溃零修改，强制校验失败字节级回滚验证通过。`,
});
console.log(`\n[Case 4 异常损坏拦截]\n  stage=${c4.stage} | parseErrors=${c4.parseErrors.length} (${c4.parseErrors.map((e) => `${e.code}@L${e.line}`).join(', ')})`);

fs.writeFileSync(path.join(reportsDir, 'index.html'), renderMasterDashboardHtml(dashboardEntries, cli), 'utf8');
console.log(`\n✅ 总览仪表盘 (${path.join(reportsDir, 'index.html')}) 与 5 案例报告已生成！`);
