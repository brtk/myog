// Run: node test/pattern.test.js
'use strict';
const assert = require('assert');
const path = require('path');
const pattern = require(path.join(__dirname, '..', 'pattern.js'));

const close = (a, b, label) => assert.ok(Math.abs(a - b) < 1e-6, `${label}: ${a} != ${b}`);
const length = (line) => Math.hypot(line[2] - line[0], line[3] - line[1]);
const total = (lines) => lines.reduce((sum, line) => sum + length(line), 0);

const pouch = { units: 'cm', type: 'Zipper Pouch', lengthTop: 23, lengthBottom: 23, width: 10, height: 8, reach: 0.5, reachWidth: 0.5 };
const cube = { units: 'cm', type: 'Packing Cube', length: 23, width: 10, height: 8, zipperHeight: 0.5 };
let checks = 0;

// Pouch, box shape, cm -> mm: width = 23 + 2 * 4 (end parts at reach 50%), height = 2*10 + 2*8.
{
  const p = pattern.buildPattern(pouch);
  close(p.widthMm, 310, 'pouch width');
  close(p.heightMm, 360, 'pouch height');
  assert.strictEqual(p.panelCount, 11);
  close(p.zipperLength, 23 + 8, 'pouch zipper length'); // top + half the height down each end
  // zipper edges: two lines, each top length + both upper end parts (4 cm each)
  assert.strictEqual(p.zippers.length, 2);
  p.zippers.forEach((line) => close(length(line), 310, 'zipper edge'));
  // Folds: bottom/front, bottom/back, front/top, back/top (230 each),
  // bottom/end x2, top/end-upper x4 (100 + 4 * 50).
  close(total(p.folds), 4 * 230 + 2 * 100 + 4 * 50, 'pouch fold length');
  checks++;
}

// Trapezoid pouch: each end-panel side must match the front panel's slanted side it is sewn to.
{
  const p = pattern.buildPattern({ ...pouch, lengthTop: 29, lengthBottom: 23, reach: 0.25 });
  const slant = Math.hypot(80, 30); // mm: height 8 cm, overhang 3 cm
  const cutLengths = p.cuts.map(length);
  const has = (value) => cutLengths.some((l) => Math.abs(l - value) < 1e-6);
  assert.ok(has(slant), 'front/back slanted side');
  assert.ok(has(slant * 0.75), 'lower end panel side');
  assert.ok(has(slant * 0.25), 'upper end panel side');
  close(p.zipperLength, 29 + 2 * Math.hypot(8, 3) * 0.25, 'trapezoid zipper length');
  checks++;
}

// Zipper on the front top edge (reach W 0%): the front top half disappears.
{
  const p = pattern.buildPattern({ ...pouch, reachWidth: 0 });
  assert.strictEqual(p.panelCount, 8); // top front + its 2 end parts dropped
  checks++;
}

// Packing cube: main piece (Top/Back/Bottom) + 2 upright strips, all touching.
{
  const p = pattern.buildPattern(cube); // 23 x 10 x 8 cm, zipper at 50%
  assert.strictEqual(p.panelCount, 5);
  close(p.zipperLength, 23 + 2 * 10, 'cube zipper length');
  assert.strictEqual(p.zippers.length, 1); // one shared zipper line
  close(length(p.zippers[0]), 430, 'zipper line');
  close(p.zippers[0][0], 230 + 40, 'zipper between the strips');
  close(total(p.folds), 2 * 230, 'main piece folds only'); // top/back, back/bottom
  // the zipper line is where the strips touch: a cut, not a fold
  assert.ok(p.cuts.some((line) => line[0] === 270 && line[2] === 270 && length(line) === 430));
  close(p.widthMm, 230 + 80, 'cube width'); // main + both strips
  close(p.heightMm, 430, 'cube height'); // strip length 23 + 2 * 10

  // Sketch case 4 x 2 x 2: main 4 x 6 plus two 1 x 8 strips.
  const sketch = pattern.buildPattern({ ...cube, length: 4, width: 2, height: 2 });
  close(sketch.widthMm, 60, 'sketch width');
  close(sketch.heightMm, 80, 'sketch height');

  const bottomOnly = pattern.buildPattern({ ...cube, zipperHeight: 0 });
  assert.strictEqual(bottomOnly.panelCount, 4); // no lower strip
  assert.strictEqual(bottomOnly.zippers.length, 1);
  checks++;
}

