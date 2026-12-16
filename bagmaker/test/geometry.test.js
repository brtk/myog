// Compares geometry.js against figures captured from the live zipworks Shiny app.
// Run: node test/geometry.test.js
'use strict';
const assert = require('assert');
const path = require('path');
const geometry = require(path.join(__dirname, '..', 'geometry.js'));
const fixtures = require('./fixtures.json');

// Shiny input names -> geometry params.
function toParams(inputs) {
  return {
    units: inputs.units,
    type: inputs.panels === 'Pouch' ? 'Zipper Pouch' : inputs.panels, // the zipworks app calls it Pouch
    lengthTop: inputs.l1,
    lengthBottom: inputs.l2,
    length: inputs.l,
    width: inputs.w,
    height: inputs.h,
    reach: inputs.x / 100,
    reachWidth: 0.5, // the live app has no such input; zipper always on the top centre line
    zipperHeight: 0.5, // the live app has no such input; it always used half height
  };
}

const close = (a, b, label) => assert.ok(Math.abs(a - b) < 1e-9, `${label}: ${a} != ${b}`);
function near(actual, expected, label) {
  assert.strictEqual(actual.length, expected.length, label + ' length');
  actual.forEach((value, i) =>
    assert.ok(Math.abs(value - expected[i]) < 1e-9, `${label}[${i}]: ${value} != ${expected[i]}`));
}

let checks = 0;
fixtures.forEach((fixture, caseIndex) => {
  const params = toParams(fixture.inputs);
  const label = `case ${caseIndex} ${JSON.stringify(fixture.inputs)}`;
  assert.strictEqual(geometry.validate(params), null, label);

  const actual = geometry.segments(params);
  assert.strictEqual(actual.length, fixture.traces.length, label + ' trace count');
  fixture.traces.forEach(([x, y, z, color, width, dash], i) => {
    const segment = actual[i];
    near(segment.x, x, `${label} t${i}.x`);
    near(segment.y, y, `${label} t${i}.y`);
    near(segment.z, z, `${label} t${i}.z`);
    assert.strictEqual(segment.color, color, `${label} t${i}.color`);
    assert.strictEqual(segment.width, width, `${label} t${i}.width`);
    assert.strictEqual(segment.dash, dash, `${label} t${i}.dash`);
  });

  assert.strictEqual(liveAppVolume(geometry.volumeLitres(params)), fixture.volume, label + ' volume');
  checks++;
});

// The live app showed litres rounded to 1 decimal; compare the raw value that way.
function liveAppVolume(litres) {
  return 'Volume: ' + Number(litres.toFixed(1)) + 'L';
}

// Extra volume readings from the live app (trapezoid, tall box, cm units).
const base = { units: 'in', type: 'Zipper Pouch', lengthTop: 12, lengthBottom: 8, width: 4, height: 3, reach: 0.5, reachWidth: 0.5 };
[
  [base, 'Volume: 2L'],
  [{ ...base, height: 6, reach: 0.8 }, 'Volume: 3.9L'],
  [{ ...base, height: 6, units: 'cm' }, 'Volume: 0.2L'],
].forEach(([params, expected]) => {
  assert.strictEqual(liveAppVolume(geometry.volumeLitres(params)), expected);
  checks++;
});

// Displayed volume: 3 significant digits, trailing zeros dropped.
const cubeCm = { units: 'cm', type: 'Packing Cube', length: 1, width: 1, height: 1, zipperHeight: 0.5 };
const cubeIn = { ...cubeCm, units: 'in' };
[
  [cubeCm, 'Volume: 0.001L'],                                        // 1 cm^3
  [cubeIn, 'Volume: 0.0164L'],                                       // 1 in^3 = 0.016387 L
  [{ ...cubeCm, length: 10, width: 10, height: 10 }, 'Volume: 1L'],  // 1000 cm^3
  [{ ...cubeCm, length: 0.1, width: 0.1, height: 0.1 }, 'Volume: 0.000001L'],
  [{ ...base, lengthTop: 9, lengthBottom: 9 }, 'Volume: 1.77L'],     // default pouch, 108 in^3
  [{ ...cubeIn, length: 12, width: 10, height: 12 }, 'Volume: 23.6L'],
  [{ ...cubeCm, length: 200, width: 100, height: 60 }, 'Volume: 1200L'],
].forEach(([params, expected]) => {
  assert.strictEqual(geometry.formatVolume(geometry.volumeLitres(params)), expected, JSON.stringify(params));
});
assert.strictEqual(geometry.formatVolume(9.996), 'Volume: 10L');
checks++;

