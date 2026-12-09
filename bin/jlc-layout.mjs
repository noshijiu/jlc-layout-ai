#!/usr/bin/env node
/**
 * jlc-layout-ai CLI — Layout 工程师 AI 助手（工具生态赛道）
 */

import fs from 'node:fs';
import path from 'node:path';
import { detectEdaCli, exportManufacturingFiles, validateFormatFile } from '../src/eda/cli-bridge.mjs';
import { buildLayoutPcbModel } from '../src/eprj3/model.mjs';
import { loadProject } from '../src/eprj3/parser.mjs';
import { startMcpStdioServer } from '../src/mcp/server.mjs';
import { runLayoutPipeline } from '../src/orchestrator.mjs';
import { inferConstraintsFromPcb } from '../src/planner/auto-constraints.mjs';
import { renderLayoutHtml } from '../src/report/html.mjs';
import { renderLayoutMarkdown } from '../src/report/markdown.mjs';
import { listStackups } from '../src/stackup.mjs';

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 0) flags[a.slice(2, eq)] = a.slice(eq + 1);
      else {
        const key = a.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else positional.push(a);
  }
  return { command: positional[0] || 'help', target: positional[1], flags };
}

function writeOut(p, content) {
  const abs = path.resolve(p);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
  return abs;
}

function printHelp() {
  console.log(`jlc-layout-ai v1.0.0 — Layout 工程师 AI 助手（异形板分区布局 + 高速差分/等长布线 + 铺铜优化 + 基线评测）

用法:
  jlc-layout <command> [target] [options]

命令:
  doctor                          检测本机嘉立创EDA专业版 CLI (lceda-pro) 环境
  stackups                        列出内置嘉立创 2层/4层真实阻抗叠层与工艺下限
  init-constraints <eprj3>        自动识别任意 .eprj3 工程中的差分对、高速总线与边缘器件并生成 layout-constraints.json
  plan <eprj3> [options]          演练模式 (Dry-Run)：计算异形分区布局、差分/等长布线与基线评测，不改盘
  run <eprj3> [options]           端到端执行布局、布线、等长绕线、异形铺铜并写回 .epcb2
  export <eprj3> [--out <dir>]    联动无头 lceda-pro 一键导出投产文件 (Gerber.zip + BOM.csv + PickAndPlace.csv)
  validate <file>                 调用 lceda-pro format validate 校验 .epcb2/.esch2
  mcp                             启动标准 MCP (JSON-RPC 2.0 stdio) 服务供 AI Agent 调用

常用选项:
  --stackup <id>                  叠层 ID (jlc-2l-1.6mm | jlc-4l-7628 | jlc-4l-3313)
  --with-eda                      联动本机 lceda-pro 执行 format validate + 原生覆铜重建 + 实机零 DRC & 飞线复验
  --report-md <path>              输出 Markdown 基线量化对照报告
  --report-html <path>            输出 Before/After 双视图交互式 SVG/HTML 报告
  --json                          结构化 JSON 输出
`);
}