// Inches convert at 25.4 mm.
{
  const p = pattern.buildPattern({ ...pouch, units: 'in', lengthTop: 9, lengthBottom: 9, width: 4, height: 3 });
  close(p.widthMm, (9 + 3) * 25.4, 'inch width');
  checks++;
}

// Clipping.
{
  assert.deepStrictEqual(pattern.clipLine([-10, 5, 30, 5], 0, 0, 20, 10), [0, 5, 20, 5]);
  assert.strictEqual(pattern.clipLine([-10, 15, 30, 15], 0, 0, 20, 10), null);
  assert.strictEqual(pattern.clipLine([0, 0, 0, 10], 0, 0, 20, 10)[3], 10); // on the edge
  checks++;
}

// Tiling: pouch 310 x 360 mm.
{
  const p = pattern.buildPattern(pouch);
  const a4 = pattern.layoutPages(p, 'A4');
  // portrait 190x277 -> 2x2 = 4; landscape 277x190 -> 2x2 = 4 -> tie, portrait
  assert.strictEqual(a4.orientation, 'portrait');
  assert.strictEqual(a4.columns * a4.rows, 4);
  const a3 = pattern.layoutPages(p, 'A3');
  // portrait 277x400 -> 2x1 = 2; landscape 400x277 -> 1x2 = 2 -> tie, portrait
  assert.strictEqual(a3.orientation, 'portrait');
  assert.strictEqual(a3.tiles.length, 2);
  // Every pattern line survives the split: clipped cut length adds up to the whole.
  [a4, a3].forEach((layout) => {
    close(layout.tiles.reduce((sum, tile) => sum + total(tile.cuts), 0), total(p.cuts), `${layout.paper} cut total`);
    layout.tiles.forEach((tile) => tile.cuts.forEach((line) => line.forEach((v, i) =>
      assert.ok(v >= -1e-6 && v <= (i % 2 ? layout.printHeight : layout.printWidth) + 1e-6, 'inside tile'))));
  });
  // Small pattern fits one page.
  const small = pattern.layoutPages(pattern.buildPattern({ ...cube, length: 5, width: 3, height: 3 }), 'A4');
  assert.strictEqual(small.tiles.length, 1);
  checks++;
}


// Orientation choice: wide pattern fits one landscape A4 page, portrait needs 2.
{
  const wide = pattern.buildPattern({ ...pouch, lengthTop: 25, lengthBottom: 25, width: 2, height: 1 }); // 260 x 60 mm
  close(wide.widthMm, 260, 'wide width');
  const layout = pattern.layoutPages(wide, 'A4');
  assert.strictEqual(layout.orientation, 'landscape');
  assert.strictEqual(layout.tiles.length, 1);
}
checks++;

console.log(`ok: ${checks} checks passed`);

// Labels: a panel split over pages is labelled on each page, inside the tile.
{
  const p = pattern.buildPattern(pouch); // 310 x 360 mm, A4 portrait 2 x 2
  const layout = pattern.layoutPages(p, 'A4');
  const bottomPages = layout.tiles.filter((tile) => tile.labels.some((label) => label.text === 'Bottom'));
  assert.strictEqual(bottomPages.length, 2); // bottom spans x 40..270 -> both columns
  layout.tiles.forEach((tile) => tile.labels.forEach((label) =>
    assert.ok(label.x > 0 && label.x < layout.printWidth && label.y > 0 && label.y < layout.printHeight)));
}
console.log('ok: labels');

