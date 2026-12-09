/**
 * JLCPCB Real Stackup Profiles & Microstrip / Differential-Pair Transmission-Line Physics Engine.
 *
 * Uses Hammerstad-Jensen microstrip equations + coupled-line differential impedance approximation
 * to solve trace width/spacing for target Z0/Zdiff and extract exact per-net parasitic R, L, C & timing delay.
 */

import { milToMm, mmToMil, round } from './units.mjs';

const C0_MM_PER_PS = 0.299792458; // Speed of light in vacuum: 0.29979 mm/ps
const COPPER_RESISTIVITY_OHM_MM = 1.68e-5; // Pure annealed copper @ 20°C (ohm·mm)

export const JLCPCB_STACKUPS = {
  'jlc-2l-1.6mm': {
    id: 'jlc-2l-1.6mm',
    name: '嘉立创 2层 1.6mm 标准 FR-4 (1oz)',
    layers: 2,
    boardThicknessMm: 1.6,
    er: 4.5,
    dielectricHeightMm: 1.52, // Core height between Top & Bottom
    copperThicknessMm: 0.035, // 1 oz
    minTraceWidthMm: 0.1524,  // 6 mil
    minClearanceMm: 0.1524,   // 6 mil
    minViaDrillMm: 0.30,
    minViaDiameterMm: 0.55,
    minEdgeClearanceMm: 0.40,
    pourEdgeClearanceMm: 0.35,
  },
  'jlc-4l-7628': {
    id: 'jlc-4l-7628',
    name: '嘉立创 4层 JLC04161H-7628 阻抗叠层 (1oz/0.5oz)',
    layers: 4,
    boardThicknessMm: 1.6,
    er: 4.4,
    dielectricHeightMm: 0.2104, // Prepreg 7628 between L1 and L2(GND)
    copperThicknessMm: 0.035,   // 1 oz outer
    minTraceWidthMm: 0.1016,    // 4 mil
    minClearanceMm: 0.1016,     // 4 mil
    minViaDrillMm: 0.20,
    minViaDiameterMm: 0.45,
    minEdgeClearanceMm: 0.35,
    pourEdgeClearanceMm: 0.30,
  },
  'jlc-4l-3313': {
    id: 'jlc-4l-3313',
    name: '嘉立创 4层 JLC04161H-3313 高速细线叠层 (1oz/0.5oz)',
    layers: 4,
    boardThicknessMm: 1.6,
    er: 4.05,
    dielectricHeightMm: 0.0994, // Prepreg 3313 between L1 and L2(GND)
    copperThicknessMm: 0.035,
    minTraceWidthMm: 0.0889,    // 3.5 mil
    minClearanceMm: 0.0889,     // 3.5 mil
    minViaDrillMm: 0.20,
    minViaDiameterMm: 0.40,
    minEdgeClearanceMm: 0.30,
    pourEdgeClearanceMm: 0.30,
  },
};

export function getStackup(id = 'jlc-4l-7628') {
  const s = JLCPCB_STACKUPS[id];
  if (!s) {
    throw new Error(`未知叠层 "${id}"，可选叠层: ${Object.keys(JLCPCB_STACKUPS).join(', ')}`);
  }
  return {
    ...s,
    minTraceWidthMil: mmToMil(s.minTraceWidthMm),
    minClearanceMil: mmToMil(s.minClearanceMm),
    minViaDrillMil: mmToMil(s.minViaDrillMm),
    minViaDiameterMil: mmToMil(s.minViaDiameterMm),
    minEdgeClearanceMil: mmToMil(s.minEdgeClearanceMm),
    pourEdgeClearanceMil: mmToMil(s.pourEdgeClearanceMm),
  };
}

export function listStackups() {
  return Object.values(JLCPCB_STACKUPS);
}

/**
 * Hammerstad-Jensen microstrip single-ended impedance Z0 (ohm) and effective dielectric constant ε_eff.
 */
