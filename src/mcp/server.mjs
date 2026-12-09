/**
 * Standard Model Context Protocol (MCP) Server over stdio (JSON-RPC 2.0) for jlc-layout-ai.
 * Exposes 5 deterministic Layout Engineering tools so any AI Agent can invoke the full
 * irregular-board placement, differential/equal-length routing, copper pour, and benchmark pipeline.
 */

import readline from 'node:readline';
import { detectEdaCli, exportManufacturingFiles, validateFormatFile } from '../eda/cli-bridge.mjs';
import { runLayoutPipeline } from '../orchestrator.mjs';
import { listStackups } from '../stackup.mjs';

const SERVER_INFO = { name: 'jlc-layout-ai', version: '1.0.0' };

export const MCP_TOOLS = [
  {
    name: 'layout_doctor',
    description: '探测本机嘉立创EDA专业版 CLI (lceda-pro / easyeda-pro) 版本、运行模式与 Bridge 连接状态。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'layout_list_stackups',
    description: '列出内置嘉立创 2层/4层真实阻抗叠层参数（εr、介质厚度、铜厚、线宽线距工艺下限）。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'layout_plan_preview',
    description: '对 .eprj3 异形板工程执行模块化分区布局、差分/等长布线与铺铜演练（Dry-Run 不改盘），返回基线对比量化指标。',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '.eprj3 工程目录或 .epcb2 文件路径' },
        stackup: { type: 'string', enum: ['jlc-2l-1.6mm', 'jlc-4l-7628', 'jlc-4l-3313'] },
      },
      required: ['path'],
    },
  },
  {
    name: 'layout_run_pipeline',
    description: '端到端执行异形板分区布局 + 高速差分/等长绕线 + 异形铺铜与缝合孔并写回 .epcb2，可选联动 lceda-pro 原生覆铜重建与实机零 DRC 复验。',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '.eprj3 工程目录路径' },
        stackup: { type: 'string', enum: ['jlc-2l-1.6mm', 'jlc-4l-7628', 'jlc-4l-3313'] },
        withEda: { type: 'boolean', description: '是否联动本机 lceda-pro 执行 format validate、原生覆铜重建与实机 DRC/飞线复验' },
      },
      required: ['path'],
    },
  },
  {
    name: 'layout_validate_eprj3',
    description: '调用本机 lceda-pro format validate 校验 .epcb2 / .esch2 源码流完整性。',
    inputSchema: {
      type: 'object',
      properties: { filePath: { type: 'string', description: '源码文件路径' } },
      required: ['filePath'],
    },
  },
  {
    name: 'layout_export_mfg',
    description: '在 0 DRC 验收后通过无头 lceda-pro 一键导出嘉立创投产制造文件（Gerber.zip + BOM.csv + PickAndPlace.csv）。',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '.eprj3 工程目录路径' },
        outDir: { type: 'string', description: '制造文件输出目录路径' },
      },
      required: ['path', 'outDir'],
    },
  },
];

function summarizeResult(res) {
  if (!res.ok) return res;
  return {
    ok: true,
    dryRun: res.dryRun,
    projectName: res.projectName,
    fullyRouted: res.fullyRouted,
    allEqualLengthConverged: res.allEqualLengthConverged,
    benchmark: res.benchmark,
    formatValidation: res.formatValidation,
    edaLiveVerify: res.edaLiveVerify,
  };
}

export function handleToolCall(name, args = {}) {
  switch (name) {
    case 'layout_doctor':
      return detectEdaCli();
    case 'layout_list_stackups':
      return { stackups: listStackups() };
    case 'layout_validate_eprj3':
      if (!args.filePath) throw new Error('缺少 filePath 参数');
      return validateFormatFile(args.filePath);
    case 'layout_export_mfg':
      if (!args.path || !args.outDir) throw new Error('缺少 path 或 outDir 参数');
      return exportManufacturingFiles(args.path, args.outDir);
    case 'layout_plan_preview':
      if (!args.path) throw new Error('缺少 path 参数');
      return summarizeResult(runLayoutPipeline(args.path, { stackupId: args.stackup, dryRun: true, withEda: false }));
    case 'layout_run_pipeline':
      if (!args.path) throw new Error('缺少 path 参数');
      return summarizeResult(
        runLayoutPipeline(args.path, { stackupId: args.stackup, dryRun: false, withEda: args.withEda !== false }),
      );
    default:
      throw new Error(`未知 MCP 工具: ${name}`);
  }
}

export function handleJsonRpcMessage(msg) {
  const { id, method, params } = msg;
  if (!method || method === 'notifications/initialized' || id === undefined) return null;

  try {
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: { protocolVersion: params?.protocolVersion || '2024-11-05', capabilities: { tools: {} }, serverInfo: SERVER_INFO },
      };
    }
    if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
    if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
    if (method === 'tools/call') {
      const data = handleToolCall(params?.name, params?.arguments || {});
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], isError: false } };
    }
    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id,
      result: { content: [{ type: 'text', text: JSON.stringify({ ok: false, error: err.message }) }], isError: true },
    };
  }
}

export function startMcpStdioServer() {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`);
      return;
    }
    const resp = handleJsonRpcMessage(msg);
    if (resp) process.stdout.write(`${JSON.stringify(resp)}\n`);
  });
}