// Zipper reach H extremes: 0% = zipper on the top only, 100% = down to the bottom.
{
  const top = pattern.buildPattern({ ...pouch, reach: 0 });
  assert.strictEqual(top.panelCount, 7); // no upper end parts
  close(top.zipperLength, 23, 'reach 0 zipper');
  const full = pattern.buildPattern({ ...pouch, reach: 1 });
  assert.strictEqual(full.panelCount, 9); // no lower end parts
  close(full.zipperLength, 23 + 2 * 8, 'reach 100 zipper');
  [top, full].forEach((p) => assert.ok(p.cuts.every((line) => isFinite(line[0]) && isFinite(line[3]))));
}
console.log('ok: reach extremes');

// Panel sizes: in user units, trapezoids show both lengths, each size printed once.
{
  const p = pattern.buildPattern({ ...pouch, lengthTop: 29, lengthBottom: 23 });
  const sizeOf = (name) => p.labels.filter((label) => label.text === name).map((label) => label.size);
  assert.deepStrictEqual(sizeOf('Bottom'), ['23 x 10 cm']);
  assert.deepStrictEqual(sizeOf('Front'), ['29/23 x 8 cm']);
  assert.deepStrictEqual(sizeOf('Top'), ['29 x 5 cm', '29 x 5 cm']);
  const c = pattern.buildPattern(cube);
  assert.deepStrictEqual(c.labels.filter((l) => l.text === 'Upper strip').map((l) => l.size), ['4 x 43 cm']);

  const layout = pattern.layoutPages(p, 'A4');
  const printed = {};
  layout.tiles.forEach((tile) => tile.labels.filter((l) => l.size).forEach((l) => {
    printed[l.index] = (printed[l.index] || 0) + 1;
  }));
  assert.ok(Object.values(printed).every((count) => count === 1), 'each size once');
  assert.strictEqual(Object.keys(printed).length, p.labels.length, 'every panel has its size');
}
console.log('ok: panel sizes');

// Drawstring Bag: body 5 cm + channel 1 cm -> pattern 7 cm high (2 cm channel
// allowance), finished bag 6 cm. Folds: middle, channel fold, body line.
{
  const bag = { units: 'cm', type: 'Drawstring Bag', width: 20, widthBottom: 20, height: 5, channel: 1 };
  const p = pattern.buildPattern(bag);
  assert.strictEqual(p.panelCount, 6);
  close(p.widthMm, 400, 'bag width');
  close(p.heightMm, 70, 'bag pattern height');
  assert.strictEqual(p.zippers.length, 0);
  close(total(p.folds), 70 + 400, 'middle fold + channel fold');
  assert.strictEqual(p.stitches.length, 1);
  close(length(p.stitches[0]), 400, 'stitch line across the body line');
  close(p.stitches[0][1], 20, 'stitch line 2 x channel below the top');
  close(total(p.cuts), 2 * 400 + 2 * 70, 'outline');
  assert.deepStrictEqual(p.labels.map((l) => l.size).slice(-2), ['20 x 5 cm', '20 x 5 cm']);
  const layout = pattern.layoutPages(p, 'A3');
  assert.strictEqual(layout.tiles.length, 1);
  assert.strictEqual(layout.tiles[0].stitches.length, 1);
  assert.strictEqual(pattern.buildPattern(pouch).stitches.length, 0);
}

// Width bottom: body halves narrow on their outer side, middle fold stays straight.
{
  const bag = { units: 'cm', type: 'Drawstring Bag', width: 20, widthBottom: 15, height: 30, channel: 2 };
  const p = pattern.buildPattern(bag);
  close(p.widthMm, 400, 'width set by the top');
  assert.deepStrictEqual(p.labels.map((l) => l.size).slice(-2), ['20/15 x 30 cm', '20/15 x 30 cm']);
  const cutLengths = p.cuts.map(length);
  assert.strictEqual(cutLengths.filter((l) => Math.abs(l - Math.hypot(50, 300)) < 1e-6).length, 2, 'two slanted side edges');
  close(total(p.folds), 340 + 400, 'middle fold full height + channel fold');
}
console.log('ok: drawstring');