// Trapezoid zipper end points captured live: l1=12, l2=8, h=6, reach 80%.
const tall = geometry.segments({ ...base, height: 6, reach: 0.8 });
near(tall[14].x, [-0.4, -2, 10, 8.4], 'trapezoid zipper x');
near(tall[14].z, [1.2, 6, 6, 1.2], 'trapezoid zipper z');
checks++;

// Pouch zipper reach W: 0% = y=0 top edge, 100% = y=width top edge; x/z unchanged.
[[0, 0], [0.25, 1], [1, 4]].forEach(([reachWidth, expectedY]) => {
  const params = { ...base, reachWidth };
  assert.strictEqual(geometry.validate(params), null);
  const zipper = geometry.segments(params)[14];
  near(zipper.y, [expectedY, expectedY, expectedY, expectedY], `pouch zipper W ${reachWidth}`);
  near(zipper.x, [-1, -2, 10, 9], `pouch zipper W ${reachWidth} x`);
});
assert.ok(geometry.validate({ ...base, reachWidth: -0.01 }));
assert.ok(geometry.validate({ ...base, reachWidth: undefined }));
checks++;

// Packing cube zipper height: 0% = bottom, 100% = top, out of range rejected.
const cube = { units: 'in', type: 'Packing Cube', length: 8, width: 4, height: 3 };
[[0, 0], [0.25, 0.75], [1, 3]].forEach(([zipperHeight, expectedZ]) => {
  const params = { ...cube, zipperHeight };
  assert.strictEqual(geometry.validate(params), null);
  near(geometry.segments(params)[12].z, [expectedZ, expectedZ, expectedZ, expectedZ], `cube zipper ${zipperHeight}`);
});
assert.ok(geometry.validate({ ...cube, zipperHeight: 1.01 }));
assert.ok(geometry.validate({ ...cube, zipperHeight: NaN }));
checks++;

assert.ok(geometry.validate({ ...base, width: 0 }));
assert.ok(geometry.validate({ ...base, height: NaN }));
checks++;

console.log(`ok: ${checks} checks passed`);

// Drawstring Bag: flat outline, channel on top of the body, no volume.
{
  const bag = { units: 'cm', type: 'Drawstring Bag', width: 20, widthBottom: 20, height: 25, channel: 3 };
  assert.strictEqual(geometry.validate(bag), null);
  assert.ok(geometry.validate({ ...bag, channel: 0 }));
  assert.ok(geometry.validate({ ...bag, widthBottom: 21 }), 'bottom wider than top');
  assert.strictEqual(geometry.validate({ ...bag, widthBottom: 12 }), null);
  const segs = geometry.segments(bag);
  assert.ok(segs.every((s) => s.y.every((v) => v === 0)), 'flat in y = 0');
  near(segs[5].z, [25, 25], 'channel sewn at the body height');
  near(segs[0].z, [0, 28], 'finished height = body + channel');
  near(geometry.segments({ ...bag, widthBottom: 12 })[1].x, [12, 20], 'slanted seam side');
  assert.strictEqual(geometry.volumeLitres(bag), null);
  assert.strictEqual(geometry.formatVolume(null), '');
  console.log('ok: drawstring geometry');
}

// Drybag: loft from the L x W base (z = 0) to a circle of the same circumference.
{
  const bag = { units: 'cm', type: 'Drybag', length: 20, width: 10, height: 30, rollAllowance: 15, strapWidth: 2.5 };
  assert.strictEqual(geometry.validate(bag), null);
  assert.ok(geometry.validate({ ...bag, strapWidth: -1 }));
  const segs = geometry.segments(bag);
  // top ring: all points at radius P / 2pi around the base centre, at z = 30 + 15 + 2.5
  const topRing = segs.find((s) => s.z.length > 2 && s.z.every((z) => z === 47.5));
  const radius = 60 / (2 * Math.PI);
  topRing.x.forEach((x, i) => {
    assert.ok(Math.abs(Math.hypot(x - 10, topRing.y[i] - 5) - radius) < 1e-9, 'top ring is a circle');
    assert.strictEqual(topRing.z[i], 47.5);
  });
  near(segs[0].x, [0, 0], 'corner seam at x = 0'); near(segs[0].y, [0, 10], 'corner seam spans the width');
  // body volume between the base prism and the full-circle prism
  const litres = geometry.volumeLitres(bag);
  const circleArea = Math.PI * radius * radius;
  assert.ok(litres > 200 * 30 / 1000 && litres < circleArea * 30 / 1000, `volume ${litres}`);
  console.log('ok: drybag geometry', geometry.formatVolume(litres));
}