function main() {
  const { command, target, flags } = parseArgs(process.argv.slice(2));
  if (command === 'help' || flags.help) {
    printHelp();
    process.exit(0);
  }
  if (command === 'mcp') {
    startMcpStdioServer();
    return;
  }
  if (command === 'doctor') {
    const info = detectEdaCli();
    console.log(flags.json ? JSON.stringify(info, null, 2) : info.found ? `✅ ${info.versionHeader} (${info.executable}) | 模式: ${info.mode}` : `⚠️ ${info.hint}`);
    process.exit(info.found ? 0 : 1);
  }
  if (command === 'stackups') {
    const list = listStackups();
    if (flags.json) console.log(JSON.stringify(list, null, 2));
    else {
      for (const s of list) {
        console.log(`- ${s.id}: ${s.name} (εr=${s.er}, H=${s.dielectricHeightMm}mm, 最小线宽/距=${s.minTraceWidthMm}/${s.minClearanceMm}mm)`);
      }
    }
    return;
  }
  if (command === 'validate') {
    if (!target) {
      console.error('❌ 请提供 .epcb2 / .esch2 文件路径');
      process.exit(1);
    }
    const res = validateFormatFile(target);
    console.log(JSON.stringify(res, null, 2));
    process.exit(res.ok ? 0 : 1);
  }
  if (command === 'init-constraints') {
    if (!target) {
      console.error('❌ 请提供 .eprj3 工程目录或 .epcb2 文件路径');
      process.exit(1);
    }
    const proj = loadProject(target);
    if (proj.parseErrors.length > 0 || proj.pcbs.length === 0) {
      console.error('❌ 无法解析目标工程 PCB');
      process.exit(1);
    }
    const pcb = buildLayoutPcbModel(proj.pcbs[0]);
    const inferred = inferConstraintsFromPcb(pcb);
    const outPath = flags.out || path.join(proj.projectDir, 'layout-constraints.json');
    if (flags.json) {
      console.log(JSON.stringify(inferred, null, 2));
    } else {
      const saved = writeOut(outPath, JSON.stringify(inferred, null, 2));
      console.log(`✅ 已自动识别约束并生成: ${saved}`);
      console.log(`   推荐叠层=${inferred.stackup} | 差分对=${inferred.differentialPairs.length} | 等长总线=${inferred.equalLengthGroups.length} | 锁定边缘器件=${inferred.lockedComponents.join(', ') || '无'}`);
    }
    return;
  }
  if (command === 'export') {
    if (!target) {
      console.error('❌ 请提供 .eprj3 工程目录路径');
      process.exit(1);
    }
    const outDir = flags.out || path.join('reports', 'mfg', path.basename(path.resolve(target)));
    const exp = exportManufacturingFiles(target, outDir);
    if (flags.json) {
      console.log(JSON.stringify(exp, null, 2));
    } else if (exp.ok) {
      console.log(`✅ 已通过 JLCEDA Pro v${exp.editorVersion} 导出 ${exp.exported.length} 份投产制造文件至: ${exp.outDir}`);
      for (const f of exp.exported) console.log(`   - [${f.kind.toUpperCase()}] ${f.fileName} (${(f.bytes / 1024).toFixed(1)} KB)`);
    } else {
      console.error(`❌ 导出失败: ${exp.error || exp.reason}`);
    }
    process.exit(exp.ok ? 0 : 1);
  }
  if (command !== 'plan' && command !== 'run') {
    console.error(`❌ 未知命令 "${command}"`);
    process.exit(1);
  }
  if (!target) {
    console.error('❌ 请提供 .eprj3 工程目录或 .epcb2 文件路径');
    process.exit(1);
  }

  let res;
  try {
    res = runLayoutPipeline(target, {
      stackupId: flags.stackup || null,
      dryRun: command === 'plan',
      withEda: Boolean(flags['with-eda']) && command === 'run',
    });
  } catch (err) {
    console.error(flags.json ? JSON.stringify({ ok: false, error: err.message }, null, 2) : `❌ 执行异常: ${err.message}`);
    process.exit(1);
  }

  if (!res.ok) {
    console.error(flags.json ? JSON.stringify(res, null, 2) : `❌ [${res.stage}] ${res.message || res.error || JSON.stringify(res.parseErrors)}`);
    process.exit(res.stage === 'placement_infeasible' ? 2 : 1);
  }

  if (flags['report-md']) writeOut(flags['report-md'], renderLayoutMarkdown(res));
  if (flags['report-html']) writeOut(flags['report-html'], renderLayoutHtml(res));

  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          dryRun: res.dryRun,
          projectName: res.projectName,
          fullyRouted: res.fullyRouted,
          allEqualLengthConverged: res.allEqualLengthConverged,
          benchmark: res.benchmark,
          formatValidation: res.formatValidation,
          edaLiveVerify: res.edaLiveVerify,
        },
        null,
        2,
      ),
    );
  } else {
    const base = res.benchmark.baseline;
    const opt = res.benchmark.optimized;
    console.log(`\n=== Layout 工程师 AI 助手 (${res.dryRun ? 'Dry-Run 演练' : '端到端写回完成'}) : ${res.projectName} ===`);
    console.log(`叠层工艺 : ${res.benchmark.stackup.name}`);
    console.log(`布通率   : ${base.routabilityPct}% -> ${opt.routabilityPct}% (${opt.routedConnections}/${opt.totalConnections})`);
    console.log(`总HPWL   : ${base.hpwlMm}mm -> ${opt.hpwlMm}mm (缩短 ${opt.hpwlReductionPct}%)`);
    console.log(`越界/碰撞: ${base.outOfBoundsComponents}/${base.overlappingComponents} -> ${opt.outOfBoundsComponents}/${opt.overlappingComponents}`);
    console.log(`铺铜优化 : ${opt.pourCount} 块异形内缩铺铜 + ${opt.stitchingViaCount} 颗 GND 缝合孔 (L_GND ${base.gndReturnInductanceNh}nH -> ${opt.gndReturnInductanceNh}nH)`);
    for (const t of res.benchmark.timingSummary) {
      console.log(`等长调优 : [${t.name}] 偏差 ${t.beforeSkewMm}mm -> ${t.afterSkewMm}mm (裕量 ${t.timingMarginPs >= 0 ? '+' : ''}${t.timingMarginPs}ps, ${t.converged ? '✅ 收敛' : '🛡️ 空间受限'})`);
    }
    if (res.formatValidation && !res.formatValidation.skipped) {
      console.log(`源码校验 : lceda-pro format validate => ${res.formatValidation.ok ? '✅ PASS (0 Error)' : '❌ FAIL'}`);
    }
    if (res.edaLiveVerify && !res.edaLiveVerify.skipped) {
      const lv = res.edaLiveVerify;
      console.log(`实机复验 : JLCEDA Pro v${lv.editorVersion} | 原生覆铜=${lv.pourRebuilt ? '已重建' : '否'} | 实机 DRC=${lv.drcViolationCount} | 飞线=${lv.ratlineTotal}`);
    }
  }
}

main();
