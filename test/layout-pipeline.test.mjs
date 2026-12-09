import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { detectEdaCli, exportManufacturingFiles } from '../src/eda/cli-bridge.mjs';
import { buildLayoutPcbModel } from '../src/eprj3/model.mjs';
import { loadProject } from '../src/eprj3/parser.mjs';
import { handleJsonRpcMessage } from '../src/mcp/server.mjs';
import { runLayoutPipeline } from '../src/orchestrator.mjs';
import { inferConstraintsFromPcb } from '../src/planner/auto-constraints.mjs';
import { renderLayoutHtml } from '../src/report/html.mjs';
import { renderLayoutMarkdown } from '../src/report/markdown.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = detectEdaCli();

function copyCase(relDir) {
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), 'jlc-layout-test-'));
  fs.cpSync(path.join(ROOT, relDir), dst, { recursive: true });
  return dst;
}

test('Case 1 (L-shaped concave board + cutout + USB 90Ω + SPI bus): 100% routed, 0 overlap, format validate + live EDA pour/0-DRC', () => {
  const tmpDir = copyCase('examples/case1-lshape-mcu-usb');
  try {
    const res = runLayoutPipeline(tmpDir, { dryRun: false, withEda: CLI.found });
    assert.equal(res.ok, true);
    assert.equal(res.benchmark.baseline.outOfBoundsComponents > 0, true, 'baseline should have out-of-bounds components');
    assert.equal(res.benchmark.optimized.outOfBoundsComponents, 0);
    assert.equal(res.benchmark.optimized.overlappingComponents, 0);
    assert.equal(res.benchmark.optimized.routabilityPct, 100);
    assert.equal(res.fullyRouted, true);
    assert.ok(res.pour.pours.length >= 1);
    assert.ok(res.benchmark.parasiticsSummary.differentialPairs.length === 1);
    assert.equal(res.benchmark.signalIntegrity.differentialPairs[0].routingMode, 'COUPLED_PARALLEL');
    assert.ok(res.benchmark.signalIntegrity.differentialPairs[0].coupledRatioPct >= 40);
    assert.ok(Math.abs(res.benchmark.parasiticsSummary.differentialPairs[0].achievedZdiffOhm - 90) < 2.0);
    assert.ok(res.benchmark.optimized.miterStats.miterRatePct >= 50);
    assert.equal(res.benchmark.offlineAudit.passed, true);
    assert.ok(res.benchmark.timingSummary.length >= 2);
    assert.ok(res.benchmark.timingSummary.every((t) => t.converged), `expected equal-length convergence: ${JSON.stringify(res.benchmark.timingSummary)}`);

    const md = renderLayoutMarkdown(res);
    const html = renderLayoutHtml(res);
    assert.ok(md.includes('Baseline vs Layout-AI') && html.includes('<svg'));

    if (CLI.found) {
      assert.equal(res.formatValidation?.ok, true, `format validate failed: ${JSON.stringify(res.formatValidation)}`);
      assert.equal(res.edaLiveVerify?.ok, true, `live verify failed: ${JSON.stringify(res.edaLiveVerify)}`);
      assert.equal(res.edaLiveVerify?.pourRebuilt, true);
      assert.equal(res.edaLiveVerify?.ratlineTotal, 0, `expected 0 live ratlines: ${JSON.stringify(res.edaLiveVerify)}`);
      assert.equal(res.edaLiveVerify?.drcViolationCount, 0, `expected 0 live DRC violations: ${JSON.stringify(res.edaLiveVerify)}`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Case 2 (Chamfered octagonal board + center cutout + 100Ω diff sensor): 100% routed, 0 overlap, format validate + live EDA pour/0-DRC', () => {
  const tmpDir = copyCase('examples/case2-chamfered-sensor-cutout');
  try {
    const res = runLayoutPipeline(tmpDir, { dryRun: false, withEda: CLI.found });
    assert.equal(res.ok, true);
    assert.equal(res.benchmark.baseline.outOfBoundsComponents > 0, true);
    assert.equal(res.benchmark.optimized.outOfBoundsComponents, 0);
    assert.equal(res.benchmark.optimized.overlappingComponents, 0);
    assert.equal(res.benchmark.optimized.routabilityPct, 100);
    assert.ok(Math.abs(res.benchmark.parasiticsSummary.differentialPairs[0].achievedZdiffOhm - 100) < 2.0);

    if (CLI.found) {
      assert.equal(res.formatValidation?.ok, true);
      assert.equal(res.edaLiveVerify?.ok, true);
      assert.equal(res.edaLiveVerify?.ratlineTotal, 0, `expected 0 live ratlines: ${JSON.stringify(res.edaLiveVerify)}`);
      assert.equal(res.edaLiveVerify?.drcViolationCount, 0, `expected 0 live DRC violations: ${JSON.stringify(res.edaLiveVerify)}`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Case 3 (Infeasible constraints): detects impossible cutout placement & impossible meander target without corrupting board', () => {
  // 3A: Infeasible cutout placement
  const res = runLayoutPipeline(path.join(ROOT, 'examples/case3-infeasible-constraints'), { dryRun: false, withEda: false });
  assert.equal(res.ok, false);
  assert.equal(res.stage, 'placement_infeasible');
  assert.ok(res.unplaced.length >= 1);

  // 3B: Impossible meander length target (e.g. 250mm on a 66mm L-board) safely reports INFEASIBLE_MEANDER_SPACE without throwing or overlapping
  const resMeander = runLayoutPipeline(path.join(ROOT, 'examples/case1-lshape-mcu-usb'), {
    dryRun: true,
    withEda: false,
    constraintsOverride: {
      equalLengthGroups: [{ name: 'IMPOSSIBLE_250MM', nets: ['SPI_CLK', 'SPI_MOSI', 'SPI_MISO'], maxSkewMm: 0.2, targetLengthMm: 250 }],
    },
  });
  assert.equal(resMeander.ok, true);
  assert.equal(resMeander.allEqualLengthConverged, false);
  const imp = resMeander.routing.lengthMatchingResults.find((r) => r.name === 'IMPOSSIBLE_250MM');
  assert.equal(imp.status, 'INFEASIBLE_MEANDER_SPACE');
});

test('Case 4 (Corrupted abnormal stream & rollback guard): graceful exit 1 and byte-for-byte rollback on failed validation', () => {
  const cliRun = spawnSync(
    process.execPath,
    [path.join(ROOT, 'bin/jlc-layout.mjs'), 'plan', path.join(ROOT, 'examples/case4-corrupted-abnormal'), '--json'],
    { encoding: 'utf8' },
  );
  assert.equal(cliRun.status, 1);
  const parsed = JSON.parse(cliRun.stderr);
  assert.equal(parsed.ok, false);
  assert.equal(parsed.stage, 'parse');
  assert.ok(parsed.parseErrors.length >= 2);

  // Byte-for-byte rollback verification when format validate rejects write
  const tmpDir = copyCase('examples/case1-lshape-mcu-usb');
  try {
    const pcbPath = path.join(tmpDir, 'pcb/PCB1.epcb2');
    const before = fs.readFileSync(pcbPath, 'utf8');
    assert.throws(
      () =>
        runLayoutPipeline(tmpDir, {
          dryRun: false,
          withEda: false,
          validateFn: () => ({ ok: false, error: 'simulated schema rejection' }),
        }),
      /已自动回滚/,
    );
    assert.equal(fs.readFileSync(pcbPath, 'utf8'), before);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Case 5 (10-component 5-module stepped industrial board + 2 cutouts): coupled USB 90Ω + SPI + 45° miter + live 0-DRC', () => {
  const tmpDir = copyCase('examples/case5-stm32-power-hs-board');
  try {
    const res = runLayoutPipeline(tmpDir, { dryRun: false, withEda: CLI.found });
    assert.equal(res.ok, true);
    assert.equal(res.benchmark.baseline.outOfBoundsComponents >= 8, true);
    assert.equal(res.benchmark.optimized.outOfBoundsComponents, 0);
    assert.equal(res.benchmark.optimized.overlappingComponents, 0);
    assert.equal(res.benchmark.optimized.routabilityPct, 100);
    assert.equal(res.benchmark.signalIntegrity.differentialPairs[0].routingMode, 'COUPLED_PARALLEL');
    assert.ok(res.benchmark.signalIntegrity.differentialPairs[0].coupledRatioPct >= 50);
    assert.ok(res.benchmark.optimized.miterStats.miterRatePct >= 60);
    assert.equal(res.benchmark.offlineAudit.passed, true);
    assert.ok(res.benchmark.timingSummary.every((t) => t.converged), `Case 5 timing: ${JSON.stringify(res.benchmark.timingSummary)}`);
    assert.ok(res.benchmark.powerIntegrity.rails.length >= 2);

    if (CLI.found) {
      assert.equal(res.formatValidation?.ok, true);
      assert.equal(res.edaLiveVerify?.ok, true);
      assert.equal(res.edaLiveVerify?.pourRebuilt, true);
      assert.equal(res.edaLiveVerify?.ratlineTotal, 0, `Case 5 live ratlines: ${JSON.stringify(res.edaLiveVerify)}`);
      assert.equal(res.edaLiveVerify?.drcViolationCount, 0, `Case 5 live DRC: ${JSON.stringify(res.edaLiveVerify)}`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Auto-constraint discovery & headless Gerber/BOM/PickAndPlace manufacturing export work end-to-end', () => {
  const proj = loadProject(path.join(ROOT, 'examples/case1-lshape-mcu-usb'));
  const pcb = buildLayoutPcbModel(proj.pcbs[0]);
  const inferred = inferConstraintsFromPcb(pcb);
  assert.equal(inferred.stackup, 'jlc-4l-7628');
  assert.ok(inferred.lockedComponents.includes('USB1'));
  assert.ok(inferred.differentialPairs.some((d) => d.pos === 'USB_DP' && d.neg === 'USB_DN' && d.targetZdiffOhm === 90));
  assert.ok(inferred.equalLengthGroups.some((g) => g.name === 'SPI_BUS' && g.nets.length === 3));

  if (CLI.found) {
    const tmpDir = copyCase('examples/case1-lshape-mcu-usb');
    const mfgDir = path.join(tmpDir, 'mfg-out');
    try {
      const exp = exportManufacturingFiles(tmpDir, mfgDir, CLI);
      assert.equal(exp.ok, true, `mfg export failed: ${JSON.stringify(exp)}`);
      const kinds = new Set(exp.exported.map((f) => f.kind));
      assert.ok(kinds.has('gerber') && kinds.has('bom') && kinds.has('pnp'), `missing export kinds: ${JSON.stringify(exp.exported)}`);
      assert.ok(exp.exported.every((f) => f.bytes > 100));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
});

test('MCP JSON-RPC 2.0 server lists all 6 tools and runs dry-run layout benchmark cleanly', () => {
  const init = handleJsonRpcMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(init.result.serverInfo.name, 'jlc-layout-ai');
  const list = handleJsonRpcMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(list.result.tools.length, 6);

  const call = handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'layout_plan_preview', arguments: { path: path.join(ROOT, 'examples/case1-lshape-mcu-usb') } },
  });
  const payload = JSON.parse(call.result.content[0].text);
  assert.equal(payload.ok, true);
  assert.equal(payload.benchmark.optimized.routabilityPct, 100);
});
