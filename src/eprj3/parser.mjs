/**
 * Lossless line-indexed DOCHEAD stream parser for JLCEDA Pro (.eprj3 / .epcb2 / .esch2).
 */

import fs from 'node:fs';
import path from 'node:path';

export class Eprj3ParseError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'Eprj3ParseError';
    this.details = details;
  }
}

export function parseRecordStreamFile(filePath) {
  const absPath = path.resolve(filePath);
  if (!fs.existsSync(absPath)) {
    throw new Eprj3ParseError(`文件不存在: ${absPath}`, { code: 'FILE_NOT_FOUND', filePath: absPath });
  }
  const raw = fs.readFileSync(absPath, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const rawLines = raw.split(/\r?\n/);
  const hasTrailingNewline = raw.endsWith('\n');
  if (hasTrailingNewline && rawLines[rawLines.length - 1] === '') rawLines.pop();

  const documents = [];
  const parseErrors = [];
  let currentDoc = null;
  let maxTicket = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const lineNo = i + 1;
    const line = rawLines[i];
    if (!line.trim()) continue;

    const sepIdx = line.indexOf('||');
    if (sepIdx < 0) {
      parseErrors.push({ file: absPath, line: lineNo, code: 'MISSING_DELIMITER', message: '缺少 "||" 分隔符' });
      continue;
    }

    const headerStr = line.slice(0, sepIdx);
    const rest = line.slice(sepIdx + 2);
    const hasTrailingPipe = rest.endsWith('|');
    const bodyStr = hasTrailingPipe ? rest.slice(0, -1) : rest;

    let header;
    try {
      header = JSON.parse(headerStr);
    } catch (err) {
      parseErrors.push({ file: absPath, line: lineNo, code: 'INVALID_HEADER_JSON', message: err.message });
      continue;
    }

    if (!header || typeof header.type !== 'string') {
      parseErrors.push({ file: absPath, line: lineNo, code: 'INVALID_HEADER_SHAPE', message: '缺少合法 type 字段' });
      continue;
    }
    if (typeof header.ticket === 'number' && header.ticket > maxTicket) maxTicket = header.ticket;

    let body = null;
    if (bodyStr.length > 0) {
      try {
        body = JSON.parse(bodyStr);
      } catch (err) {
        parseErrors.push({ file: absPath, line: lineNo, code: 'INVALID_BODY_JSON', message: err.message });
        continue;
      }
    }

    const record = { lineIndex: i, lineNo, header, body, isTombstone: body === null, hasTrailingPipe };
    if (header.type === 'DOCHEAD') {
      if (!body || typeof body.docType !== 'string') {
        parseErrors.push({ file: absPath, line: lineNo, code: 'INVALID_DOCHEAD', message: 'DOCHEAD 缺少 docType' });
        continue;
      }
      currentDoc = {
        docType: body.docType,
        uuid: body.uuid || '',
        editVersion: body.editVersion || '',
        headRecord: record,
        records: [],
        liveRecords: [],
      };
      documents.push(currentDoc);
    } else {
      if (!currentDoc) {
        parseErrors.push({ file: absPath, line: lineNo, code: 'RECORD_BEFORE_DOCHEAD', message: '记录出现在 DOCHEAD 之前' });
        continue;
      }
      currentDoc.records.push(record);
      if (!record.isTombstone) currentDoc.liveRecords.push(record);
    }
  }

  if (documents.length === 0) {
    parseErrors.push({ file: absPath, line: 1, code: 'NO_DOCHEAD', message: '未找到任何 DOCHEAD 文档头' });
  }

  return { filePath: absPath, eol, hasTrailingNewline, rawLines, documents, parseErrors, maxTicket };
}

export function discoverProject(targetPath) {
  const abs = path.resolve(targetPath);
  if (!fs.existsSync(abs)) {
    throw new Eprj3ParseError(`目标路径不存在: ${abs}`, { code: 'PATH_NOT_FOUND', targetPath: abs });
  }
  const stat = fs.statSync(abs);
  let projectDir = null;
  let manifestPath = null;
  const pcbFiles = [];
  const schFiles = [];
  let constraintsPath = null;

  if (stat.isFile()) {
    const ext = path.extname(abs).toLowerCase();
    if (ext === '.eprj3') {
      manifestPath = abs;
      projectDir = path.dirname(abs);
    } else if (ext === '.epcb2') {
      pcbFiles.push(abs);
      projectDir = path.dirname(abs);
    } else {
      throw new Eprj3ParseError(`不支持的目标文件: ${ext}`, { code: 'UNSUPPORTED_TARGET' });
    }
  } else {
    projectDir = abs;
    const entries = fs.readdirSync(abs, { withFileTypes: true });
    const mf = entries.find((e) => e.isFile() && e.name.toLowerCase().endsWith('.eprj3'));
    if (mf) manifestPath = path.join(abs, mf.name);
    const cf = entries.find((e) => e.isFile() && e.name.toLowerCase() === 'layout-constraints.json');
    if (cf) constraintsPath = path.join(abs, cf.name);
  }

  if (projectDir && (manifestPath || stat.isDirectory())) {
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (ext === '.epcb2') pcbFiles.push(full);
          else if (ext === '.esch2') schFiles.push(full);
        }
      }
    };
    walk(projectDir);
  }

  let manifest = null;
  const manifestErrors = [];
  if (manifestPath) {
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch (err) {
      manifestErrors.push({ file: manifestPath, line: 1, code: 'INVALID_MANIFEST_JSON', message: err.message });
    }
  }

  let constraints = null;
  if (constraintsPath) {
    try {
      constraints = JSON.parse(fs.readFileSync(constraintsPath, 'utf8'));
    } catch (err) {
      manifestErrors.push({ file: constraintsPath, line: 1, code: 'INVALID_CONSTRAINTS_JSON', message: err.message });
    }
  }

  pcbFiles.sort();
  schFiles.sort();
  return {
    projectDir,
    manifestPath,
    manifest,
    constraintsPath,
    constraints,
    manifestErrors,
    projectName: manifest?.name || path.basename(projectDir || abs),
    pcbFiles,
    schFiles,
  };
}

export function loadProject(targetPath) {
  const d = discoverProject(targetPath);
  const pcbs = d.pcbFiles.map((f) => parseRecordStreamFile(f));
  const schematics = d.schFiles.map((f) => parseRecordStreamFile(f));
  const parseErrors = [
    ...d.manifestErrors,
    ...pcbs.flatMap((p) => p.parseErrors),
    ...schematics.flatMap((s) => s.parseErrors),
  ];
  return { ...d, pcbs, schematics, parseErrors };
}