// Drybag: one rectangle 2(L + W) wide, (2 strap + roll + body + W/2) high;
// corner seams = W x W/2 notch outlines around the folds at (L + W)/2 and 3(L + W)/2.
{
  const bag = { units: 'cm', type: 'Drybag', length: 20, width: 10, height: 30, rollAllowance: 15, strapWidth: 2.5 };
  const p = pattern.buildPattern(bag);
  assert.strictEqual(p.panelCount, 4);
  close(p.widthMm, 600, 'drybag width');
  close(p.heightMm, 550, 'drybag height'); // 5 + 15 + 30 + 5 cm
  close(total(p.cuts), 2 * 600 + 2 * 550, 'plain rectangle outline');
  close(total(p.folds), 2 * 600, 'channel fold + roll line');
  assert.strictEqual(p.stitches.length, 1 + 2 * 3);
  close(length(p.stitches[0]), 600, 'stiffener channel stitch');
  // each corner seam: up W/2, across W, down W/2, centred on its fold, ending at the bottom edge
  [150, 450].forEach((fold, i) => {
    const [up, across, down] = p.stitches.slice(1 + 3 * i, 4 + 3 * i);
    close(up[0], fold - 50, 'corner left'); close(down[0], fold + 50, 'corner right');
    close(length(up) + length(across) + length(down), 50 + 100 + 50, 'corner seam outline');
    close(up[1], 550, 'starts at the bottom edge'); close(across[1], 500, 'W/2 above the bottom');
  });
}
console.log('ok: drybag');

// Drybag without roll-top and/or stiffener channel (0 = none).
{
  const bag = { units: 'cm', type: 'Drybag', length: 20, width: 10, height: 30, rollAllowance: 0, strapWidth: 0 };
  const p = pattern.buildPattern(bag);
  assert.strictEqual(p.panelCount, 1);
  close(p.heightMm, 350, 'body + W/2 only');
  assert.strictEqual(p.folds.length, 0);
  assert.strictEqual(p.stitches.length, 6, 'corner seams only');
  const rollOnly = pattern.buildPattern({ ...bag, rollAllowance: 15 });
  assert.strictEqual(rollOnly.panelCount, 2);
  close(total(rollOnly.folds), 600, 'roll line only');
}
console.log('ok: drybag optional zones');

// Conical drybag: body trapezoid from the base perimeter (bottom) to the top circumference.
{
  const bag = { units: 'cm', type: 'Drybag', length: 20, width: 10, height: 30, rollAllowance: 15, strapWidth: 2.5, topCircumference: 70 };
  const p = pattern.buildPattern(bag);
  close(p.widthMm, 700, 'pattern as wide as the top');
  assert.strictEqual(p.labels.find((l) => l.text === 'Body').size, '70/60 x 35 cm');
  const slant = Math.hypot(50, 350);
  assert.strictEqual(p.cuts.filter((line) => Math.abs(length(line) - slant) < 1e-6).length, 2, 'two slanted seam edges');
  // corner seams centred on folds of the 600 mm bottom edge, which starts 50 mm in
  close(p.stitches[1][0], 50 + 150 - 50, 'first corner seam left side');
  close(p.stitches[4][0], 50 + 450 - 50, 'second corner seam left side');
  // straight bag unchanged when topCircumference equals the base perimeter
  close(pattern.buildPattern({ ...bag, topCircumference: 60 }).widthMm, 600, 'straight');
}
console.log('ok: drybag conical');

