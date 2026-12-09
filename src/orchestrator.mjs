/**
 * End-to-End Layout-AI Pipeline Orchestrator.
 * Connects: Parse -> Module Partition -> Irregular-Board Placement -> Diff/Equal-Length A* Routing
 *           -> Irregular Copper Pour + Stitching Vias -> Baseline Benchmark -> Transactional Write
 *           -> `lceda-pro format validate` -> Headless Native Pour Rebuild & 0-DRC Verification.
 */

import { detectEdaCli, runLiveEdaRebuildAndVerify, validateFormatFile } from './eda/cli-bridge.mjs';
import { buildLayoutPcbModel } from './eprj3/model.mjs';
import { loadProject } from './eprj3/parser.mjs';
import { commitBackup, rollbackBackup, writeLayoutResultToEpcb2 } from './eprj3/writer.mjs';
import { computeBenchmarkComparison } from './metrics/benchmark.mjs';
import { runIrregularModularPlacement } from './placer/irregular-placer.mjs';
import { inferConstraintsFromPcb } from './planner/auto-constraints.mjs';
import { allocateIrregularZones, classifyComponents } from './planner/partition.mjs';
import { generateCopperPoursAndStitching } from './pour/copper-pour.mjs';
import { runHighSpeedRouting } from './router/pipeline.mjs';
import { getStackup } from './stackup.mjs';

export function runLayoutPipeline(targetPath, options = {}) {
  const {
    stackupId = null,
    constraintsOverride = null,
    dryRun = false,
    withEda = false,
    validateFn = null,
  } = options;

  const project = loadProject(targetPath);
  if (project.parseErrors.length > 0) {
    return { ok: false, stage: 'parse', projectName: project.projectName, parseErrors: project.parseErrors };
  }
  if (project.pcbs.length === 0) {
    return { ok: false, stage: 'discover', error: '未找到任何 .epcb2 PCB 源码文件' };
  }

  const pcbBefore = buildLayoutPcbModel(project.pcbs[0]);
  if (!pcbBefore) {
    return { ok: false, stage: 'model', error: '.epcb2 中缺少 PCB 文档段' };
  }

  const inferredConstraints = project.constraints ? {} : inferConstraintsFromPcb(pcbBefore);
  const constraints = { ...inferredConstraints, ...(project.constraints || {}), ...(constraintsOverride || {}) };
  const resolvedStackupId = stackupId || constraints.stackup || 'jlc-4l-7628';
  const stackup = getStackup(resolvedStackupId);

  // Stage 1: Functional Module Partitioning & Irregular Zone Allocation
  const assignments = classifyComponents(pcbBefore, constraints);
  const zonePlan = allocateIrregularZones(pcbBefore, assignments, stackup, constraints);

  // Stage 2: Irregular-Board Constraint-Aware Modular Placement
  const placement = runIrregularModularPlacement(pcbBefore, assignments, zonePlan, stackup, constraints);

  // If placement is infeasible (e.g. Case 3 ultra-tight keepouts), report clearly without corrupting disk!
  if (!placement.feasible) {
    return {
      ok: false,
      stage: 'placement_infeasible',
      projectName: project.projectName,
      stackup: { id: stackup.id, name: stackup.name },
      zonePlan,
      unplaced: placement.unplaced,
      message: `异形板框与禁布区约束不可满足：${placement.unplaced.length} 个器件无法无碰撞放入安全可行域，已安全中止写入。`,
    };
  }

  const placedPads = placement.componentUpdates.flatMap((u) => u.pads);

  // Stage 3: High-Speed Differential-Pair + Equal-Length Meander A* Routing
  const routing = runHighSpeedRouting(pcbBefore, placedPads, stackup, constraints);

  // Stage 4: Irregular-Outline Copper Pour + Collision-Free GND Stitching Vias
  const pour = generateCopperPoursAndStitching(pcbBefore, placedPads, routing.traces, routing.vias, stackup, constraints);

  // Stage 5: Baseline vs Optimized Quantitative Physics Benchmark
  const benchmark = computeBenchmarkComparison(pcbBefore, placement, routing, pour, stackup, constraints);

  // Stage 6: Transactional Write + lceda-pro format validate + Headless Live Pour Rebuild & 0-DRC
  let writeResult = null;
  let formatValidation = null;
  let edaLiveVerify = null;
  let rolledBack = false;

  const cli = withEda ? detectEdaCli() : null;
  const effectiveValidator = validateFn || (cli?.found ? (f) => validateFormatFile(f, cli) : null);

  if (!dryRun) {
    const combinedVias = [...routing.vias, ...pour.stitchingVias];
    writeResult = writeLayoutResultToEpcb2(
      pcbBefore,
      {
        componentUpdates: placement.componentUpdates,
        traces: routing.traces,
        vias: combinedVias,
        pours: pour.pours,
      },
      { replaceExistingRouting: true, createBackup: true },
    );

    if (typeof effectiveValidator === 'function') {
      formatValidation = effectiveValidator(pcbBefore.filePath);
      if (formatValidation && formatValidation.ok === false) {
        rolledBack = rollbackBackup(pcbBefore.filePath, writeResult.backupPath);
        throw new Error(`lceda-pro format validate 校验未通过，已自动回滚: ${formatValidation.error || JSON.stringify(formatValidation.summary)}`);
      }
    }
    commitBackup(writeResult.backupPath);

    if (withEda && cli?.found && project.manifestPath) {
      edaLiveVerify = runLiveEdaRebuildAndVerify(project.manifestPath, constraints, cli);
    }
  }

  const allEqualLengthConverged = routing.lengthMatchingResults.every((r) => r.converged);
  const fullyRouted = routing.unroutedConnections.length === 0;

  return {
    ok: true,
    dryRun,
    projectName: project.projectName,
    filePath: pcbBefore.filePath,
    constraints,
    stackup,
    pcbBefore,
    assignments,
    zonePlan,
    placement,
    routing,
    pour,
    benchmark,
    fullyRouted,
    allEqualLengthConverged,
    writeResult,
    rolledBack,
    formatValidation,
    edaLiveVerify,
  };
}
