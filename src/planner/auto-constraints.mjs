/**
 * Automatic High-Speed & Layout Constraint Discovery Engine.
 * Allows `jlc-layout-ai` to work out-of-the-box on ANY real JLCEDA Pro `.eprj3` project
 * even when no manual `layout-constraints.json` is provided.
 */

const DIFF_PATTERNS = [
  { posRe: /^(.+?)[_-]?DP(\d*)$/i, negBuild: (m) => `${m[1]}_DN${m[2]}`, altNeg: (m) => `${m[1]}DN${m[2]}`, defaultZ: 90, kind: 'USB' },
  { posRe: /^(DP\d*)$/i, negBuild: (m) => m[1].replace(/^DP/i, 'DN'), defaultZ: 90, kind: 'USB' },
  { posRe: /^(.+?)[_-]?D\+$/i, negBuild: (m) => `${m[1]}_D-`, altNeg: (m) => `${m[1]}D-`, defaultZ: 90, kind: 'USB' },
  { posRe: /^(.+?)[_-]P$/i, negBuild: (m) => `${m[1]}_N`, altNeg: (m) => `${m[1]}-N`, defaultZ: 100, kind: 'DIFF' },
  { posRe: /^(.+?)\+$/i, negBuild: (m) => `${m[1]}-`, defaultZ: 100, kind: 'DIFF' },
  { posRe: /^(CAN\d*)[_-]?H$/i, negBuild: (m) => `${m[1]}_L`, altNeg: (m) => `${m[1]}L`, defaultZ: 120, kind: 'CAN' },
  { posRe: /^(RS485\d*)[_-]?A$/i, negBuild: (m) => `${m[1]}_B`, altNeg: (m) => `${m[1]}B`, defaultZ: 120, kind: 'RS485' },
];

const BUS_PREFIXES = [
  { prefix: 'SPI', re: /^SPI\d*[_-]?(CLK|SCK|SCLK|MOSI|MISO|IO\d+)$/i, maxSkewMm: 1.5 },
  { prefix: 'QSPI', re: /^QSPI\d*[_-]?(CLK|SCK|IO\d+|D\d+)$/i, maxSkewMm: 1.0 },
  { prefix: 'SDIO', re: /^SD(IO)?\d*[_-]?(CLK|CMD|D\d+)$/i, maxSkewMm: 1.0 },
  { prefix: 'I2S', re: /^I2S\d*[_-]?(BCLK|LRCLK|WS|SD|DIN|DOUT)$/i, maxSkewMm: 2.0 },
];

export function inferConstraintsFromPcb(pcb) {
  const activeNets = [...pcb.nets.entries()]
    .filter(([, pads]) => pads.length >= 2)
    .map(([name]) => name);
  const netSet = new Set(activeNets);
  const netByUpper = new Map(activeNets.map((n) => [n.toUpperCase(), n]));

  // 1. Auto-detect Differential Pairs
  const differentialPairs = [];
  const usedDiffNets = new Set();
  for (const net of activeNets) {
    if (usedDiffNets.has(net)) continue;
    for (const pat of DIFF_PATTERNS) {
      const m = net.match(pat.posRe);
      if (!m) continue;
      const cand1 = pat.negBuild(m);
      const cand2 = pat.altNeg ? pat.altNeg(m) : null;
      const matchedNeg = netByUpper.get(cand1.toUpperCase()) || (cand2 ? netByUpper.get(cand2.toUpperCase()) : null);
      if (matchedNeg && matchedNeg !== net && !usedDiffNets.has(matchedNeg)) {
        const baseName = (m[1] || net).replace(/[_-]+$/, '').toUpperCase();
        const isUsb = /USB|DP|D\+/i.test(net);
        differentialPairs.push({
          name: `${baseName}_DIFF`,
          pos: net,
          neg: matchedNeg,
          targetZdiffOhm: isUsb ? 90 : pat.defaultZ,
          maxSkewMm: 1.5,
          autoDetected: true,
        });
        usedDiffNets.add(net);
        usedDiffNets.add(matchedNeg);
        break;
      }
    }
  }

  // 2. Auto-detect High-Speed Equal-Length Bus Groups
  const equalLengthGroups = [];
  for (const bus of BUS_PREFIXES) {
    const matched = activeNets.filter((n) => !usedDiffNets.has(n) && bus.re.test(n));
    if (matched.length >= 2) {
      equalLengthGroups.push({
        name: `${bus.prefix}_BUS`,
        nets: matched.sort(),
        maxSkewMm: bus.maxSkewMm,
        autoDetected: true,
      });
    }
  }

  // 3. Auto-detect locked edge connectors & ground net
  const lockedComponents = pcb.components
    .filter((c) => c.locked || /^(USB|USBC|J|CON|CN|TYPEC)\d*$/i.test(c.designator))
    .map((c) => c.designator);

  const pourNet = netSet.has('GND') ? 'GND' : activeNets.find((n) => /^A?P?GND$/i.test(n)) || 'GND';
  const hasHighSpeed = differentialPairs.length > 0 || equalLengthGroups.length > 0;
  const recommendedStackup = hasHighSpeed ? 'jlc-4l-7628' : 'jlc-2l-1.6mm';

  return {
    stackup: recommendedStackup,
    autoInferred: true,
    lockedComponents,
    minComponentSpacingMil: 110,
    placementGridMil: 50,
    routingGridMil: 25,
    signalWidthMil: 8,
    powerWidthMil: 12,
    loadCurrentMa: 300,
    pourNet,
    pourLayers: [2],
    enableStitchingVias: true,
    stitchingPitchMil: 380,
    maxStitchingVias: 8,
    differentialPairs,
    equalLengthGroups,
  };
}