// Seam allowance: outline becomes the stitch line, cut line grows outwards per piece.
{
  const sa = 1; // cm
  const bag = { units: 'cm', type: 'Drawstring Bag', width: 20, widthBottom: 20, height: 5, channel: 1, seamAllowance: sa };
  const p = pattern.buildPattern(bag);
  close(p.widthMm, 400 + 20, 'width + 2 SA');
  close(p.heightMm, 70 + 20, 'height + 2 SA');
  close(total(p.cuts), 2 * 420 + 2 * 90, 'cut line = outline grown by SA');
  assert.strictEqual(p.labels.find((l) => l.text === 'Front').size, '20 x 5 cm', 'labels keep finished sizes');
  // the finished outline is now drawn as stitch lines (plus the channel stitch)
  close(total(p.stitches), 400 + (2 * 400 + 2 * 70), 'stitches: channel + outline');

  // Concave pouch outline: cut line is a closed loop, everything outside the stitch line.
  const pouchSa = pattern.buildPattern({ ...pouch, seamAllowance: sa });
  close(pouchSa.widthMm, 310 + 20, 'pouch width + 2 SA');
  close(pouchSa.heightMm, 360 + 20, 'pouch height + 2 SA');

  // Packing cube: pieces spaced 2 SA apart, two zipper edges, three cut loops.
  const c = pattern.buildPattern({ ...cube, seamAllowance: sa });
  close(c.widthMm, 230 + 80 + 2 * 20 + 20, 'cube: pieces + gaps + outer SA');
  assert.strictEqual(c.zippers.length, 2);
  const zeroSa = pattern.buildPattern({ ...cube, seamAllowance: 0 });
  assert.strictEqual(zeroSa.zippers.length, 1, 'no allowance: strips touch, one zipper');
  close(zeroSa.widthMm, 310, 'unchanged without allowance');
}
console.log('ok: seam allowance');

// Packing cube with rounded front corners: Top/Bottom lose the front corners,
// strips are L + 2W - 4r + pi r long, back folds unchanged.
{
  const r = 2;
  const p = pattern.buildPattern({ ...cube, cornerRadius: r });
  const strip = 23 + 2 * 10 - 4 * r + Math.PI * r; // cm
  close(p.zipperLength, strip, 'strip / zipper length');
  close(p.heightMm, strip * 10, 'pattern height = strip length');
  close(total(p.folds), 2 * 230, 'back folds unchanged');
  assert.strictEqual(p.labels.find((l) => l.text === 'Top').size, '23 x 10 cm');
  // Top outline (cut) = back fold excluded: 2 straight sides (W - r), front (L - 2r), 2 arcs (pi r / 2)
  const topCut = 2 * (100 - 20) + (230 - 40) + Math.PI * 20;
  // minus both strip outlines; the strips touch, so their shared zipper edge is one cut line
  const mainCut = total(p.cuts) - (2 * (2 * strip * 10 + 2 * 40) - strip * 10);
  // arcs are drawn as 12 straight pieces per quarter: a little shorter than the true arc
  assert.ok(Math.abs(mainCut - (2 * topCut + 2 * 80)) < 0.5, `main piece outline ${mainCut}`);
  // with seam allowance the rounded outline still offsets cleanly
  const sa = pattern.buildPattern({ ...cube, cornerRadius: r, seamAllowance: 1 });
  close(sa.heightMm, strip * 10 + 20, 'strip + 2 SA');
}
console.log('ok: rounded cube');

// Back corner radius: Back panel narrows to L - 2b, strips wrap the back curves too.
{
  const f = 2, b = 3;
  const p = pattern.buildPattern({ ...cube, cornerRadius: f, backCornerRadius: b });
  const strip = 23 + 2 * 10 - 4 * f - 2 * b + Math.PI * (f + b);
  close(p.zipperLength, strip, 'strip length with back corners');
  assert.strictEqual(p.labels.find((l) => l.text === 'Back').size, '17 x 8 cm');
  close(total(p.folds), 2 * (230 - 2 * 30), 'folds only along the straight back');
  // no zero-length or duplicate edges with only back corners rounded
  const backOnly = pattern.buildPattern({ ...cube, cornerRadius: 0, backCornerRadius: b });
  assert.ok(backOnly.cuts.every((line) => length(line) > 1e-6));
  close(backOnly.zipperLength, 23 + 20 - 2 * b + Math.PI * b, 'back only');
  const sa = pattern.buildPattern({ ...cube, cornerRadius: f, backCornerRadius: b, seamAllowance: 1 });
  close(sa.heightMm, strip * 10 + 20, 'with seam allowance');
}
console.log('ok: back corners');

