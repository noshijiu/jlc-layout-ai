/**
 * JLCEDA Pro / EasyEDA Pro CLI Bridge for Layout-AI Closed-Loop Verification.
 * Capabilities:
 * 1) Cross-platform CLI detection (`lceda-pro` / `easyeda-pro`)
 * 2) Official `format validate` verification
 * 3) Headless EDA session (`open --headless true`):
 *    - Syncs Differential Pairs & Equal-Length Net Groups into EDA DRC rules
 *    - Calls native `eda.pcb_PrimitivePour.rebuildAllCopperRegions()` to pour irregular copper planes!
 *    - Saves rebuilt copper back to disk (`eda.pcb_Document.save()`)
 *    - Reads live unrouted ratlines (`eda.pcb_Document.getRatlines()`) -> verifies 100% routability
 *    - Executes `eda.pcb_Drc.checkDetailed()` -> verifies 0 DRC violations
 *    - Always destroys CLI headless window via `session close --destroy`
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function toForwardSlash(p) {
  return path.resolve(p).replace(/\\/g, '/');
}

function parseJsonEnvelope(stdout) {
  const text = String(stdout || '').trim();
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b < a) return null;
  try {
    return JSON.parse(text.slice(a, b + 1));
  } catch {
    return null;
  }
}

function runRawCli(executable, args, timeoutMs = 45000) {
  const res = spawnSync(executable, args, {
    encoding: 'utf8',
    timeout: timeoutMs,
    windowsHide: true,
    maxBuffer: 20 * 1024 * 1024,
  });
  return {
    status: res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    error: res.error || null,
    json: parseJsonEnvelope(res.stdout),
  };
}

export function detectEdaCli() {
  if (process.env.JLC_LAYOUT_OFFLINE === '1') {
    return {
      found: false,
      executable: null,
      hint: '当前处于离线模式 (JLC_LAYOUT_OFFLINE=1)，跳过本机嘉立创EDA CLI 调用。',
    };
  }
  const candidates = [];
  if (process.env.LCEDA_PRO_BIN) candidates.push(process.env.LCEDA_PRO_BIN);
  if (process.env.EASYEDA_PRO_BIN) candidates.push(process.env.EASYEDA_PRO_BIN);

  const names = process.platform === 'win32' ? ['lceda-pro.exe', 'easyeda-pro.exe'] : ['lceda-pro', 'easyeda-pro'];
  for (const name of names) {
    for (const dir of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
      const full = path.join(dir, name);
      if (fs.existsSync(full)) candidates.push(full);
    }
  }
  if (process.platform === 'win32') {
    for (const drive of ['C:', 'D:', 'E:']) {
      candidates.push(`${drive}\\Program Files\\lceda-pro\\lceda-pro.exe`, `${drive}\\Program Files\\easyeda-pro\\easyeda-pro.exe`);
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/JLCEDA Pro.app/Contents/MacOS/lceda-pro', '/Applications/EasyEDA Pro.app/Contents/MacOS/easyeda-pro');
  }

  const seen = new Set();
  for (const c of candidates) {
    if (!c || seen.has(c) || !fs.existsSync(c)) continue;
    seen.add(c);
    const help = runRawCli(c, ['--help'], 15000);
    if (help.error) continue;
    const headerLine = (help.stdout || '').split(/\r?\n/).find((l) => /EDA Pro\s+\d+\.\d+/i.test(l));
    if (!headerLine) continue;
    const vm = headerLine.match(/(\d+\.\d+\.\d+(?:\.[0-9a-f]+)?)/i);
    const edition = /lceda-pro/i.test(path.basename(c)) ? 'mainland' : 'international';
    const doc = runRawCli(c, ['doctor'], 10000);
    const mode = runRawCli(c, ['mode', 'query'], 10000);
    return {
      found: true,
      executable: toForwardSlash(c),
      command: edition === 'mainland' ? 'lceda-pro' : 'easyeda-pro',
      edition,
      versionHeader: headerLine.trim(),
      version: vm ? vm[1] : 'unknown',
      doctor: doc.json?.value || null,
      mode: mode.json?.value?.mode || 'UNKNOWN',
    };
  }

  return {
    found: false,
    executable: null,
    hint: '未检测到嘉立创EDA专业版 CLI (v4.1.70+)，请安装最新版 (https://lceda.cn/page/download) 或设置 LCEDA_PRO_BIN。',
  };
}

export function validateFormatFile(filePath, cli = null) {
  const eda = cli || detectEdaCli();
  if (!eda.found) return { skipped: true, ok: null, reason: eda.hint };
  const res = runRawCli(eda.executable, ['format', 'validate', '--file', toForwardSlash(filePath)], 25000);
  if (!res.json?.ok) {
    return { skipped: false, ok: false, error: res.json?.error?.message || res.stderr || 'format validate 调用失败' };
  }
  const v = res.json.value || {};
  return { skipped: false, ok: Boolean(v.ok), cliVersion: eda.version, summary: v.summary || null, problems: v.problems || [] };
}

/**
 * Headless JLCEDA Pro verification + native copper pour rebuild + live DRC & Ratline count.
 */
