/**
 * Exact unit conversions for JLCEDA Pro (.epcb2 / .esch2).
 * PCB internal unit is mil (1 mil = 0.0254 mm).
 */

export const MIL_PER_MM = 1 / 0.0254;
export const MM_PER_MIL = 0.0254;

export function mmToMil(mm) {
  return mm * MIL_PER_MM;
}

export function milToMm(mil) {
  return mil * MM_PER_MIL;
}

export function round(val, digits = 3) {
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

export function fmtMm(mil, digits = 2) {
  return `${round(milToMm(mil), digits)}mm`;
}