// Default packing cube (10 x 8 x 5 cm, seam allowance 0.6 cm) fits one A4 page.
{
  const p = pattern.buildPattern({ ...cube, length: 10, width: 8, height: 5, seamAllowance: 0.6 });
  assert.strictEqual(pattern.layoutPages(p, 'A4').tiles.length, 1);
}
console.log('ok: default cube on A4');

// Drawstring Bag rounded bottom corners: both corners of each half; with seam
// allowance the cut line meets in a clean V at the middle fold (no spike).
{
  const bag = { units: 'cm', type: 'Drawstring Bag', width: 20, widthBottom: 20, height: 13, channel: 1, leftCornerRadius: 3, rightCornerRadius: 3 };
  const p = pattern.buildPattern(bag);
  close(p.heightMm, 150, 'no change in height');
  // channel fold + middle fold through the channel (20) and body (stops where the curves start)
  close(total(p.folds), 400 + 20 + (130 - 30), 'folds');
  const sa = 0.6;
  const withSa = pattern.buildPattern({ ...bag, seamAllowance: sa });
  close(withSa.heightMm, 150 + 12, 'only the allowance added, no spike below the fold');
  // offset circles (radius r + sa) around both corner centres meet at the fold
  const vExpected = 150 - 30 + Math.sqrt(36 * 36 - 30 * 30) + 6, uExpected = 200 + 6;
  const nearest = Math.min(...withSa.cuts.map((l) => Math.hypot(l[0] - uExpected, l[1] - vExpected)));
  assert.ok(nearest < 1, `cut line V point ${nearest.toFixed(2)} mm from the true one`);
  // tapered bottom: obtuse seam-side corner rounds too
  const tapered = pattern.buildPattern({ ...bag, widthBottom: 15, seamAllowance: sa });
  close(tapered.heightMm, 162, 'tapered + rounded + allowance');
  // left (fold side) and right (seam side) separately: the fold runs down to a
  // sharp fold-side corner, or stops above the fold-side curve
  close(total(pattern.buildPattern({ ...bag, leftCornerRadius: 0, rightCornerRadius: 4 }).folds), 400 + 20 + 130, 'right only');
  close(total(pattern.buildPattern({ ...bag, leftCornerRadius: 5, rightCornerRadius: 0 }).folds), 400 + 20 + 80, 'left only');
  const mixed = pattern.buildPattern({ ...bag, leftCornerRadius: 2, rightCornerRadius: 6, seamAllowance: sa });
  close(mixed.heightMm, 162, 'mixed radii + allowance');
  close(mixed.widthMm, 400 + 12, 'mixed radii width');
}
console.log('ok: drawstring rounded bottom');

// Drawstring Bag symmetric: halves narrow on both sides, a V is cut out
// between them below the channel; no body fold.
{
  const bag = { units: 'cm', type: 'Drawstring Bag', width: 20, widthBottom: 15, height: 13, channel: 1, symmetric: true };
  const p = pattern.buildPattern(bag);
  close(total(p.folds), 400 + 20, 'channel folds only');
  assert.ok(p.cuts.some((l) => Math.abs(l[0] - 200) < 1e-6 && Math.abs(l[1] - 20) < 1e-6 ||
                              Math.abs(l[2] - 200) < 1e-6 && Math.abs(l[3] - 20) < 1e-6), 'V apex at the body top');
  const sa = 0.6, withSa = pattern.buildPattern({ ...bag, seamAllowance: sa });
  close(withSa.widthMm, 412, 'width');
  close(withSa.heightMm, 162, 'height');
  // cut line apex: 6 mm from both slants on the centre line
  const vExpected = 6 + 20 + 6 / (25 / Math.hypot(25, 130));
  const nearest = Math.min(...withSa.cuts.map((l) => Math.hypot(l[0] - 206, l[1] - vExpected)));
  assert.ok(nearest < 1, `cut V apex ${nearest.toFixed(2)} mm off`);
  // nothing cut across the centre between the top edge and the V apex
  const crossing = withSa.cuts.filter((l) => (l[0] - 206) * (l[2] - 206) < 0 &&
    Math.max(l[1], l[3]) > 10 && Math.min(l[1], l[3]) < vExpected - 1);
  assert.strictEqual(crossing.length, 0, 'clean V');
  const rounded = pattern.buildPattern({ ...bag, leftCornerRadius: 2, rightCornerRadius: 3, seamAllowance: sa });
  close(rounded.heightMm, 162, 'rounded symmetric');
  close(total(pattern.buildPattern({ ...bag, widthBottom: 20 }).folds), 400 + 20 + 130, 'equal widths: unchanged');
  console.log('ok: drawstring symmetric');
}