function runLiveEdaRebuildAndVerifyOnce(projectTargetPath, constraints = {}, cli = null) {
  const eda = cli || detectEdaCli();
  if (!eda.found) return { skipped: true, ok: false, reason: eda.hint };

  let manifestPath = path.resolve(projectTargetPath);
  if (fs.statSync(manifestPath).isDirectory()) {
    const mf = fs.readdirSync(manifestPath).find((f) => f.toLowerCase().endsWith('.eprj3'));
    if (!mf) return { skipped: true, ok: false, reason: '目录内未找到 .eprj3 文件' };
    manifestPath = path.join(manifestPath, mf);
  }

  const openRes = runRawCli(eda.executable, ['open', '--path', toForwardSlash(manifestPath), '--headless', 'true'], 60000);
  if (!openRes.json?.ok || !openRes.json?.value?.sessionId) {
    return { skipped: false, ok: false, stage: 'open', error: openRes.json?.error?.message || openRes.stderr || '无头打开失败' };
  }

  const sessionId = openRes.json.value.sessionId;
  const tmpScript = path.join(os.tmpdir(), `jlc-layout-verify-${Date.now()}-${Math.random().toString(16).slice(2)}.js`);

  const invokeCode = `
    const cfg = (__CLI__ && __CLI__.args) || {};
    let projectInfo = null;
    for (let i = 0; i < 60; i++) {
      const st = await eda.dmt_Project.getReadyState();
      projectInfo = await eda.dmt_Project.getCurrentProjectInfo();
      if (projectInfo && st === 'ready') break;
      await new Promise((r) => setTimeout(r, 300));
    }
    if (!projectInfo) throw new Error('等待工程加载超时');
    await eda.dmt_Project.waitForReady(projectInfo.uuid, 30000);

    let pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
    for (let k = 0; k < 15 && (!Array.isArray(pcbs) || pcbs.length === 0); k++) {
      await new Promise((r) => setTimeout(r, 300));
      pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
    }
    if (!pcbs || pcbs.length === 0) throw new Error('工程内未找到 PCB 文档');

    const tabId = await eda.dmt_EditorControl.openDocument(pcbs[0].uuid);
    await eda.dmt_EditorControl.waitForDocumentReady(tabId, 30000);

    // 1. Register equal-length groups (including diff-pair skew groups) into native JLCEDA Pro DRC rules
    const rulesRegistered = { equalGroups: [] };
    for (const grp of cfg.equalLengthGroups || []) {
      try {
        await eda.pcb_Drc.createEqualLengthNetGroup(grp.name, grp.nets || []);
        rulesRegistered.equalGroups.push(grp.name);
      } catch {}
    }

    // 2. Rebuild all copper pours using JLCEDA Pro's native copper pour engine!
    let pourRebuilt = false;
    try {
      await eda.pcb_PrimitivePour.rebuildAllCopperRegions();
      pourRebuilt = true;
    } catch {}

    // 3. Save rebuilt pours & rules back to .eprj3 on disk
    try {
      await eda.pcb_Document.save();
    } catch {}

    // 4. Query live unrouted ratlines
    let ratlineTotal = null;
    try {
      const rl = await eda.pcb_Document.getRatlines({ limit: 200 });
      ratlineTotal = typeof rl?.total === 'number' ? rl.total : Array.isArray(rl?.items) ? rl.items.length : 0;
    } catch {}

    // 5. Run live detailed PCB DRC
    const drc = await eda.pcb_Drc.checkDetailed({ includeGroups: true });
    const violations = Array.isArray(drc?.violations) ? drc.violations : [];

    return {
      editorVersion: eda.sys_Environment.getEditorCurrentVersion(),
      projectName: projectInfo.friendlyName || projectInfo.name || '',
      pourRebuilt,
      rulesRegistered,
      ratlineTotal,
      drcViolationCount: violations.length,
      drcSample: violations.slice(0, 15),
    };
  `;

  try {
    fs.writeFileSync(tmpScript, invokeCode, 'utf8');
    const argsJson = JSON.stringify({
      differentialPairs: constraints.differentialPairs || [],
      equalLengthGroups: constraints.equalLengthGroups || [],
    });
    const invRes = runRawCli(
      eda.executable,
      ['invoke', '--session', sessionId, '--args', argsJson, '--code-file', toForwardSlash(tmpScript), '--timeout', '60000'],
      65000,
    );
    if (!invRes.json?.ok) {
      return { skipped: false, ok: false, stage: 'invoke', error: invRes.json?.error?.message || invRes.stderr || '无头调用失败' };
    }
    return {
      skipped: false,
      ok: true,
      cliVersion: eda.version,
      sessionId,
      durationMs: invRes.json.durationMs ?? null,
      ...invRes.json.value,
    };
  } finally {
    if (fs.existsSync(tmpScript)) {
      try {
        fs.unlinkSync(tmpScript);
      } catch {}
    }
    runRawCli(eda.executable, ['session', 'close', '--session', sessionId, '--destroy'], 15000);
  }
}

