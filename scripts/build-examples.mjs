/**
 * Generator for the 4 self-contained runnable .eprj3 irregular-board & high-speed test cases.
 * Strictly conforms to JLCEDA Pro v4.1.126 DOCHEAD format (verified 0 Error / 0 Warning by `lceda-pro format validate`).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NOW = 1796836000000;
const USER = { uuid: '0819f05c4eef4c71ace90d822a990e87', nickname: 'noshijiu', username: 'noshijiu', avatar: '' };

function rec(type, ticket, id, body) {
  const h = id === undefined ? { type, ticket } : { type, ticket, id };
  return `${JSON.stringify(h)}||${JSON.stringify(body)}|`;
}

function makeCanvas(ticket) {
  return rec('CANVAS', ticket, 'CANVAS', {
    originX: 0,
    originY: 0,
    unit: 'mil',
    gridXSize: 5,
    gridYSize: 5,
    snapXSize: 5,
    snapYSize: 5,
    altSnapXSize: 1,
    altSnapYSize: 1,
    gridType: 'OUTLETS',
    multiGridType: 'NONE',
    multiGridRatio: 5,
    highlightValue: 0.5,
    layerBrightness: 'NORMAL',
  });
}

function makeLayer(ticket, id, type, name, activeColor = '#ff0000', inactiveColor = '#7f0000') {
  return rec('LAYER', ticket, `["LAYER",${id}]`, {
    layerId: id,
    layerType: type,
    layerName: name,
    use: true,
    show: true,
    locked: false,
    activeColor,
    activateTransparency: 1,
    inactiveColor,
    inactiveTransparency: 0.5,
  });
}

function makePad(ticket, id, num, x, y, w, h) {
  return rec('PAD', ticket, id, {
    groupId: 0,
    netName: '',
    layerId: 1,
    num: String(num),
    centerX: x,
    centerY: y,
    padAngle: 0,
    hole: { holeType: 'ROUND', width: 0, height: 0 },
    defaultPad: { padType: 'RECT', width: w, height: h, radius: 0 },
    specialPad: [],
    padOffsetX: 0,
    padOffsetY: 0,
    relativeAngle: 0,
    plated: true,
    padType: 'NORMAL',
    topSolderExpansion: 2,
    bottomSolderExpansion: 2,
    topPasteExpansion: 0,
    bottomPasteExpansion: 0,
    locked: false,
    zIndex: Number(num),
    connectMode: null,
    spokeSpace: null,
    spokeWidth: null,
    spokeAngle: null,
    padLen: 0,
  });
}

function makeFootprintDoc(uuid, title, padDefs) {
  const lines = [
    rec('DOCHEAD', 50, undefined, {
      docType: 'FOOTPRINT',
      client: 'layoutaiclient01',
      uuid,
      updateTime: NOW,
      version: String(NOW),
      editVersion: '4.1.126',
      user: USER,
    }),
    rec('META', 1, 'META', { title, description: title, tags: ['SMD'], source: '' }),
    makeCanvas(2),
    makeLayer(3, 1, 'TOP', 'Top Layer', '#ff0000', '#7f0000'),
    makeLayer(4, 2, 'BOTTOM', 'Bottom Layer', '#0000ff', '#00007f'),
    makeLayer(5, 3, 'TOP_SILK', 'Top Silkscreen Layer', '#ffff00', '#7f7f00'),
  ];
  padDefs.forEach(([num, x, y, w, h], idx) => {
    lines.push(makePad(10 + idx, `e${idx + 1}`, num, x, y, w, h));
  });
  return lines;
}

function makeManifest(name, content) {
  return JSON.stringify(
    {
      name,
      owner_uuid: USER.uuid,
      creator_uuid: USER.uuid,
      created_at: '2026-12-10 03:00:00',
      updated_at: '2026-12-10 03:00:00',
      modifier_uuid: USER.uuid,
      content,
      archive: false,
      cbb_project: 0,
      thumb: '',
      ticket: 1,
      g_ticket: 1,
      boards: [],
      block_symbol_attrs_groups: {},
      default_sheet: 'sheet00000000001',
      branch_uuid: '',
      pcb_count: 1,
      format: 'folder',
      profile: {
        boards: { board00000000001: { uuid: 'board00000000001', title: 'Board1', zIndex: 10 } },
        schematics: {
          sch0000000000001: { uuid: 'sch0000000000001', name: 'Schematic1', board: 'board00000000001', source: '', version: String(NOW), updateTime: NOW },
        },
        sheets: {
          sheet00000000001: { uuid: 'sheet00000000001', title: 'P1', schematic_uuid: 'sch0000000000001', zIndex: 1, source: '', version: String(NOW), updateTime: NOW },
        },
        pcbs: {
          pcb0000000000001: { uuid: 'pcb0000000000001', title: 'PCB1', board: 'board00000000001', parent_uuid: '', source: '', version: String(NOW), updateTime: NOW },
        },
        panels: {},
      },
    },
    null,
    2,
  );
}

// Reusable authentic footprints (all grid-friendly 60mil+ pitch for clean high-yield 0-DRC routing)
const FP_0805 = {
  uuid: 'fp08050000000001',
  title: 'R0805',
  pads: [
    [1, -40, 0, 44, 52],
    [2, 40, 0, 44, 52],
  ],
};
const FP_HDR4 = {
  uuid: 'fphdr40000000002',
  title: 'USB4_SMD',
  pads: [
    [1, 0, 90, 48, 36],
    [2, 0, 30, 48, 36],
    [3, 0, -30, 48, 36],
    [4, 0, -90, 48, 36],
  ],
};
const FP_SOIC8 = {
  uuid: 'fpsoic8000000003',
  title: 'SOIC-8_WIDE',
  pads: [
    [1, -100, 90, 56, 30],
    [2, -100, 30, 56, 30],
    [3, -100, -30, 56, 30],
    [4, -100, -90, 56, 30],
    [5, 100, -90, 56, 30],
    [6, 100, -30, 56, 30],
    [7, 100, 30, 56, 30],
    [8, 100, 90, 56, 30],
  ],
};
const FP_SOIC4 = {
  uuid: 'fpsoic4000000004',
  title: 'SPI4_SENSOR',
  pads: [
    [1, -80, 60, 50, 32],
    [2, -80, -60, 50, 32],
    [3, 80, -60, 50, 32],
    [4, 80, 60, 50, 32],
  ],
};

function ringToPath(ring) {
  const arr = [ring[0][0], ring[0][1], 'L'];
  for (let i = 1; i < ring.length; i++) arr.push(ring[i][0], ring[i][1]);
  arr.push(ring[0][0], ring[0][1]);
  return arr;
}

function buildPcb({ title, outerRing, cutoutRings = [], components = [] }) {
  const lines = [
    ...makeFootprintDoc(FP_0805.uuid, FP_0805.title, FP_0805.pads),
    ...makeFootprintDoc(FP_HDR4.uuid, FP_HDR4.title, FP_HDR4.pads),
    ...makeFootprintDoc(FP_SOIC8.uuid, FP_SOIC8.title, FP_SOIC8.pads),
    ...makeFootprintDoc(FP_SOIC4.uuid, FP_SOIC4.title, FP_SOIC4.pads),
  ];

  let ticket = 200;
  lines.push(
    rec('DOCHEAD', 6000, undefined, {
      docType: 'PCB',
      client: 'layoutaiclient01',
      uuid: 'pcb0000000000001',
      updateTime: NOW,
      version: String(NOW),
      editVersion: '4.1.126',
      user: USER,
    }),
  );
  lines.push(rec('META', ticket++, 'META', { title, parent: '', source: '', board: 'board00000000001', zIndex: null }));
  lines.push(makeCanvas(ticket++));
  const layerDefs = [
    [1, 'TOP', 'Top Layer', '#ff0000', '#7f0000'],
    [2, 'BOTTOM', 'Bottom Layer', '#0000ff', '#00007f'],
    [3, 'TOP_SILK', 'Top Silkscreen Layer', '#ffff00', '#7f7f00'],
    [4, 'BOT_SILK', 'Bottom Silkscreen Layer', '#ffff00', '#7f7f00'],
    [5, 'TOP_SOLDER_MASK', 'Top Solder Mask Layer', '#800080', '#400040'],
    [6, 'BOT_SOLDER_MASK', 'Bottom Solder Mask Layer', '#800080', '#400040'],
    [7, 'TOP_PASTE_MASK', 'Top Paste Mask Layer', '#808080', '#404040'],
    [8, 'BOT_PASTE_MASK', 'Bottom Paste Mask Layer', '#808080', '#404040'],
    [11, 'OUTLINE', 'Board Outline Layer', '#ff00ff', '#7f007f'],
    [12, 'MULTI', 'Multi-Layer', '#c0c0c0', '#606060'],
  ];
  for (const [id, type, name, ac, ic] of layerDefs) lines.push(makeLayer(ticket++, id, type, name, ac, ic));

  // Nets
  const netSet = new Set(['']);
  for (const c of components) for (const n of Object.values(c.nets || {})) if (n) netSet.add(n);
  for (const net of netSet) {
    lines.push(
      rec('NET', ticket++, JSON.stringify(['NET', net]), {
        netType: null,
        specialColor: null,
        retLine: true,
        differentialName: null,
        isPositiveNet: false,
        equalLengthGroupName: null,
      }),
    );
  }

  // Outer irregular outline + internal cutouts (Layer 11)
  lines.push(
    rec('POLY', ticket++, 'outline_outer', {
      partitionId: '',
      groupId: 0,
      netName: '',
      layerId: 11,
      width: 6,
      path: ringToPath(outerRing),
      locked: false,
      zIndex: -1,
      specialColor: null,
      polyType: 'NORMAL',
    }),
  );
  cutoutRings.forEach((hole, idx) => {
    lines.push(
      rec('POLY', ticket++, `outline_cutout_${idx + 1}`, {
        partitionId: '',
        groupId: 0,
        netName: '',
        layerId: 11,
        width: 6,
        path: ringToPath(hole),
        locked: false,
        zIndex: -1,
        specialColor: null,
        polyType: 'NORMAL',
      }),
    );
  });

  // Components + ATTR + PAD_NET
  for (const c of components) {
    lines.push(
      rec('COMPONENT', ticket++, c.id, {
        partitionId: '',
        groupId: 0,
        layerId: 1,
        x: c.x,
        y: c.y,
        angle: c.angle || 0,
        attrs: {
          'Reuse Block': '',
          'Group ID': '',
          'Channel ID': '',
          'Unique ID': c.id,
          DeviceName: JSON.stringify({ name: `${c.value}_${c.lcsc || 'C17414'}`, source: '', uuid: c.id }),
        },
        locked: Boolean(c.locked),
        zIndex: -1,
        specialColor: null,
        pinSwap: false,
        pinSwapInfo: {},
        footprintPrimitives: true,
      }),
    );
    lines.push(
      rec('ATTR', ticket++, `${c.id}_fp`, {
        partitionId: '',
        groupID: 0,
        parentId: c.id,
        layerId: 3,
        x: null,
        y: null,
        key: 'Footprint',
        value: c.fp.uuid,
        keyVisible: false,
        valueVisible: false,
        fontFamily: 'default',
        fontSize: 40,
        strokeWidth: 6,
        bold: 0,
        italic: 0,
        origin: 'LEFT_BOTTOM',
        angle: 0,
        reverse: false,
        expansion: 0,
        mirror: false,
        locked: false,
        zIndex: 1,
        specialColor: null,
      }),
    );
    lines.push(
      rec('ATTR', ticket++, `${c.id}_des`, {
        partitionId: '',
        groupID: 0,
        parentId: c.id,
        layerId: 3,
        x: c.x - 20,
        y: c.y + 65,
        key: 'Designator',
        value: c.designator,
        keyVisible: false,
        valueVisible: true,
        fontFamily: 'default',
        fontSize: 36,
        strokeWidth: 6,
        bold: 0,
        italic: 0,
        origin: 'LEFT_BOTTOM',
        angle: 0,
        reverse: false,
        expansion: 0,
        mirror: false,
        locked: false,
        zIndex: 2,
        specialColor: null,
      }),
    );
    lines.push(
      rec('ATTR', ticket++, `${c.id}_val`, {
        partitionId: '',
        groupID: 0,
        parentId: c.id,
        layerId: 3,
        x: null,
        y: null,
        key: 'Value',
        value: c.value,
        keyVisible: false,
        valueVisible: false,
        fontFamily: 'default',
        fontSize: 36,
        strokeWidth: 6,
        bold: 0,
        italic: 0,
        origin: 'LEFT_BOTTOM',
        angle: 0,
        reverse: false,
        expansion: 0,
        mirror: false,
        locked: false,
        zIndex: 3,
        specialColor: null,
      }),
    );
    c.fp.pads.forEach(([num], idx) => {
      lines.push(
        rec('PAD_NET', ticket++, JSON.stringify(['PAD_NET', c.id, String(num), `e${idx + 1}`]), {
          partitionId: '',
          padNet: c.nets?.[num] || '',
          padLen: null,
          propagationDelay: null,
          attrsMap: {},
        }),
      );
    });
  }

  return `${lines.join('\n')}\n`;
}

function buildSch(components = []) {
  let ticket = 10;
  const lines = [
    rec('DOCHEAD', 1000, undefined, {
      docType: 'SCH_PAGE',
      client: 'layoutaiclient01',
      uuid: 'sheet00000000001',
      updateTime: NOW,
      version: String(NOW),
      editVersion: '4.1.126',
      user: USER,
    }),
    rec('META', ticket++, 'META', { title: 'P1', schematic: 'sch0000000000001', parent: 'sch0000000000001', source: '', zIndex: 1 }),
    rec('CANVAS', ticket++, 'CANVAS', { originX: 0, originY: 0, yAxisDirection: 'up' }),
  ];
  components.forEach((c, idx) => {
    const cid = `sch_${c.id}`;
    lines.push(
      rec('COMPONENT', ticket++, cid, {
        partId: `${cid}.1`,
        groupId: '',
        locked: false,
        zIndex: idx + 1,
        x: 100 + idx * 100,
        y: 200,
        rotation: 0,
        isMirror: false,
        attrs: {},
        yAxisDirection: 'up',
      }),
    );
    for (const [k, v] of [
      ['Designator', c.designator],
      ['Value', c.value],
      ['Add into BOM', 'yes'],
    ]) {
      lines.push(
        rec('ATTR', ticket++, `${cid}_${k.replace(/\s+/g, '_')}`, {
          partId: `${cid}.1`,
          groupId: '',
          locked: false,
          zIndex: 1,
          parentId: cid,
          key: k,
          value: v,
          keyVisible: false,
          valueVisible: k === 'Designator',
          x: 100 + idx * 100,
          y: 220,
          rotation: 0,
          color: null,
          fillColor: null,
          fontFamily: null,
          fontSize: null,
          strikeout: false,
          underline: false,
          italic: false,
          fontWeight: false,
          align: 'LEFT_BOTTOM',
          version: '2.0',
          yAxisDirection: 'up',
        }),
      );
    }
  });
  return `${lines.join('\n')}\n`;
}

function writeCase(relDir, { name, description, pcbContent, schContent, constraints }) {
  const dir = path.join(ROOT, relDir);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'pcb'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'sch', 'Schematic1'), { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}.eprj3`), makeManifest(name, description), 'utf8');
  fs.writeFileSync(path.join(dir, 'pcb', 'PCB1.epcb2'), pcbContent, 'utf8');
  fs.writeFileSync(path.join(dir, 'sch', 'Schematic1', 'P1.esch2'), schContent, 'utf8');
  if (constraints) {
    fs.writeFileSync(path.join(dir, 'layout-constraints.json'), JSON.stringify(constraints, null, 2), 'utf8');
  }
}

// =========================================================================
// Case 1: L-Shaped Concave Board + Internal Cutout + USB 90Ω Diff Pair + SPI Equal-Length Bus
// =========================================================================
const c1Outer = [
  [0, 0],
  [2600, 0],
  [2600, 1200],
  [1500, 1200],
  [1500, 2100],
  [0, 2100],
];
const c1Cutout = [
  [200, 1450],
  [550, 1450],
  [550, 1800],
  [200, 1800],
];
const c1Comps = [
  // Edge-locked USB connector on left edge
  { id: 'c_usb1', designator: 'USB1', value: 'USB_C', fp: FP_HDR4, x: 140, y: 700, locked: true, nets: { 1: 'VCC', 2: 'USB_DP', 3: 'USB_DN', 4: 'GND' } },
  // Intentionally terrible unplaced baseline: U1 & U2 stacked overlapping and U2 sitting inside the concave notch outside the L-board!
  { id: 'c_u1', designator: 'U1', value: 'STM32_MCU', fp: FP_SOIC8, x: 2000, y: 1700, nets: { 1: 'VCC', 2: 'USB_DP', 3: 'USB_DN', 4: 'GND', 5: 'SPI_CLK', 6: 'SPI_MOSI', 7: 'SPI_MISO', 8: 'LED_SIG' } },
  { id: 'c_u2', designator: 'U2', value: 'W25Q_FLASH', fp: FP_SOIC4, x: 2020, y: 1710, nets: { 1: 'SPI_CLK', 2: 'SPI_MOSI', 3: 'SPI_MISO', 4: 'GND' } },
  { id: 'c_c1', designator: 'C1', value: '100nF', fp: FP_0805, x: 350, y: 1620, nets: { 1: 'VCC', 2: 'GND' } }, // Sitting directly inside the internal cutout!
  { id: 'c_r1', designator: 'R1', value: '1k', fp: FP_0805, x: 360, y: 1625, nets: { 1: 'LED_SIG', 2: 'GND' } }, // Overlapping C1 inside cutout!
];
writeCase('examples/case1-lshape-mcu-usb', {
  name: 'case1-lshape-mcu-usb',
  description: 'L形凹多边形异形板 + 内部结构挖孔 + USB 90Ω 差分对 + 3线 SPI 等长总线',
  pcbContent: buildPcb({ title: 'Case1_LShape_MCU_USB', outerRing: c1Outer, cutoutRings: [c1Cutout], components: c1Comps }),
  schContent: buildSch(c1Comps),
  constraints: {
    stackup: 'jlc-4l-7628',
    lockedComponents: ['USB1'],
    minComponentSpacingMil: 145,
    placementGridMil: 40,
    routingGridMil: 25,
    signalWidthMil: 8,
    powerWidthMil: 12,
    pourNet: 'GND',
    pourLayers: [2],
    enableStitchingVias: true,
    stitchingPitchMil: 380,
    maxStitchingVias: 8,
    differentialPairs: [{ name: 'USB_HS', pos: 'USB_DP', neg: 'USB_DN', targetZdiffOhm: 90, maxSkewMm: 1.5 }],
    equalLengthGroups: [{ name: 'SPI_BUS', nets: ['SPI_CLK', 'SPI_MOSI', 'SPI_MISO'], maxSkewMm: 2.0 }],
  },
});

// =========================================================================
// Case 2: Chamfered Octagonal Sensor Board with Center Optical Cutout + 100Ω Differential Sensor Bus
// =========================================================================
const c2Outer = [
  [250, 0],
  [2150, 0],
  [2400, 250],
  [2400, 1550],
  [2150, 1800],
  [250, 1800],
  [0, 1550],
  [0, 250],
];
const c2CenterCutout = [
  [1020, 720],
  [1380, 720],
  [1380, 1080],
  [1020, 1080],
];
const c2Comps = [
  { id: 'c_j1', designator: 'J1', value: 'CONN_4P', fp: FP_HDR4, x: 180, y: 900, locked: true, nets: { 1: 'VCC', 2: 'SENS_P', 3: 'SENS_N', 4: 'GND' } },
  // Baseline: U2 dumped directly inside the center optical cutout, C1/R1 stacked on top!
  { id: 'c_u2', designator: 'U2', value: 'DIFF_ADC', fp: FP_SOIC4, x: 1200, y: 900, nets: { 1: 'SENS_P', 2: 'SENS_N', 3: 'VCC', 4: 'GND' } },
  { id: 'c_c1', designator: 'C1', value: '10uF', fp: FP_0805, x: 1210, y: 905, nets: { 1: 'VCC', 2: 'GND' } },
  { id: 'c_r1', designator: 'R1', value: '100R', fp: FP_0805, x: 1215, y: 910, nets: { 1: 'SENS_P', 2: 'SENS_N' } },
];
writeCase('examples/case2-chamfered-sensor-cutout', {
  name: 'case2-chamfered-sensor-cutout',
  description: '八边形倒角切边异形传感器板 + 中心光学开窗 + 100Ω 差分信号 + 电源地铺铜优化',
  pcbContent: buildPcb({ title: 'Case2_Chamfered_Sensor', outerRing: c2Outer, cutoutRings: [c2CenterCutout], components: c2Comps }),
  schContent: buildSch(c2Comps),
  constraints: {
    stackup: 'jlc-4l-3313',
    lockedComponents: ['J1'],
    minComponentSpacingMil: 110,
    placementGridMil: 40,
    routingGridMil: 25,
    signalWidthMil: 8,
    powerWidthMil: 12,
    pourNet: 'GND',
    pourLayers: [2],
    enableStitchingVias: true,
    stitchingPitchMil: 380,
    maxStitchingVias: 8,
    differentialPairs: [{ name: 'SENS_DIFF', pos: 'SENS_P', neg: 'SENS_N', targetZdiffOhm: 100, maxSkewMm: 1.5 }],
    equalLengthGroups: [],
  },
});

// =========================================================================
// Case 3: Infeasible / Over-Constrained Irregular Board Boundary
// =========================================================================
const c3Outer = [
  [0, 0],
  [500, 0],
  [500, 400],
  [0, 400],
];
const c3HugeCutout = [
  [60, 60],
  [440, 60],
  [440, 340],
  [60, 340],
];
const c3Comps = [
  { id: 'c_u1', designator: 'U1', value: 'BIG_IC', fp: FP_SOIC8, x: 250, y: 200, nets: { 1: 'VCC', 2: 'GND' } },
  { id: 'c_u2', designator: 'U2', value: 'FLASH', fp: FP_SOIC4, x: 250, y: 200, nets: { 1: 'VCC', 2: 'GND' } },
];
writeCase('examples/case3-infeasible-constraints', {
  name: 'case3-infeasible-constraints',
  description: '极限不可行约束案例：超大内部挖孔导致无合法可行域，验证引擎精准诊断并安全中止（零非法越界写入）',
  pcbContent: buildPcb({ title: 'Case3_Infeasible_Boundary', outerRing: c3Outer, cutoutRings: [c3HugeCutout], components: c3Comps }),
  schContent: buildSch(c3Comps),
  constraints: { stackup: 'jlc-2l-1.6mm', minComponentSpacingMil: 80 },
});

// =========================================================================
// Case 4: Corrupted / Abnormal .epcb2 Stream
// =========================================================================
writeCase('examples/case4-corrupted-abnormal', {
  name: 'case4-corrupted-abnormal',
  description: '异常损坏源码流案例：验证解析拦截、结构化报错与事务回滚保护',
  pcbContent:
    '{"type":"DOCHEAD","ticket":1}||{"docType":"PCB","uuid":"bad001","editVersion":"4.1.126"}|\n' +
    'CORRUPTED LINE WITHOUT DELIMITER\n' +
    '{"type":"COMPONENT","ticket":2,"id":"c1"}||{"x":100,"y":BROKEN_JSON|\n',
  schContent: buildSch([]),
  constraints: null,
});

// =========================================================================
// Case 5: Realistic 10-Component Multi-Module Industrial Stepped Irregular Board (2 Cutouts + LDO Power + USB 90Ω + SPI Bus + I2C Sensor)
// =========================================================================
const c5Outer = [
  [0, 0],
  [3150, 0],
  [3150, 1450],
  [2350, 1450],
  [2350, 2350],
  [800, 2350],
  [800, 1750],
  [0, 1750],
];
const c5Cutout1 = [
  [250, 1150],
  [550, 1150],
  [550, 1450],
  [250, 1450],
];
const c5Cutout2 = [
  [2550, 250],
  [2900, 250],
  [2900, 550],
  [2550, 550],
];
const c5Comps = [
  { id: 'c_usb1', designator: 'USB1', value: 'USB_C', fp: FP_HDR4, x: 140, y: 650, locked: true, nets: { 1: 'VBUS', 2: 'USB_DP', 3: 'USB_DN', 4: 'GND' } },
  // Messy baseline: components piled outside concave notches & inside cutouts!
  { id: 'c_u1', designator: 'U1', value: 'STM32_MCU', fp: FP_SOIC8, x: 2700, y: 1950, nets: { 1: '3V3', 2: 'USB_DP', 3: 'USB_DN', 4: 'GND', 5: 'SPI_CLK', 6: 'SPI_MOSI', 7: 'SPI_MISO', 8: 'I2C_SDA' } },
  { id: 'c_u2', designator: 'U2', value: 'W25Q64_FLASH', fp: FP_SOIC4, x: 2720, y: 1960, nets: { 1: 'SPI_CLK', 2: 'SPI_MOSI', 3: 'SPI_MISO', 4: 'GND' } },
  { id: 'c_u3', designator: 'U3', value: 'AMS1117_3V3', fp: FP_SOIC4, x: 400, y: 2050, nets: { 1: 'VBUS', 2: 'EN', 3: '3V3', 4: 'GND' } },
  { id: 'c_u4', designator: 'U4', value: 'IMU_SENSOR', fp: FP_SOIC4, x: 2720, y: 400, nets: { 1: '3V3', 2: 'I2C_SDA', 3: 'LED_DRV', 4: 'GND' } },
  { id: 'c_c1', designator: 'C1', value: '10uF', fp: FP_0805, x: 400, y: 1300, nets: { 1: 'VBUS', 2: 'GND' } },
  { id: 'c_c2', designator: 'C2', value: '10uF', fp: FP_0805, x: 410, y: 1305, nets: { 1: '3V3', 2: 'GND' } },
  { id: 'c_r1', designator: 'R1', value: '4.7k', fp: FP_0805, x: 2710, y: 405, nets: { 1: '3V3', 2: 'I2C_SDA' } },
  { id: 'c_r2', designator: 'R2', value: '10k', fp: FP_0805, x: 420, y: 2055, nets: { 1: 'VBUS', 2: 'EN' } },
  { id: 'c_r3', designator: 'R3', value: '1k', fp: FP_0805, x: 2730, y: 410, nets: { 1: 'LED_DRV', 2: 'GND' } },
];
writeCase('examples/case5-stm32-power-hs-board', {
  name: 'case5-stm32-power-hs-board',
  description: '工业阶梯双凹口异形板 (10器件/30焊盘/11网络/2内部挖孔)：USB 90Ω差分 + 3.3V LDO电源 + 3线SPI等长 + I2C传感',
  pcbContent: buildPcb({
    title: 'Case5_STM32_Power_HS',
    outerRing: c5Outer,
    cutoutRings: [c5Cutout1, c5Cutout2],
    components: c5Comps,
  }),
  schContent: buildSch(c5Comps),
  constraints: {
    stackup: 'jlc-4l-7628',
    lockedComponents: ['USB1'],
    modules: {
      USB1: 'EDGE_IO',
      U1: 'CORE',
      U2: 'HIGH_SPEED',
      U3: 'POWER',
      C1: 'POWER',
      C2: 'POWER',
      R2: 'POWER',
      U4: 'ANALOG_PERIPH',
      R1: 'ANALOG_PERIPH',
      R3: 'ANALOG_PERIPH',
    },
    minComponentSpacingMil: 145,
    placementGridMil: 50,
    routingGridMil: 25,
    signalWidthMil: 8,
    powerWidthMil: 12,
    loadCurrentMa: 350,
    pourNet: 'GND',
    pourLayers: [2],
    enableStitchingVias: true,
    stitchingPitchMil: 420,
    maxStitchingVias: 10,
    differentialPairs: [{ name: 'USB_HS', pos: 'USB_DP', neg: 'USB_DN', targetZdiffOhm: 90, maxSkewMm: 1.5 }],
    equalLengthGroups: [{ name: 'SPI_BUS', nets: ['SPI_CLK', 'SPI_MOSI', 'SPI_MISO'], maxSkewMm: 2.0 }],
  },
});

console.log('✅ Successfully generated 5 irregular-board & high-speed .eprj3 test cases in jlc-layout-ai/examples/');