// Drybag optional zones: 0 allowed for roll-top and strap, not for the base.
{
  const bag = { units: 'cm', type: 'Drybag', length: 20, width: 10, height: 30, rollAllowance: 0, strapWidth: 0 };
  assert.strictEqual(geometry.validate(bag), null);
  assert.ok(geometry.validate({ ...bag, rollAllowance: -1 }));
  assert.ok(geometry.validate({ ...bag, length: 0 }));
  assert.ok(geometry.validate({ ...bag, strapWidth: NaN }));
  const dashed = geometry.segments(bag).filter((s) => s.dash === 'dash');
  assert.strictEqual(dashed.length, 0, 'no roll / channel rings');
  assert.strictEqual(geometry.segments({ ...bag, rollAllowance: 10 }).filter((s) => s.dash === 'dash').length, 1);
  console.log('ok: drybag optional geometry');
}

// Conical drybag: top circle from topCircumference; smaller than the base perimeter is rejected.
{
  const bag = { units: 'cm', type: 'Drybag', length: 20, width: 10, height: 30, rollAllowance: 15, strapWidth: 2.5, topCircumference: 70 };
  assert.strictEqual(geometry.validate(bag), null);
  assert.ok(geometry.validate({ ...bag, topCircumference: 59 }), 'narrower than the base');
  const top = geometry.segments(bag).find((s) => s.z.length > 2 && s.z.every((z) => z === 47.5));
  top.x.forEach((x, i) => assert.ok(Math.abs(Math.hypot(x - 10, top.y[i] - 5) - 70 / (2 * Math.PI)) < 1e-9));
  assert.ok(geometry.volumeLitres(bag) > geometry.volumeLitres({ ...bag, topCircumference: 60 }), 'wider top holds more');
  console.log('ok: drybag conical geometry');
}

{
  const bag = { units: 'cm', type: 'Drawstring Bag', width: 20, widthBottom: 20, height: 5, channel: 1 };
  assert.strictEqual(geometry.validate({ ...bag, seamAllowance: 0 }), null);
  assert.ok(geometry.validate({ ...bag, seamAllowance: -1 }));
  assert.ok(geometry.validate({ ...bag, seamAllowance: NaN }));
  console.log('ok: seam allowance validation');
}

// Packing cube rounded front corners: limits, zipper path length, smaller volume.
{
  const cube = { units: 'cm', type: 'Packing Cube', length: 23, width: 10, height: 8, zipperHeight: 0.5, cornerRadius: 2 };
  assert.strictEqual(geometry.validate(cube), null);
  assert.ok(geometry.validate({ ...cube, cornerRadius: 12 }), 'more than half the length');
  assert.ok(geometry.validate({ ...cube, cornerRadius: 10.5 }), 'more than the width');
  assert.ok(geometry.validate({ ...cube, cornerRadius: -1 }));
  const zipper = geometry.segments(cube).find((s) => s.dash === 'dot');
  let pathLength = 0;
  for (let i = 1; i < zipper.x.length; i++) pathLength += Math.hypot(zipper.x[i] - zipper.x[i - 1], zipper.y[i] - zipper.y[i - 1]);
  assert.ok(Math.abs(pathLength - (23 + 20 - 8 + 2 * Math.PI)) < 0.01, `zipper path ${pathLength}`);
  const square = geometry.volumeLitres({ ...cube, cornerRadius: 0 });
  assert.ok(Math.abs(square - geometry.volumeLitres(cube) - 2 * (4 - Math.PI) * 8 / 1000) < 1e-12, 'volume of the two rounded-off corners');
  assert.strictEqual(geometry.segments({ ...cube, cornerRadius: 0 }).length, 13, 'r = 0: original square cube');
  console.log('ok: rounded cube geometry');
}

// Back corner radius: combined limit, zipper path = strip length, volume.
{
  const cube = { units: 'cm', type: 'Packing Cube', length: 23, width: 10, height: 8, zipperHeight: 0.5, cornerRadius: 2, backCornerRadius: 3 };
  assert.strictEqual(geometry.validate(cube), null);
  assert.ok(geometry.validate({ ...cube, cornerRadius: 6, backCornerRadius: 5 }), 'front + back more than the width');
  assert.ok(geometry.validate({ ...cube, backCornerRadius: -1 }));
  const zipper = geometry.segments(cube).find((s) => s.dash === 'dot');
  let pathLength = 0;
  for (let i = 1; i < zipper.x.length; i++) pathLength += Math.hypot(zipper.x[i] - zipper.x[i - 1], zipper.y[i] - zipper.y[i - 1]);
  // arcs drawn as straight pieces: slightly shorter than the true length
  assert.ok(Math.abs(pathLength - (23 + 20 - 8 - 6 + 5 * Math.PI)) < 0.05, `zipper path ${pathLength}`);
  const square = geometry.volumeLitres({ ...cube, cornerRadius: 0, backCornerRadius: 0 });
  assert.ok(Math.abs(square - geometry.volumeLitres(cube) - 2 * (1 - Math.PI / 4) * (4 + 9) * 8 / 1000) < 1e-12);
  console.log('ok: back corners geometry');
}