// Pouch rounded Front/Back corners: the gusset runs round the curves (no
// fold there), so each side of the gusset is as long as the curved side it is
// sewn to.
{
  const geometry = require(path.join(__dirname, '..', 'geometry.js'));
  const rounded = { ...pouch, topCornerRadius: 2, bottomCornerRadius: 2 };
  const p = pattern.buildPattern(rounded);
  close(p.widthMm, 230 + 20 * Math.PI, 'width: bottom/top + 2 arcs');
  close(p.heightMm, 360, 'height unchanged');
  close(p.zipperLength, 23 - 4 + 2 * Math.PI + 4, 'zipper: top straight + arcs + half the straight ends');
  close(total(p.folds), 4 * 190, 'folds: straight bottom and top edges only');
  const withSa = pattern.buildPattern({ ...rounded, seamAllowance: 1 });
  close(withSa.widthMm, 230 + 20 * Math.PI + 20, 'width + 2 SA');
  close(withSa.heightMm, 380, 'height + 2 SA, no spikes');

  // trapezoid, top sharp: upper end parts fold off the top halves as before
  const trap = { ...pouch, lengthTop: 29, lengthBottom: 23, reach: 0.25, bottomCornerRadius: 3 };
  const c = geometry.pouchCorners(trap);
  const t = pattern.buildPattern(trap);
  close(total(t.folds), 10 * (2 * (23 - 2 * c.bottomTangent) + 2 * 29 + 4 * 5), 'trapezoid folds');
  close(t.zipperLength, 29 + 2 * 0.25 * c.endStraight, 'trapezoid zipper');
  // curved + slanted side of the Front (left side: cut edges between the
  // bottom and top folds), in pattern mm (shifted so the pattern starts at 0, 0)
  const lowerEnd = 0.75 * c.endStraight, upperEnd = 0.25 * c.endStraight;
  const minX = Math.min(c.bottomTangent - c.bottomArc - lowerEnd, -3 - upperEnd), minY = -8 - 5;
  const toMm = (u, v) => [(u - minX) * 10, (v - minY) * 10];
  const [foldX, bottomY] = toMm(c.bottomTangent, 0), topY = toMm(0, -8)[1];
  const front = t.cuts.filter((l) => [l[1], l[3]].every((y) => y > topY - 1e-6 && y < bottomY + 1e-6) &&
    Math.max(l[0], l[2]) <= foldX + 1e-6 && !(Math.abs(l[1] - l[3]) < 1e-9 && (Math.abs(l[1] - topY) < 1e-6 || Math.abs(l[1] - bottomY) < 1e-6)));
  const gussetSide = c.bottomArc + c.endStraight + c.topArc;
  assert.ok(Math.abs(total(front) / 10 - gussetSide) < 0.05, `front side ${total(front) / 10} vs gusset ${gussetSide}`);
  console.log('ok: pouch rounded corners');
}

