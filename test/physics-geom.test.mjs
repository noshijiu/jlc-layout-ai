import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isBoxInFeasibleBoard,
  isPointInFeasibleBoard,
  offsetPolygonInward,
  pointInPolygon,
  polygonArea,
} from '../src/geometry/polygon.mjs';
import { computeDiffImpedance, computeMicrostripPhysics, getStackup, solveDiffPairGeometry } from '../src/stackup.mjs';

test('concave L-shaped polygon containment & internal cutout exclusion are exact', () => {
  const lShape = [
    [0, 0],
    [2000, 0],
    [2000, 1000],
    [1000, 1000],
    [1000, 2000],
    [0, 2000],
  ];
  const cutout = [
    [200, 1200],
    [500, 1200],
    [500, 1500],
    [200, 1500],
  ];

  // Point in lower arm -> inside
  assert.equal(pointInPolygon(1500, 500, lShape), true);
  // Point in upper-right concave notch -> outside!
  assert.equal(pointInPolygon(1500, 1500, lShape), false);
  // Point inside internal cutout -> infeasible!
  assert.equal(isPointInFeasibleBoard(350, 1350, lShape, [cutout], 20), false);
  // Point safely in upper-left arm outside cutout -> feasible!
  assert.equal(isPointInFeasibleBoard(750, 1500, lShape, [cutout], 20), true);

  // Box crossing concave corner into notch -> rejected!
  assert.equal(
    isBoxInFeasibleBoard({ minX: 900, minY: 900, maxX: 1150, maxY: 1150 }, lShape, [cutout], 15),
    false,
  );
  // Box cleanly inside lower arm -> accepted!
  assert.equal(
    isBoxInFeasibleBoard({ minX: 1200, minY: 200, maxX: 1400, maxY: 400 }, lShape, [cutout], 15),
    true,
  );
});

test('inward polygon offset shrinks concave L-shaped polygon cleanly for irregular copper pour', () => {
  const lShape = [
    [0, 0],
    [2000, 0],
    [2000, 1000],
    [1000, 1000],
    [1000, 2000],
    [0, 2000],
  ];
  const inset = offsetPolygonInward(lShape, 20);
  assert.equal(inset.length, 6);
  assert.ok(polygonArea(inset) < polygonArea(lShape));
  for (const [x, y] of inset) {
    assert.equal(pointInPolygon(x, y, lShape), true);
  }
});

test('Hammerstad-Jensen microstrip & differential impedance solver converges accurately on JLCPCB stackups', () => {
  const s7628 = getStackup('jlc-4l-7628');
  const p50 = computeMicrostripPhysics(0.35, s7628);
  assert.ok(p50.z0Ohm > 40 && p50.z0Ohm < 65, `unexpected Z0=${p50.z0Ohm}`);
  assert.ok(p50.delayPsPerMm > 5.0 && p50.delayPsPerMm < 7.5);
  assert.ok(p50.cPfPerCm > 0 && p50.lNhPerCm > 0 && p50.rMohmPerMm > 0);

  const usb90 = solveDiffPairGeometry(90, s7628);
  assert.ok(Math.abs(usb90.achievedZdiffOhm - 90) < 2.0, `USB 90 ohm solver error too large: ${usb90.achievedZdiffOhm}`);

  const s3313 = getStackup('jlc-4l-3313');
  const lvds100 = solveDiffPairGeometry(100, s3313);
  assert.ok(Math.abs(lvds100.achievedZdiffOhm - 100) < 2.0, `100 ohm solver error too large: ${lvds100.achievedZdiffOhm}`);

  const checkDiff = computeDiffImpedance(usb90.widthMm, usb90.spacingMm, s7628);
  assert.equal(checkDiff.zDiffOhm, usb90.achievedZdiffOhm);
});