// Drawstring Bag rounded bottom corners: limits and the rounded seam path.
{
  const bag = { units: 'cm', type: 'Drawstring Bag', width: 20, widthBottom: 16, height: 13, channel: 1, leftCornerRadius: 3, rightCornerRadius: 3 };
  assert.strictEqual(geometry.validate(bag), null);
  assert.ok(geometry.validate({ ...bag, leftCornerRadius: 8.5, rightCornerRadius: 8 }), 'left + right more than the bottom width');
  assert.strictEqual(geometry.validate({ ...bag, leftCornerRadius: 12, rightCornerRadius: 0 }), null, 'one big corner');
  assert.ok(geometry.validate({ ...bag, leftCornerRadius: 14, rightCornerRadius: 0 }), 'more than the height');
  assert.ok(geometry.validate({ ...bag, leftCornerRadius: -1 }));
  assert.ok(geometry.validate({ ...bag, rightCornerRadius: -1 }));
  const segs = geometry.segments(bag);
  near(segs[0].z, [3, 14], 'fold side starts above the curve');
  const seam = segs[1];
  assert.ok(Math.min(...seam.z) === 0 || Math.abs(Math.min(...seam.z)) < 1e-9, 'curve reaches the bottom');
  assert.ok(seam.x.every((x) => x >= -1e-9 && x <= 20 + 1e-9));
  assert.strictEqual(geometry.segments({ ...bag, leftCornerRadius: 0, rightCornerRadius: 0 }).length, 7, 'r = 0: unchanged');
  // only the seam side rounded: fold line reaches the bottom, the path starts at the sharp corner
  const rightOnly = geometry.segments({ ...bag, leftCornerRadius: 0, rightCornerRadius: 5 });
  near(rightOnly[0].z, [0, 14], 'sharp fold-side corner');
  near([rightOnly[1].x[0], rightOnly[1].z[0]], [0, 0], 'seam path starts at the fold corner');
  // only the fold side rounded: the path ends in the sharp seam corner
  const leftOnly = geometry.segments({ ...bag, leftCornerRadius: 4, rightCornerRadius: 0 });
  near(leftOnly[0].z, [4, 14], 'fold line starts above the curve');
  assert.ok(leftOnly[1].x.some((x, i) => Math.abs(x - 16) < 1e-9 && Math.abs(leftOnly[1].z[i]) < 1e-9), 'sharp seam corner');
  console.log('ok: drawstring rounded geometry');
}

// Drawstring Bag symmetric: both sides slant (only with a narrower bottom).
{
  const bag = { units: 'cm', type: 'Drawstring Bag', width: 20, widthBottom: 15, height: 13, channel: 1, symmetric: true };
  const segs = geometry.segments(bag);
  near(segs[0].z, [13, 14], 'left side folds only through the channel');
  near(segs[1].x, [0, 2.5, 17.5, 20], 'both sides slant');
  near(segs[1].z, [13, 0, 0, 13], 'seam path');
  const rounded = geometry.segments({ ...bag, leftCornerRadius: 2, rightCornerRadius: 3 });
  assert.ok(rounded[1].x.length > 4 && Math.min(...rounded[1].z) > -1e-9, 'rounded symmetric');
  assert.strictEqual(geometry.segments({ ...bag, widthBottom: 20 }).length, 7, 'equal widths: symmetric has no effect');
  console.log('ok: drawstring symmetric geometry');
}