// Cylinder Bag: side panel pi x diameter wide (channel inside the closure
// allowance, body), bottom circle below it as a separate piece.
{
  const bag = { units: 'cm', type: 'Cylinder Bag', diameter: 8, height: 16, channel: 1 };
  const p = pattern.buildPattern(bag);
  const circumference = Math.PI * 80;
  close(p.widthMm, circumference, 'width = circumference');
  close(p.heightMm, 10 + 40 + 160 + 80, 'side panel (channel turn-under + closure + body) + circle');
  close(total(p.folds), 2 * circumference, 'channel fold + closure line');
  close(total(p.stitches), circumference, 'channel stitch line');
  assert.strictEqual(p.zippers.length, 0);
  // circle outline (cuts below the side panel) close to the bottom edge it is sewn to
  const circle = p.cuts.filter((l) => l[1] > 210 + 1e-6 || l[3] > 210 + 1e-6);
  assert.ok(Math.abs(total(circle) - circumference) < 0.5, `circle ${total(circle)} vs ${circumference}`);
  const withSa = pattern.buildPattern({ ...bag, seamAllowance: 0.6 });
  // (the offset circle's vertices stand out by SA / cos(pi / 72): 0.006 mm)
  assert.ok(Math.abs(withSa.widthMm - (circumference + 12)) < 0.01, 'width + 2 SA');
  assert.ok(Math.abs(withSa.heightMm - (290 + 12 + 12)) < 0.01, 'pieces apart by 2 SA');
  // channel = closure allowance: no separate closure zone, stitch line on the body top
  const full = pattern.buildPattern({ ...bag, channel: 4 });
  close(full.heightMm, 40 + 40 + 160 + 80, 'channel fills the closure allowance');
  close(total(full.folds), circumference, 'only the channel fold: the body top is the stitch line');
  const a3 = pattern.layoutPages(withSa, 'A3');
  assert.strictEqual(a3.tiles.length, 1, 'default fits one A3 page');
  console.log('ok: cylinder bag');
}

// Zipper width (as zipworks): every edge sewn to the zipper is cut back by
// half the zipper width; the seam allowance is added on top as usual.
{
  const geometry = require(path.join(__dirname, '..', 'geometry.js'));
  const p0 = pattern.buildPattern(pouch), p = pattern.buildPattern({ ...pouch, zipperWidth: 2 });
  close(p.heightMm, p0.heightMm - 20, 'pouch: both top halves lose 1 cm');
  close(p.widthMm, p0.widthMm, 'pouch width unchanged');
  close(p.zipperLength, p0.zipperLength, 'zipper length unchanged');
  const sa = pattern.buildPattern({ ...pouch, zipperWidth: 2, seamAllowance: 0.6 });
  close(sa.heightMm, 340 + 12, 'pouch: allowance added on the cut-back edge');
  const rounded = pattern.buildPattern({ ...pouch, zipperWidth: 2, topCornerRadius: 2, bottomCornerRadius: 2 });
  close(rounded.heightMm, 340, 'rounded pouch too');
  const c0 = pattern.buildPattern(cube), c = pattern.buildPattern({ ...cube, zipperWidth: 2 });
  close(c.widthMm, c0.widthMm - 20, 'cube: each strip loses 1 cm');
  close(c.zipperLength, c0.zipperLength, 'cube zipper length unchanged');
  // validation: each side of the zipper must keep some fabric
  assert.strictEqual(geometry.validate({ ...pouch, zipperWidth: 2 }), null);
  assert.ok(geometry.validate({ ...pouch, zipperWidth: 2, reachWidth: 0.1 }), 'pouch: front top half too narrow');
  assert.strictEqual(geometry.validate({ ...pouch, zipperWidth: 0, reachWidth: 0 }), null, 'no zipper width: edges allowed');
  assert.ok(geometry.validate({ ...cube, zipperWidth: 2, zipperHeight: 0.9 }), 'cube: upper strip too narrow');
  assert.ok(geometry.validate({ ...cube, zipperWidth: -1 }));
  console.log('ok: zipper width');
}