export function computeMicrostripPhysics(widthMm, stackup) {
  const h = stackup.dielectricHeightMm;
  const er = stackup.er;
  const t = stackup.copperThicknessMm;
  const wEff = Math.max(0.05, widthMm + (t / Math.PI) * Math.log(1 + (4 * Math.E) / ((t / h) * (1 / Math.tanh(Math.sqrt(6.517 * (widthMm / h)))) ** 2)));
  const u = wEff / h;

  const a = 1 + (1 / 49) * Math.log((u ** 4 + (u / 52) ** 2) / (u ** 4 + 0.432)) + (1 / 18.7) * Math.log(1 + (u / 18.1) ** 3);
  const b = 0.564 * ((er - 0.9) / (er + 3)) ** 0.053;
  const erEff = (er + 1) / 2 + ((er - 1) / 2) * (1 + 10 / u) ** (-a * b);

  const f1 = 6 + (2 * Math.PI - 6) * Math.exp(-((30.666 / u) ** 0.7528));
  const z0 = (60 / Math.sqrt(erEff)) * Math.log(f1 / u + Math.sqrt(1 + (2 / u) ** 2));

  // Propagation delay in ps/mm: t_pd = sqrt(erEff) / c0
  const delayPsPerMm = Math.sqrt(erEff) / C0_MM_PER_PS;

  // Per-cm parasitic capacitance (pF/cm) and inductance (nH/cm) from Z0 and t_pd:
  // t_pd(s/m) = sqrt(L*C), Z0 = sqrt(L/C) => C = t_pd / Z0, L = t_pd * Z0
  const delayPsPerCm = delayPsPerMm * 10;
  const cPfPerCm = delayPsPerCm / z0;
  const lNhPerCm = (delayPsPerCm * z0) / 1000;

  // DC Resistance per mm (mOhm/mm)
  const rMohmPerMm = (COPPER_RESISTIVITY_OHM_MM / (widthMm * t)) * 1000;

  return {
    z0Ohm: round(z0, 2),
    erEff: round(erEff, 3),
    delayPsPerMm: round(delayPsPerMm, 3),
    cPfPerCm: round(cPfPerCm, 3),
    lNhPerCm: round(lNhPerCm, 3),
    rMohmPerMm: round(rMohmPerMm, 3),
  };
}

/**
 * Coupled edge-coupled microstrip differential impedance Zdiff (ohm) approximation (IPC-2141 / Wadell).
 */
export function computeDiffImpedance(widthMm, spacingMm, stackup) {
  const single = computeMicrostripPhysics(widthMm, stackup);
  const h = stackup.dielectricHeightMm;
  const coupling = 0.48 * Math.exp(-0.96 * (spacingMm / h));
  const zDiff = 2 * single.z0Ohm * (1 - coupling);
  return {
    ...single,
    zDiffOhm: round(zDiff, 2),
    couplingFactor: round(coupling, 4),
  };
}

/**
 * Solve trace width (mil) and edge-to-edge gap (mil) for a target differential impedance (e.g. 90 ohm USB, 100 ohm LVDS).
 * Respects stackup manufacturing minTraceWidth and minClearance.
 */
export function solveDiffPairGeometry(targetZdiffOhm, stackup) {
  const minW = stackup.minTraceWidthMm;
  const minS = Math.max(stackup.minClearanceMm, 0.1524); // >= 6 mil gap for robust 2L/4L fab
  let best = null;

  for (let sMm = minS; sMm <= 0.45; sMm += 0.025) {
    // Binary search width wMm in [minW, 0.80]
    let lo = minW;
    let hi = 0.80;
    for (let iter = 0; iter < 24; iter++) {
      const mid = (lo + hi) / 2;
      const { zDiffOhm } = computeDiffImpedance(mid, sMm, stackup);
      if (zDiffOhm > targetZdiffOhm) lo = mid;
      else hi = mid;
    }
    const wMm = round((lo + hi) / 2, 3);
    const sRounded = round(sMm, 3);
    const phys = computeDiffImpedance(wMm, sRounded, stackup);
    const err = Math.abs(phys.zDiffOhm - targetZdiffOhm);
    if (!best || err < best.err) {
      best = {
        err,
        widthMm: wMm,
        spacingMm: sRounded,
        widthMil: round(mmToMil(wMm), 2),
        spacingMil: round(mmToMil(sRounded), 2),
        pitchMil: round(mmToMil(wMm + sRounded), 2),
        achievedZdiffOhm: phys.zDiffOhm,
        delayPsPerMm: phys.delayPsPerMm,
      };
    }
    if (err < 0.5) break;
  }

  return best;
}

/**
 * Compute total electrical parasitics for a routed net consisting of trace segments (mil) and vias.
 */
export function computeNetParasitics(traces, viaCount, stackup) {
  let totalLenMm = 0;
  let totalRMohm = 0;
  let totalCPf = 0;
  let totalLNh = 0;
  let totalDelayPs = 0;

  for (const t of traces) {
    const lenMm = milToMm(Math.hypot(t.endX - t.startX, t.endY - t.startY));
    const wMm = Math.max(0.08, milToMm(t.width));
    const phys = computeMicrostripPhysics(wMm, stackup);
    totalLenMm += lenMm;
    totalRMohm += phys.rMohmPerMm * lenMm;
    totalCPf += phys.cPfPerCm * (lenMm / 10);
    totalLNh += phys.lNhPerCm * (lenMm / 10);
    totalDelayPs += phys.delayPsPerMm * lenMm;
  }

  // Add standard through-hole via parasitics (~0.35 pF, ~0.6 nH, ~1.5 mOhm, ~6 ps per via)
  const viaC = viaCount * 0.35;
  const viaL = viaCount * 0.6;
  const viaR = viaCount * 1.5;
  const viaDelay = viaCount * 6.0;

  return {
    lengthMm: round(totalLenMm, 3),
    viaCount,
    rDcMohm: round(totalRMohm + viaR, 2),
    cTotalPf: round(totalCPf + viaC, 3),
    lTotalNh: round(totalLNh + viaL, 3),
    delayPs: round(totalDelayPs + viaDelay, 2),
  };
}