// Pouch rounded Front/Back corners: limits, volume, zipper path.
{
  const pouch = { units: 'cm', type: 'Zipper Pouch', lengthTop: 23, lengthBottom: 23, width: 10, height: 8, reach: 0.5, reachWidth: 0.5,
                  topCornerRadius: 2, bottomCornerRadius: 2 };
  assert.strictEqual(geometry.validate(pouch), null);
  assert.ok(geometry.validate({ ...pouch, bottomCornerRadius: 12 }), 'bottom corners overlap');
  assert.ok(geometry.validate({ ...pouch, topCornerRadius: 12 }), 'top corners overlap');
  assert.ok(geometry.validate({ ...pouch, topCornerRadius: 5, bottomCornerRadius: 4 }), 'more than the height');
  assert.strictEqual(geometry.validate({ ...pouch, topCornerRadius: 4, bottomCornerRadius: 4 }), null, 'arcs meet on the end');
  assert.ok(geometry.validate({ ...pouch, topCornerRadius: -1 }));
  // face area 23 * 8 - 4 * (4 - pi)
  assert.strictEqual(geometry.formatVolume(geometry.volumeLitres(pouch)), 'Volume: 1.81L');
  const segs = geometry.segments(pouch);
  const zipper = segs[segs.length - 1];
  assert.strictEqual(zipper.dash, 'dot');
  near([zipper.x[0], zipper.z[0]], [0, 4], 'zipper ends half way down the straight end');
  near([zipper.x[zipper.x.length - 1], zipper.z[zipper.z.length - 1]], [23, 4], 'right end');
  assert.ok(Math.abs(Math.max(...zipper.z) - 8) < 1e-9 && zipper.y.every((y) => y === 5), 'over the top');
  // only the top rounded: bottom corners sharp, zipper at reach 0 starts below the top curve
  const topOnly = geometry.segments({ ...pouch, bottomCornerRadius: 0, reach: 0 });
  near([topOnly[topOnly.length - 1].x[0], topOnly[topOnly.length - 1].z[0]], [0, 6], 'reach 0: end of the top curve');
  // trapezoid: corner middles stay inside the bottom/top lengths
  const c = geometry.pouchCorners({ ...pouch, lengthTop: 29 });
  assert.ok(c.bottomTangent < 2 && c.topTangent > 2 && c.bottomArc < Math.PI && c.topArc > Math.PI, 'obtuse bottom, acute top');
  console.log('ok: pouch rounded geometry');
}

// Drybag rolled (body) and open (up to the top edge) volume.
{
  const bag = { units: 'cm', type: 'Drybag', length: 20, width: 10, height: 30, rollAllowance: 15, strapWidth: 2.5 };
  const rolled = geometry.volumeLitres(bag), open = geometry.drybagOpenLitres(bag);
  const circleArea = Math.pow(60 / (2 * Math.PI), 2) * Math.PI;
  assert.ok(open > rolled + 200 * 17.5 / 1000 && open < circleArea * 47.5 / 1000, `open ${open}`);
  const flat = { ...bag, rollAllowance: 0, strapWidth: 0 };
  assert.ok(Math.abs(geometry.drybagOpenLitres(flat) - geometry.volumeLitres(flat)) < 1e-12, 'no roll-top: same');
  assert.ok(/^Volume: [\d.]+L rolled \/ [\d.]+L open$/.test(geometry.volumeText(bag)), geometry.volumeText(bag));
  assert.strictEqual(geometry.volumeText({ units: 'cm', type: 'Packing Cube', length: 10, width: 10, height: 10 }), 'Volume: 1L');
  console.log('ok: drybag open volume', geometry.volumeText(bag));
}

// Cylinder Bag: body + closure allowance (half the diameter, channel included).
{
  const bag = { units: 'cm', type: 'Cylinder Bag', diameter: 8, height: 16, channel: 1 };
  assert.strictEqual(geometry.validate(bag), null);
  assert.ok(geometry.validate({ ...bag, diameter: 0 }));
  assert.ok(geometry.validate({ ...bag, channel: -1 }));
  assert.ok(geometry.validate({ ...bag, channel: 4.5 }), 'channel wider than the closure allowance');
  assert.strictEqual(geometry.validate({ ...bag, channel: 4 }), null, 'channel = closure allowance');
  close(geometry.volumeLitres(bag), Math.PI * 16 * 16 / 1000, 'closed volume: body only');
  assert.strictEqual(geometry.volumeText(bag), 'Volume: 0.804L closed / 1.01L open');
  const segs = geometry.segments(bag);
  const top = Math.max(...segs.flatMap((s) => s.z));
  assert.strictEqual(top, 16 + 4, 'finished height');
  assert.strictEqual(Math.max(...geometry.segments({ ...bag, height: 10 }).flatMap((s) => s.z)), 14, 'd 8, h 10: 14');
  const bottomRing = segs[0];
  bottomRing.x.forEach((x, i) => assert.ok(Math.abs(Math.hypot(x - 4, bottomRing.y[i] - 4) - 4) < 1e-9, 'round bottom'));
  const string = segs.find((s) => s.dash === 'dot');
  assert.ok(string.z.every((z) => z === 19.5), 'string in the middle of the channel');
  console.log('ok: cylinder bag geometry');
}