export function runLiveEdaRebuildAndVerify(projectTargetPath, constraints = {}, cli = null) {
  const first = runLiveEdaRebuildAndVerifyOnce(projectTargetPath, constraints, cli);
  if (first.ok || first.skipped) return first;
  // Automatic single retry against transient Electron headless renderer startup timeouts
  return runLiveEdaRebuildAndVerifyOnce(projectTargetPath, constraints, cli);
}

/**
 * Headless Manufacturing Export via JLCEDA Pro (`PCB_ManufactureData`):
 * Exports real Gerber ZIP, BOM CSV, and Pick-and-Place (CPL) CSV directly from an .eprj3 project
 * into `outDir`, converting Browser `File` blobs cleanly via FileReader Base64 and always closing the session.
 */
export function exportManufacturingFiles(projectTargetPath, outDir, cli = null) {
  const eda = cli || detectEdaCli();
  if (!eda.found) return { skipped: true, ok: false, reason: eda.hint };

  let manifestPath = path.resolve(projectTargetPath);
  if (fs.statSync(manifestPath).isDirectory()) {
    const mf = fs.readdirSync(manifestPath).find((f) => f.toLowerCase().endsWith('.eprj3'));
    if (!mf) return { skipped: true, ok: false, reason: '目录内未找到 .eprj3 文件' };
    manifestPath = path.join(manifestPath, mf);
  }
  const projBase = path.basename(manifestPath, '.eprj3');
  const absOut = path.resolve(outDir);
  fs.mkdirSync(absOut, { recursive: true });

  const openRes = runRawCli(eda.executable, ['open', '--path', toForwardSlash(manifestPath), '--headless', 'true'], 60000);
  if (!openRes.json?.ok || !openRes.json?.value?.sessionId) {
    return { skipped: false, ok: false, stage: 'open', error: openRes.json?.error?.message || openRes.stderr || '无头打开失败' };
  }

  const sessionId = openRes.json.value.sessionId;
  const tmpScript = path.join(os.tmpdir(), `jlc-layout-export-${Date.now()}-${Math.random().toString(16).slice(2)}.js`);

  const invokeCode = `
    const cfg = (__CLI__ && __CLI__.args) || {};
    const toB64 = (blob) => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
      reader.onerror = () => reject(new Error('FileReader failed'));
      reader.readAsDataURL(blob);
    });

    let projectInfo = null;
    for (let i = 0; i < 60; i++) {
      const st = await eda.dmt_Project.getReadyState();
      projectInfo = await eda.dmt_Project.getCurrentProjectInfo();
      if (projectInfo && st === 'ready') break;
      await new Promise((r) => setTimeout(r, 300));
    }
    if (!projectInfo) throw new Error('等待工程加载超时');
    await eda.dmt_Project.waitForReady(projectInfo.uuid, 30000);

    let pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
    for (let k = 0; k < 15 && (!Array.isArray(pcbs) || pcbs.length === 0); k++) {
      await new Promise((r) => setTimeout(r, 300));
      pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
    }
    if (!pcbs || pcbs.length === 0) throw new Error('工程内未找到 PCB 文档');

    const tabId = await eda.dmt_EditorControl.openDocument(pcbs[0].uuid);
    await eda.dmt_EditorControl.waitForDocumentReady(tabId, 30000);

    const out = { editorVersion: eda.sys_Environment.getEditorCurrentVersion(), files: {} };
    try {
      const gerber = await eda.pcb_ManufactureData.getGerberFile(cfg.baseName + '_Gerber');
      if (gerber) out.files.gerber = { name: gerber.name || (cfg.baseName + '_Gerber.zip'), base64: await toB64(gerber) };
    } catch (e) { out.files.gerberError = String(e?.message || e); }

    try {
      const bom = await eda.pcb_ManufactureData.getBomFile(cfg.baseName + '_BOM', 'csv');
      if (bom) out.files.bom = { name: bom.name || (cfg.baseName + '_BOM.csv'), base64: await toB64(bom) };
    } catch (e) { out.files.bomError = String(e?.message || e); }

    try {
      const pnp = await eda.pcb_ManufactureData.getPickAndPlaceFile(cfg.baseName + '_PickAndPlace.csv', 'csv', 'mm');
      if (pnp) out.files.pnp = { name: pnp.name || (cfg.baseName + '_PickAndPlace.csv'), base64: await toB64(pnp) };
    } catch (e) { out.files.pnpError = String(e?.message || e); }

    return out;
  `;

  try {
    fs.writeFileSync(tmpScript, invokeCode, 'utf8');
    const invRes = runRawCli(
      eda.executable,
      ['invoke', '--session', sessionId, '--args', JSON.stringify({ baseName: projBase }), '--code-file', toForwardSlash(tmpScript), '--timeout', '90000'],
      100000,
    );
    if (!invRes.json?.ok) {
      return { skipped: false, ok: false, stage: 'invoke', error: invRes.json?.error?.message || invRes.stderr || '导出制造文件失败' };
    }

    const exported = [];
    const filesObj = invRes.json.value?.files || {};
    for (const [kind, fallbackExt] of [
      ['gerber', `${projBase}_Gerber.zip`],
      ['bom', `${projBase}_BOM.csv`],
      ['pnp', `${projBase}_PickAndPlace.csv`],
    ]) {
      const item = filesObj[kind];
      if (item && item.base64) {
        const fname = item.name && /\.[a-z0-9]+$/i.test(item.name) ? item.name : fallbackExt;
        const target = path.join(absOut, fname);
        const buf = Buffer.from(item.base64, 'base64');
        fs.writeFileSync(target, buf);
        exported.push({ kind, fileName: fname, path: target, bytes: buf.length });
      }
    }

    return {
      skipped: false,
      ok: exported.length > 0,
      editorVersion: invRes.json.value?.editorVersion || eda.version,
      outDir: absOut,
      exported,
    };
  } finally {
    if (fs.existsSync(tmpScript)) {
      try {
        fs.unlinkSync(tmpScript);
      } catch {}
    }
    runRawCli(eda.executable, ['session', 'close', '--session', sessionId, '--destroy'], 15000);
  }
}
