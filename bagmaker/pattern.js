// Flat sewing pattern pieces and their tiling onto paper pages.
// Pure functions: no DOM, no jsPDF. Browser global window.ZwPattern, or CommonJS.
//
// Pattern plane: u runs along the length, v across. Each panel is a polygon in
// the user's units; edges shared by two panels of the same piece are folds,
// the rest are cut lines.
// Sizes are finished sizes, seam allowance added in buildPattern; edges along
// a zipper are cut back by half the zipper width.
(function (root) {
  'use strict';

  var MM_PER_UNIT = { in: 25.4, cm: 10 };
  var PAPER_MM = { A4: [210, 297], A3: [297, 420] };
  var PAGE_MARGIN_MM = 10;
  var EPSILON = 1e-9;

  function rect(name, u0, v0, u1, v1) {
    return { name: name, points: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] };
  }

  function area(points) {
    var sum = 0;
    for (var i = 0; i < points.length; i++) {
      var a = points[i], b = points[(i + 1) % points.length];
      sum += a[0] * b[1] - b[0] * a[1];
    }
    return Math.abs(sum) / 2;
  }

  // Pouch, one piece. Bottom in the middle; front/back fold off its long edges,
  // the two top halves fold off front/back (the zipper splits the top at
  // y = width * reachWidth). End panels are rectangles (width x slant height),
  // split where the zipper ends: the lower part folds off the bottom, the upper
  // parts fold off the top halves. Seams: 4 slanted corners + 1 cross seam per end.
  // Pouch with rounded Front/Back corners (bottomCornerRadius at both bottom
  // corners, topCornerRadius at both top ones; 0 = sharp): tangent length from
  // each corner along its edges, arc lengths, and the straight part of the
  // slanted end between the two arcs.
  function pouchCorners(p) {
    var bottomRadius = p.bottomCornerRadius > 0 ? p.bottomCornerRadius : 0;
    var topRadius = p.topCornerRadius > 0 ? p.topCornerRadius : 0;
    var overhang = (p.lengthTop - p.lengthBottom) / 2;
    var slant = Math.sqrt(p.height * p.height + overhang * overhang);
    var lean = Math.atan2(overhang, p.height);        // slanted end, outwards from vertical
    var bottomAngle = Math.PI / 2 + lean, topAngle = Math.PI / 2 - lean; // interior angles
    var bottomTangent = bottomRadius / Math.tan(bottomAngle / 2);
    var topTangent = topRadius / Math.tan(topAngle / 2);
    return {
      bottomRadius: bottomRadius, topRadius: topRadius, slant: slant,
      bottomTangent: bottomTangent, topTangent: topTangent,
      bottomArc: bottomRadius * (Math.PI - bottomAngle), topArc: topRadius * (Math.PI - topAngle),
      endStraight: slant - bottomTangent - topTangent,
    };
  }

  // Rounded pouch: Front and Back get rounded corners; the gusset runs round
  // them without a crease, so at a rounded corner the bottom (or top half) and
  // its end part are one panel, the arc length long. At a sharp corner the end
  // part folds off as before. The zipper ends the reach fraction down the
  // straight part of each end.
  function pouchRoundedPanels(p) {
    var lengthBottom = p.lengthBottom, width = p.width, height = p.height;
    var overhang = (p.lengthTop - lengthBottom) / 2;
    var c = pouchCorners(p);
    var lowerEnd = c.endStraight * (1 - p.reach), upperEnd = c.endStraight * p.reach;
    var topFrontWidth = width * p.reachWidth;
    var zipperHalf = halfZipper(p);
    var left = -overhang, right = lengthBottom + overhang;
    var frontZipperV = -height - (topFrontWidth - zipperHalf);
    var backZipperV = width + height + (width - topFrontWidth - zipperHalf);
    var radii = [c.bottomRadius, c.bottomRadius, c.topRadius, c.topRadius];
    var panels = [
      { name: 'Front', points: roundCorners([[0, 0], [lengthBottom, 0], [right, -height], [left, -height]], [0, 1, 2, 3], radii) },
      { name: 'Back', points: roundCorners([[0, width], [lengthBottom, width], [right, width + height], [left, width + height]], [0, 1, 2, 3], radii) },
    ];
    // One gusset row, v0..v1: straight part u0..u1 (folds to Front/Back), then
    // on each side the corner arc and the end part.
    function gusset(name, v0, v1, u0, u1, arc, end, rounded) {
      if (!rounded) {
        panels.push(rect(name, u0, v0, u1, v1), rect('End', u0 - end, v0, u0, v1), rect('End', u1, v0, u1 + end, v1));
      } else {
        var uMin = u0 - arc - end, uMax = u1 + arc + end;
        panels.push({ name: name, points: [[uMin, v0], [u0, v0], [u1, v0], [uMax, v0],
                                           [uMax, v1], [u1, v1], [u0, v1], [uMin, v1]] });
      }
      return [u0 - arc - end, u1 + arc + end];
    }
    gusset('Bottom', 0, width, c.bottomTangent, lengthBottom - c.bottomTangent, c.bottomArc, lowerEnd, c.bottomRadius > 0);
    var topU0 = left + c.topTangent, topU1 = right - c.topTangent;
    var span = gusset('Top', frontZipperV, -height, topU0, topU1, c.topArc, upperEnd, c.topRadius > 0);
    gusset('Top', width + height, backZipperV, topU0, topU1, c.topArc, upperEnd, c.topRadius > 0);
    return {
      panels: panels,
      zippers: [[span[0], frontZipperV, span[1], frontZipperV], [span[0], backZipperV, span[1], backZipperV]],
      zipperLength: span[1] - span[0],
    };
  }

  function pouchPanels(p) {
    if (p.topCornerRadius > 0 || p.bottomCornerRadius > 0) return pouchRoundedPanels(p);
    var lengthBottom = p.lengthBottom, width = p.width, height = p.height;
    var overhang = (p.lengthTop - lengthBottom) / 2;
    var slant = Math.sqrt(height * height + overhang * overhang);
    var lowerEnd = slant * (1 - p.reach);   // end panel below the zipper end
    var upperEnd = slant * p.reach;         // end panel above it, split by the zipper
    var topFrontWidth = width * p.reachWidth;
    var topBackWidth = width - topFrontWidth;
    var left = -overhang, right = lengthBottom + overhang;
    var zipperHalf = halfZipper(p);
    var frontZipperV = -height - (topFrontWidth - zipperHalf);
    var backZipperV = width + height + (topBackWidth - zipperHalf);

    var panels = [
      rect('Bottom', 0, 0, lengthBottom, width),
      { name: 'Front', points: [[0, 0], [lengthBottom, 0], [right, -height], [left, -height]] },
      { name: 'Back', points: [[0, width], [lengthBottom, width], [right, width + height], [left, width + height]] },
      rect('Top', left, frontZipperV, right, -height),
      rect('Top', left, width + height, right, backZipperV),
      rect('End', -lowerEnd, 0, 0, width),
      rect('End', lengthBottom, 0, lengthBottom + lowerEnd, width),
      rect('End', left - upperEnd, frontZipperV, left, -height),
      rect('End', right, frontZipperV, right + upperEnd, -height),
      rect('End', left - upperEnd, width + height, left, backZipperV),
      rect('End', right, width + height, right + upperEnd, backZipperV),
    ];
    var zippers = [
      [left - upperEnd, frontZipperV, right + upperEnd, frontZipperV],
      [left - upperEnd, backZipperV, right + upperEnd, backZipperV],
    ];
    return { panels: panels, zippers: zippers, zipperLength: 2 * upperEnd + p.lengthTop };
  }

  // Packing cube, 3 pieces (common construction), packed edge to edge:
  //  - main piece: Top, Back, Bottom in a column, joined by folds;
  //  - two strips, each length + 2 * width long, that wrap the front and both
  //    ends, standing upright right of the main piece. Their widths split the
  //    height at the zipper (height * zipperHeight below it, the rest above);
  //    they touch along one shared line, which is the zipper.
  // Strip ends are sewn to the back's sides, strip long edges to the top and
  // bottom outlines. Touching edges of different pieces are cut lines.
  // gap: space between the pieces (2 x seam allowance), 0 = touching.
  function packingCubePanels(p, gap) {
    gap = gap || 0;
    var length = p.length, width = p.width, height = p.height;
    // each strip gives up half the zipper width at its zipper edge
    var lower = height * p.zipperHeight - halfZipper(p), upper = height * (1 - p.zipperHeight) - halfZipper(p);
    // Rounded corners (front radius f, back radius b): Top and Bottom get
    // quarter circles at their corners. The Back panel narrows to length - 2b
    // (Top/Bottom fold to it only along the straight back); the strips wrap
    // front + ends + all rounded corners up to the Back panel's sides:
    // length + 2 width - 4f - 2b + pi (f + b).
    var f = p.cornerRadius > 0 ? p.cornerRadius : 0;
    var b = p.backCornerRadius > 0 ? p.backCornerRadius : 0;
    var stripLength = length + 2 * width - 4 * f - 2 * b + Math.PI * (f + b);
    var upperLeft = length + gap;
    var lowerLeft = upperLeft + upper + gap;
    var front = 2 * width + height; // the Bottom's front edge
    var rounded = f > 0 || b > 0;
    function corner(centerX, centerY, r, fromAngle, toAngle) {
      return r > 0 ? arcPoints(centerX, centerY, r, fromAngle, toAngle) : [[centerX, centerY]];
    }

    var panels = [
      piece(rounded ? {
        name: 'Top',  // front edge at v = 0, back edge (fold to Back) at v = width
        points: [[b, width], [length - b, width]]
          .concat(corner(length - b, width - b, b, Math.PI / 2, 0).slice(1)) // its first point is the previous point
          .concat(corner(length - f, f, f, 0, -Math.PI / 2))
          .concat(corner(f, f, f, -Math.PI / 2, -Math.PI))
          .concat(corner(b, width - b, b, Math.PI, Math.PI / 2).slice(0, -1)), // its last point is the first point
      } : rect('Top', 0, 0, length, width), 'main'),
      piece(rect('Back', b, width, length - b, width + height), 'main'),
      piece(rounded ? {
        name: 'Bottom', // back edge (fold to Back) at v = width + height, front edge at v = front
        points: [[length - b, width + height], [b, width + height]]
          .concat(corner(b, width + height + b, b, -Math.PI / 2, -Math.PI).slice(1)) // its first point is the previous point
          .concat(corner(f, front - f, f, Math.PI, Math.PI / 2))
          .concat(corner(length - f, front - f, f, Math.PI / 2, 0))
          .concat(corner(length - b, width + height + b, b, 0, -Math.PI / 2).slice(0, -1)), // its last point is the first point
      } : rect('Bottom', 0, width + height, length, front), 'main'),
      piece(rect('Upper strip', upperLeft, 0, upperLeft + upper, stripLength), 'upper strip'),
      piece(rect('Lower strip', lowerLeft, 0, lowerLeft + lower, stripLength), 'lower strip'),
    ];
    // Touching strips share one zipper line; spaced apart, each has its own.
    var zippers = [[lowerLeft, 0, lowerLeft, stripLength]];
    if (gap > 0) zippers.unshift([upperLeft + upper, 0, upperLeft + upper, stripLength]);
    return { panels: panels, zippers: zippers, zipperLength: stripLength };
  }

  // Drawstring Bag, one rectangle 2 * width x (height + 2 * channel): the body
  // plus a channel allowance of twice the channel width. Folds: the vertical
  // middle (one side of the bag) and the line one channel width below the top
  // edge; folding there brings the raw top edge onto the body line, which is
  // sewn to close the channel. Finished bag: height + channel. The body halves
  // narrow to widthBottom on their outer edges. Seams: bottom and the open side,
  // stopping at the channel so the string can go in.
  function drawstringPanels(p) {
    var width = p.width, height = p.height, channel = p.channel, widthBottom = p.widthBottom;
    var left = p.leftCornerRadius > 0 ? p.leftCornerRadius : 0;   // fold side
    var right = p.rightCornerRadius > 0 ? p.rightCornerRadius : 0; // seam side
    // Symmetric (only with a narrower bottom): each half narrows on both sides,
    // half the difference each. The halves then meet only at the top of the
    // body: the V between them is cut out and sewn (the fold stays in the channel).
    var inset = p.symmetric && widthBottom < width ? (width - widthBottom) / 2 : 0;
    var foldBottom = width - inset;        // Front's bottom corner at the middle
    var seamBottom = width - inset - widthBottom;
    var bottom = 2 * channel + height;
    return {
      panels: [
        rect('Channel', 0, 0, width, channel),
        rect('Channel', width, 0, 2 * width, channel),
        rect('Channel', 0, channel, width, 2 * channel),
        rect('Channel', width, channel, 2 * width, 2 * channel),
        // body halves narrow to widthBottom at the bottom on their outer (seam)
        // side; the left (fold-side) and right (seam-side) corner radii round the
        // bottom corners of each half (at the middle fold the two curves meet in
        // a point, matching when folded)
        { name: 'Front', points: roundCorners([[0, 2 * channel], [width, 2 * channel],
          [foldBottom, bottom], [seamBottom, bottom]], [2, 3], [left, right]) },
        { name: 'Back', points: roundCorners([[width, 2 * channel], [2 * width, 2 * channel],
          [2 * width - seamBottom, bottom], [2 * width - foldBottom, bottom]], [2, 3], [right, left]) },
      ],
      zippers: [],
      // where the folded raw edge lands: sewn, not folded
      stitches: [[0, 2 * channel, 2 * width, 2 * channel]],
      zipperLength: null,
    };
  }

  // Drybag, one rectangle 2 * (length + width) wide, made like this:
  //  1. sew the side edges together into a tube (one vertical seam);
  //  2. flatten it with the seam in the middle of one face and sew the bottom
  //     shut (one horizontal seam, which runs along the middle of the base);
  //  3. flatten each bottom corner to the base shape and sew it off across,
  //     then cut away the fabric outside that seam.
  // Flattened that way, the tube folds at the middle of both Width sides,
  // (length + width) / 2 from the pattern's side edges. Around each fold the
  // corner seam is the outline of a width x width/2 notch at the bottom edge
  // (stitch lines; the notch is cut away after sewing). Base: length x width.
  // Zones from the top edge: stiffener channel (2 x strap width, fold at strap
  // width, raw edge sewn at the stitch line), roll-top allowance (dashed line
  // where rolling starts), body (height + width/2, the bottom width/2 forms
  // half the base).
  // Conical option: with topCircumference > the base perimeter the body is a
  // symmetric trapezoid, base perimeter wide at the bottom edge and
  // topCircumference wide at the body top; channel and roll zone stay straight
  // at the top width. Both slanted side edges are sewn together.
  function drybagPanels(p) {
    var strap = p.strapWidth, roll = p.rollAllowance, width = p.width;
    var flatWidth = p.length + width;           // one face of the flattened tube
    var bottomWidth = 2 * flatWidth;            // the base perimeter
    var topWidth = Math.max(p.topCircumference || bottomWidth, bottomWidth);
    var inset = (topWidth - bottomWidth) / 2;   // bottom edge starts this far in
    var bodyTop = 2 * strap + roll;
    var bottom = bodyTop + p.height + width / 2;
    var notchTop = bottom - width / 2;
    var stitches = strap > 0 ? [[0, 2 * strap, topWidth, 2 * strap]] : []; // no channel: no stitch line
    [inset + flatWidth / 2, inset + 1.5 * flatWidth].forEach(function (fold) {
      var left = fold - width / 2, right = fold + width / 2;
      stitches.push([left, bottom, left, notchTop], [left, notchTop, right, notchTop], [right, notchTop, right, bottom]);
    });
    return {
      panels: [
        rect('Channel', 0, 0, topWidth, strap),
        rect('Channel', 0, strap, topWidth, 2 * strap),
        rect('Roll top', 0, 2 * strap, topWidth, bodyTop),
        { name: 'Body', points: [[0, bodyTop], [topWidth, bodyTop],
          [inset + bottomWidth, bottom], [inset, bottom]] },
      ],
      zippers: [],
      stitches: stitches,
      zipperLength: null,
    };
  }

  // Rounds the given corners of a point list with radius r (one number, or
  // one radius per entry of cornerIndexes; 0 leaves that corner sharp): each
  // corner is replaced by an arc tangent to both of its edges (any angle).
  // Neighbours are taken cyclically; for an open polyline pass inner corners only.
  function roundCorners(points, cornerIndexes, radii) {
    var result = [];
    points.forEach(function (corner, i) {
      var which = cornerIndexes.indexOf(i);
      var r = Array.isArray(radii) ? radii[which] : radii;
      if (which === -1 || !(r > 0)) { result.push(corner); return; }
      var prev = points[(i - 1 + points.length) % points.length];
      var next = points[(i + 1) % points.length];
      function unit(to) {
        var dx = to[0] - corner[0], dy = to[1] - corner[1], len = Math.sqrt(dx * dx + dy * dy);
        return [dx / len, dy / len];
      }
      var d1 = unit(prev), d2 = unit(next);
      var angle = Math.acos(Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1])));
      var tangent = r / Math.tan(angle / 2);           // corner to tangent point
      var bisector = [d1[0] + d2[0], d1[1] + d2[1]];
      var bisectorLength = Math.sqrt(bisector[0] * bisector[0] + bisector[1] * bisector[1]);
      var centreDistance = r / Math.sin(angle / 2);
      var centre = [corner[0] + bisector[0] / bisectorLength * centreDistance,
                    corner[1] + bisector[1] / bisectorLength * centreDistance];
      var start = [corner[0] + d1[0] * tangent, corner[1] + d1[1] * tangent];
      var end = [corner[0] + d2[0] * tangent, corner[1] + d2[1] * tangent];
      var from = Math.atan2(start[1] - centre[1], start[0] - centre[0]);
      var turn = Math.atan2(end[1] - centre[1], end[0] - centre[0]) - from;
      while (turn > Math.PI) turn -= 2 * Math.PI;
      while (turn <= -Math.PI) turn += 2 * Math.PI;
      for (var step = 0; step <= 12; step++) {
        var a = from + turn * step / 12;
        result.push([centre[0] + r * Math.cos(a), centre[1] + r * Math.sin(a)]);
      }
    });
    return result;
  }

  // Quarter-circle points from fromAngle to toAngle (radians), both ends included.
  function arcPoints(centerX, centerY, radius, fromAngle, toAngle) {
    var steps = 12, points = [];
    for (var i = 0; i <= steps; i++) {
      var angle = fromAngle + (toAngle - fromAngle) * i / steps;
      points.push([centerX + radius * Math.cos(angle), centerY + radius * Math.sin(angle)]);
    }
    return points;
  }

  // Cylinder Bag, two pieces:
  //  - side panel, the circumference (pi x diameter) wide. Zones from the top
  //    edge: channel (2 x channel width, fold at the channel width, raw edge
  //    sewn at the stitch line), rest of the closure allowance (the fabric
  //    the string gathers shut: half the diameter, channel included; dashed
  //    line where it starts), body (height). Finished height: height + half
  //    the diameter. The side edges are sewn together up to the channel; the
  //    bottom edge is sewn round the bottom circle;
  //  - bottom circle (diameter), below the side panel.
  // gap: space between the pieces (2 x seam allowance), 0 = touching.
  var CIRCLE_STEPS = 72;

  function cylinderPanels(p, gap) {
    var channel = p.channel, diameter = p.diameter, radius = diameter / 2;
    var circumference = Math.PI * diameter;
    var bodyTop = channel + radius, bottom = bodyTop + p.height; // fold at v = channel
    var centreV = bottom + gap + radius, circle = [];
    for (var i = 0; i < CIRCLE_STEPS; i++) {
      var angle = 2 * Math.PI * i / CIRCLE_STEPS;
      circle.push([radius + radius * Math.cos(angle), centreV + radius * Math.sin(angle)]);
    }
    return {
      panels: [
        rect('Channel', 0, 0, circumference, channel),
        rect('Channel', 0, channel, circumference, 2 * channel),
        rect('Closure', 0, 2 * channel, circumference, bodyTop),
        rect('Body', 0, bodyTop, circumference, bottom),
        piece({ name: 'Bottom', points: circle }, 'bottom'),
      ],
      zippers: [],
      // where the folded raw edge lands: sewn, not folded
      stitches: [[0, 2 * channel, circumference, 2 * channel]],
      zipperLength: null,
    };
  }

  // Zipper width: the zipper itself fills this much of the finished bag, so
  // each panel edge sewn to it is cut back by half of it (as zipworks does).
  // The seam allowance is then added to that edge like any other.
  function halfZipper(p) { return p.zipperWidth > 0 ? p.zipperWidth / 2 : 0; }

  function piece(panel, name) {
    panel.piece = name;
    return panel;
  }

  function round1(value) { return String(Number(value.toFixed(1))); }

  // "23 x 10 cm" (along the length x across). A trapezoid (two different
  // lengths) reads "29/23 x 8 cm": longer / shorter side, then its height.
  function panelSize(panel, unit) {
    var us = panel.points.map(function (point) { return point[0]; });
    var vs = panel.points.map(function (point) { return point[1]; });
    var across = Math.max.apply(null, vs) - Math.min.apply(null, vs);
    var lengths = [];
    panel.points.forEach(function (point, i) {
      var next = panel.points[(i + 1) % panel.points.length];
      if (Math.abs(point[1] - next[1]) < EPSILON) lengths.push(Math.abs(next[0] - point[0]));
    });
    lengths.sort(function (a, b) { return b - a; });
    var along = panel.points.length === 4 && lengths.length === 2 && Math.abs(lengths[0] - lengths[1]) > EPSILON
      ? round1(lengths[0]) + '/' + round1(lengths[1])
      : round1(Math.max.apply(null, us) - Math.min.apply(null, us));
    return along + ' x ' + round1(across) + ' ' + unit;
  }

  // Closed outline(s) of one piece from its boundary edges ([x1,y1,x2,y2]),
  // as point lists with collinear points removed.
  function chainLoops(boundaryEdges) {
    var unused = boundaryEdges.slice();
    var loops = [];
    function same(a, b) { return Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6; }
    while (unused.length) {
      var first = unused.shift();
      var loop = [[first[0], first[1]]];
      var current = [first[2], first[3]];
      var guard = boundaryEdges.length + 1;
      while (!same(current, loop[0]) && guard-- > 0) {
        loop.push(current);
        var nextIndex = -1, reversed = false;
        for (var i = 0; i < unused.length; i++) {
          if (same([unused[i][0], unused[i][1]], current)) { nextIndex = i; break; }
          if (same([unused[i][2], unused[i][3]], current)) { nextIndex = i; reversed = true; break; }
        }
        if (nextIndex === -1) break; // open chain: should not happen
        var edge = unused.splice(nextIndex, 1)[0];
        current = reversed ? [edge[0], edge[1]] : [edge[2], edge[3]];
      }
      loops.push(loop.filter(function (point, i) {
        var prev = loop[(i - 1 + loop.length) % loop.length], next = loop[(i + 1) % loop.length];
        var cross = (point[0] - prev[0]) * (next[1] - point[1]) - (point[1] - prev[1]) * (next[0] - point[0]);
        return Math.abs(cross) > 1e-9;
      }));
    }
    return loops;
  }

  // Polygon grown outwards by distance (mitred corners).
  function offsetPolygon(points, distance) {
    var signed = 0;
    points.forEach(function (point, i) {
      var next = points[(i + 1) % points.length];
      signed += point[0] * next[1] - next[0] * point[1];
    });
    var loop = signed > 0 ? points : points.slice().reverse(); // counter-clockwise
    function normal(a, b) {
      var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.sqrt(dx * dx + dy * dy);
      return [dy / len, -dx / len]; // right-hand normal: outward for counter-clockwise
    }
    var grown = [];
    loop.forEach(function (point, i) {
      var prev = loop[(i - 1 + loop.length) % loop.length], next = loop[(i + 1) % loop.length];
      var n1 = normal(prev, point), n2 = normal(point, next);
      var bend = 1 + n1[0] * n2[0] + n1[1] * n2[1]; // 2 = straight on, 1 = right angle, 0 = turned back
      if (bend < 0.5) {
        // Very sharp corner: a mitre would shoot far out, so offset each edge's end
        // separately (bevel). At an inward point the two offset edges then overlap
        // in a small loop, which removeSelfIntersections cuts off at the crossing.
        grown.push([point[0] + distance * n1[0], point[1] + distance * n1[1]],
                   [point[0] + distance * n2[0], point[1] + distance * n2[1]]);
      } else {
        var k = distance / bend;
        grown.push([point[0] + k * (n1[0] + n2[0]), point[1] + k * (n1[1] + n2[1])]);
      }
    });
    return removeSelfIntersections(grown);
  }

  // Where two curves meet in a sharp inward point (e.g. the drawstring bag's
  // rounded corners at the middle fold), the offset outline crosses itself and
  // forms a small loop with a spike. Cut such loops off at the crossing point.
  function removeSelfIntersections(points) {
    function crossing(a, b, c, d) {
      var rX = b[0] - a[0], rY = b[1] - a[1], sX = d[0] - c[0], sY = d[1] - c[1];
      var denominator = rX * sY - rY * sX;
      if (Math.abs(denominator) < 1e-12) return null;
      var t = ((c[0] - a[0]) * sY - (c[1] - a[1]) * sX) / denominator;
      var u = ((c[0] - a[0]) * rY - (c[1] - a[1]) * rX) / denominator;
      if (t <= 1e-9 || t >= 1 - 1e-9 || u <= 1e-9 || u >= 1 - 1e-9) return null;
      return [a[0] + t * rX, a[1] + t * rY];
    }
    for (var pass = 0; pass < 100; pass++) {
      var n = points.length, cut = null;
      for (var i = 0; i < n && !cut; i++) {
        for (var j = i + 2; j < n && !cut; j++) {
          if (i === 0 && j === n - 1) continue; // neighbours through the closing edge
          var hit = crossing(points[i], points[(i + 1) % n], points[j], points[(j + 1) % n]);
          if (hit) cut = { i: i, j: j, hit: hit };
        }
      }
      if (!cut) return points;
      var loopSize = cut.j - cut.i; // points i+1 .. j
      points = loopSize <= n - loopSize
        ? points.slice(0, cut.i + 1).concat([cut.hit], points.slice(cut.j + 1))   // drop the small loop
        : [cut.hit].concat(points.slice(cut.i + 1, cut.j + 1));                   // keep only the loop
    }
    return points;
  }

  function edgeKey(a, b) {
    var ka = a[0].toFixed(6) + ',' + a[1].toFixed(6);
    var kb = b[0].toFixed(6) + ',' + b[1].toFixed(6);
    return ka < kb ? ka + '|' + kb : kb + '|' + ka;
  }

  function isPoint(line) {
    return Math.abs(line[0] - line[2]) < EPSILON && Math.abs(line[1] - line[3]) < EPSILON;
  }

  // Returns the pattern in millimetres, moved so its bounding box starts at 0,0:
  // { widthMm, heightMm, cuts, folds, zippers, stitches: [[x1,y1,x2,y2]], labels: [{text,x0,y0,x1,y1}],
  //   zipperLength (user units), panelCount }
  function buildPattern(params) {
    var scale = MM_PER_UNIT[params.units] || MM_PER_UNIT.cm;
    var seamAllowance = params.seamAllowance > 0 ? params.seamAllowance : 0;
    var raw = params.type === 'Packing Cube' ? packingCubePanels(params, 2 * seamAllowance)
      : params.type === 'Drawstring Bag' ? drawstringPanels(params)
      : params.type === 'Drybag' ? drybagPanels(params)
      : params.type === 'Cylinder Bag' ? cylinderPanels(params, 2 * seamAllowance)
      : pouchPanels(params);
    var panels = raw.panels.filter(function (panel) { return area(panel.points) > EPSILON; });

    var edges = {};
    panels.forEach(function (panel) {
      panel.points.forEach(function (point, i) {
        var next = panel.points[(i + 1) % panel.points.length];
        var key = edgeKey(point, next);
        var pieceName = panel.piece || 'main';
        if (!edges[key]) edges[key] = { pieces: [], line: [point[0], point[1], next[0], next[1]] };
        edges[key].pieces.push(pieceName);
      });
    });

    var stitches = (raw.stitches || []).slice();
    // An edge on a stitch line is drawn as that stitch line instead.
    function onStitch(line) {
      return stitches.some(function (stitch) {
        return [[line[0], line[1]], [line[2], line[3]]].every(function (point) {
          var dx = stitch[2] - stitch[0], dy = stitch[3] - stitch[1];
          var cross = (point[0] - stitch[0]) * dy - (point[1] - stitch[1]) * dx;
          var t = ((point[0] - stitch[0]) * dx + (point[1] - stitch[1]) * dy) / (dx * dx + dy * dy);
          return Math.abs(cross) < EPSILON && t > -EPSILON && t < 1 + EPSILON;
        });
      });
    }
    var cuts = [], folds = [], outline = {};
    Object.keys(edges).forEach(function (key) {
      var edge = edges[key];
      if (isPoint(edge.line)) return;
      // Shared by two panels of the same piece: fold. Otherwise (outline, or
      // where two separate pieces touch): one cut line.
      var isFold = edge.pieces.length > 1 && edge.pieces[0] === edge.pieces[1];
      if (isFold) {
        if (!onStitch(edge.line)) folds.push(edge.line);
        return;
      }
      cuts.push(edge.line);
      (outline[edge.pieces[0]] = outline[edge.pieces[0]] || []).push(edge.line);
    });

    // Seam allowance: the finished outline becomes the stitch line, and the
    // cut line runs seamAllowance outside it, per piece.
    if (seamAllowance > 0) {
      stitches = stitches.concat(cuts);
      cuts = [];
      Object.keys(outline).forEach(function (pieceName) {
        chainLoops(outline[pieceName]).forEach(function (loop) {
          var grown = offsetPolygon(loop, seamAllowance);
          grown.forEach(function (point, i) {
            var next = grown[(i + 1) % grown.length];
            cuts.push([point[0], point[1], next[0], next[1]]);
          });
        });
      });
    }

    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    cuts.forEach(function (line) {
      minX = Math.min(minX, line[0], line[2]); maxX = Math.max(maxX, line[0], line[2]);
      minY = Math.min(minY, line[1], line[3]); maxY = Math.max(maxY, line[1], line[3]);
    });

    function toMm(line) {
      return [(line[0] - minX) * scale, (line[1] - minY) * scale,
              (line[2] - minX) * scale, (line[3] - minY) * scale];
    }
    cuts = cuts.map(toMm);
    folds = folds.map(toMm);

    // One label per panel, with the panel's bounding box (mm) so every page
    // showing part of the panel can label that part.
    var labels = panels.map(function (panel) {
      var xs = panel.points.map(function (point) { return (point[0] - minX) * scale; });
      var ys = panel.points.map(function (point) { return (point[1] - minY) * scale; });
      return {
        text: panel.name,
        size: panelSize(panel, params.units),
        x0: Math.min.apply(null, xs), x1: Math.max.apply(null, xs),
        y0: Math.min.apply(null, ys), y1: Math.max.apply(null, ys),
      };
    });

    return {
      widthMm: (maxX - minX) * scale,
      heightMm: (maxY - minY) * scale,
      cuts: cuts,
      folds: folds,
      zippers: raw.zippers.filter(function (line) { return !isPoint(line); }).map(toMm),
      stitches: stitches.map(toMm),
      labels: labels,
      seamAllowance: seamAllowance,
      zipperLength: raw.zipperLength,
      panelCount: panels.length,
    };
  }

  // Liang-Barsky: the part of a line inside the rectangle, or null.
  function clipLine(line, x0, y0, x1, y1) {
    var dx = line[2] - line[0], dy = line[3] - line[1];
    var p = [-dx, dx, -dy, dy];
    var q = [line[0] - x0, x1 - line[0], line[1] - y0, y1 - line[1]];
    var tMin = 0, tMax = 1;
    for (var i = 0; i < 4; i++) {
      if (Math.abs(p[i]) < EPSILON) {
        if (q[i] < -EPSILON) return null;
      } else {
        var t = q[i] / p[i];
        if (p[i] < 0) tMin = Math.max(tMin, t); else tMax = Math.min(tMax, t);
      }
    }
    if (tMax - tMin < EPSILON) return null;
    return [line[0] + tMin * dx, line[1] + tMin * dy, line[0] + tMax * dx, line[1] + tMax * dy];
  }

  // Labels the part of each panel that falls on the tile, at the centre of
  // that part, when the part is big enough to hold the text.
  var MIN_LABEL_PART_MM = 15;
  function tileLabels(labels, x0, y0, x1, y1) {
    return labels.map(function (label, index) {
      var left = Math.max(label.x0, x0), right = Math.min(label.x1, x1);
      var top = Math.max(label.y0, y0), bottom = Math.min(label.y1, y1);
      if (right - left < MIN_LABEL_PART_MM || bottom - top < MIN_LABEL_PART_MM) return null;
      return {
        text: label.text,
        index: index,
        partArea: (right - left) * (bottom - top),
        x: (left + right) / 2 - x0,
        y: (top + bottom) / 2 - y0,
      };
    }).filter(Boolean);
  }

  // A panel split over pages gets its name on each part, but its size only
  // once: on the page holding the biggest part of it.
  function addSizesOnce(tiles, labels) {
    var best = {};
    tiles.forEach(function (tile) {
      tile.labels.forEach(function (label) {
        if (!best[label.index] || label.partArea > best[label.index].partArea) best[label.index] = label;
      });
    });
    Object.keys(best).forEach(function (index) { best[index].size = labels[index].size; });
  }

  // Splits the pattern over pages of the given paper at 1:1. Picks the
  // orientation needing fewer pages (portrait on a tie). Tiles with nothing
  // on them are left out. Tile coordinates are relative to the tile's corner.
  function layoutPages(pattern, paper) {
    var size = PAPER_MM[paper] || PAPER_MM.A4;
    var options = [
      { orientation: 'portrait', pageWidth: size[0], pageHeight: size[1] },
      { orientation: 'landscape', pageWidth: size[1], pageHeight: size[0] },
    ].map(function (option) {
      option.printWidth = option.pageWidth - 2 * PAGE_MARGIN_MM;
      option.printHeight = option.pageHeight - 2 * PAGE_MARGIN_MM;
      option.columns = Math.max(1, Math.ceil(pattern.widthMm / option.printWidth - EPSILON));
      option.rows = Math.max(1, Math.ceil(pattern.heightMm / option.printHeight - EPSILON));
      return option;
    });
    var layout = options[1].columns * options[1].rows < options[0].columns * options[0].rows
      ? options[1] : options[0];

    layout.paper = paper;
    layout.margin = PAGE_MARGIN_MM;
    layout.tiles = [];
    for (var row = 0; row < layout.rows; row++) {
      for (var column = 0; column < layout.columns; column++) {
        var x0 = column * layout.printWidth, y0 = row * layout.printHeight;
        var x1 = x0 + layout.printWidth, y1 = y0 + layout.printHeight;
        var clip = function (lines) {
          return lines.map(function (line) { return clipLine(line, x0, y0, x1, y1); })
            .filter(Boolean)
            .map(function (line) { return [line[0] - x0, line[1] - y0, line[2] - x0, line[3] - y0]; });
        };
        var tile = {
          row: row,
          column: column,
          name: String.fromCharCode(65 + row) + (column + 1), // A1, A2, B1, ...
          cuts: clip(pattern.cuts),
          folds: clip(pattern.folds),
          zippers: clip(pattern.zippers),
          stitches: clip(pattern.stitches),
          labels: tileLabels(pattern.labels, x0, y0, x1, y1),
        };
        if (tile.cuts.length || tile.folds.length || tile.zippers.length || tile.stitches.length) {
          layout.tiles.push(tile);
        }
      }
    }
    addSizesOnce(layout.tiles, pattern.labels);
    return layout;
  }

  var api = {
    buildPattern: buildPattern,
    layoutPages: layoutPages,
    clipLine: clipLine,
    MM_PER_UNIT: MM_PER_UNIT,
    PAPER_MM: PAPER_MM,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ZwPattern = api;
})(this);
