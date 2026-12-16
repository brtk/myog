// Pure geometry for the zipper-pouch 3D preview. No DOM and no Plotly.
// Works as a browser global (window.ZwGeometry) and as a CommonJS module (for tests).
//
// The traces mirror the figure the zipworks Shiny app builds server-side in R
// (captured live; see test/fixtures.json). Each trace is one scatter3d line.
(function (root) {
  'use strict';

  var BLACK = 'rgba(0,0,0,1)';
  var GREY = 'rgba(190,190,190,1)';

  function seg(x, y, z, color, width, dash) {
    return { x: x, y: y, z: z, color: color, width: width, dash: dash || '' };
  }

  // Pouch: trapezoid prism. Bottom runs x = 0..lengthBottom; top is centred over it.
  // The zipper runs along the top at y = width * reachWidth (0.5 = centre line,
  // as in the original app) and down both end panels to height h * (1 - reach)
  // on the slanted end edges.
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

  // Rounded pouch: the Front/Back outline (y = 0 and y = width) is rounded; the
  // gusset (bottom, ends, top) runs round the curves. Grey lines across the
  // gusset at each corner's middle (the crease when sharp). The zipper ends
  // the reach fraction down the straight part of each end.
  function pouchRoundedSegments(p) {
    var lengthBottom = p.lengthBottom, width = p.width, height = p.height;
    var overhang = (p.lengthTop - lengthBottom) / 2;
    var c = pouchCorners(p);
    var outline = [[0, 0], [lengthBottom, 0], [lengthBottom + overhang, height], [-overhang, height]];
    var radii = [c.bottomRadius, c.bottomRadius, c.topRadius, c.topRadius];
    // points of each corner (one point when sharp): bottom-left, bottom-right,
    // top-right, top-left, each from its incoming edge to its outgoing edge
    var arcs = outline.map(function (corner, i) {
      return roundCorners([outline[(i + 3) % 4], corner, outline[(i + 1) % 4]], [1], radii[i]).slice(1, -1);
    });
    function first(points) { return points[0]; }
    function last(points) { return points[points.length - 1]; }
    function lerp(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
    function path(points, y, color, lineWidth, dash) {
      return seg(points.map(function (q) { return q[0]; }), points.map(function () { return y; }),
                 points.map(function (q) { return q[1]; }), color, lineWidth, dash);
    }
    var leftEnd = lerp(last(arcs[3]), first(arcs[0]), p.reach);
    var rightEnd = lerp(first(arcs[2]), last(arcs[1]), p.reach);
    var segs = [];
    [0, width].forEach(function (y) {
      segs.push(path(arcs[1].concat(arcs[2]), y, BLACK, 5));             // right end seam
      segs.push(path(arcs[3].concat(arcs[0]), y, BLACK, 5));             // left end seam
      segs.push(path([last(arcs[0]), first(arcs[1])], y, GREY, 3));      // bottom fold
      segs.push(path([last(arcs[2]), first(arcs[3])], y, GREY, 3));      // top fold
    });
    arcs.forEach(function (points) {
      var middle = points[Math.floor(points.length / 2)];
      segs.push(seg([middle[0], middle[0]], [0, width], [middle[1], middle[1]], GREY, 3));
    });
    [leftEnd, rightEnd].forEach(function (end) {
      segs.push(seg([end[0], end[0]], [0, width], [end[1], end[1]], BLACK, 5));
    });
    var zipper = [leftEnd].concat(arcs[3].slice().reverse(), arcs[2].slice().reverse(), [rightEnd]);
    segs.push(path(zipper, width * p.reachWidth, BLACK, 10, 'dot'));
    return segs;
  }

  function pouchSegments(p) {
    if (p.topCornerRadius > 0 || p.bottomCornerRadius > 0) return pouchRoundedSegments(p);
    var lengthBottom = p.lengthBottom, width = p.width, height = p.height;
    var zipperY = width * p.reachWidth;
    var overhang = (p.lengthTop - lengthBottom) / 2; // top extends this far past each bottom end
    var zipperEndHeight = height * (1 - p.reach);
    var endInset = overhang * zipperEndHeight / height; // slanted edge x-offset at that height
    var leftEndX = -endInset;
    var rightEndX = lengthBottom + endInset;
    var topLeftX = -overhang;
    var topRightX = lengthBottom + overhang;

    return [
      // slanted end edges (bottom corner to top corner)
      seg([0, topLeftX], [0, 0], [0, height], BLACK, 5),
      seg([lengthBottom, topRightX], [0, 0], [0, height], BLACK, 5),
      seg([0, topLeftX], [width, width], [0, height], BLACK, 5),
      seg([lengthBottom, topRightX], [width, width], [0, height], BLACK, 5),
      // where the zipper ends on each end panel
      seg([leftEndX, leftEndX], [0, width], [zipperEndHeight, zipperEndHeight], BLACK, 5),
      seg([rightEndX, rightEndX], [0, width], [zipperEndHeight, zipperEndHeight], BLACK, 5),
      // bottom rectangle
      seg([0, 0], [0, width], [0, 0], GREY, 3),
      seg([lengthBottom, lengthBottom], [0, width], [0, 0], GREY, 3),
      seg([0, lengthBottom], [0, 0], [0, 0], GREY, 3),
      seg([0, lengthBottom], [width, width], [0, 0], GREY, 3),
      // top rectangle
      seg([topLeftX, topRightX], [0, 0], [height, height], GREY, 3),
      seg([topLeftX, topRightX], [width, width], [height, height], GREY, 3),
      seg([topLeftX, topLeftX], [0, width], [height, height], GREY, 3),
      seg([topRightX, topRightX], [0, width], [height, height], GREY, 3),
      // zipper path
      seg([leftEndX, topLeftX, topRightX, rightEndX],
          [zipperY, zipperY, zipperY, zipperY],
          [zipperEndHeight, height, height, zipperEndHeight], BLACK, 10, 'dot'),
    ];
  }

  // Packing cube: plain box. The zipper wraps three sides (both ends and the
  // front face y = 0) at height * zipperHeight (0 = bottom, 1 = top; the
  // original app always used 0.5), so the front verticals are grey.
  // Rounded front corners (radius r): the outline of the bottom/top/zipper
  // level from the back-left corner round the front to the back-right corner.
  var ARC_STEPS = 12; // straight pieces per quarter circle

  function arcPoints(centerX, centerY, radius, fromAngle, toAngle) {
    var points = [];
    for (var i = 0; i <= ARC_STEPS; i++) {
      var angle = fromAngle + (toAngle - fromAngle) * i / ARC_STEPS;
      points.push([centerX + radius * Math.cos(angle), centerY + radius * Math.sin(angle)]);
    }
    return points;
  }

  // A corner: quarter-circle points, or just the corner point when r = 0.
  function corner(centerX, centerY, r, fromAngle, toAngle) {
    return r > 0 ? arcPoints(centerX, centerY, r, fromAngle, toAngle) : [[centerX, centerY]];
  }

  // Outline of the bottom/top/zipper level from the back-left end of the back
  // panel, round the back-left, front-left, front-right and back-right corners,
  // to the back-right end of the back panel (front at y = 0, back at y = width).
  function cubeOutline(length, width, front, back) {
    return corner(back, width - back, back, 0.5 * Math.PI, Math.PI)                   // back-left
      .concat(corner(front, front, front, Math.PI, 1.5 * Math.PI))                   // front-left
      .concat(corner(length - front, front, front, 1.5 * Math.PI, 2 * Math.PI))      // front-right
      .concat(corner(length - back, width - back, back, 0, 0.5 * Math.PI));          // back-right
  }

  // Packing cube with rounded vertical corners (front radius p.cornerRadius,
  // back radius p.backCornerRadius). Rounded corners have no crease (a grey
  // line at each arc's middle hints the curve). The bottom/top outlines are
  // the strip seams; the back folds run along the straight back only, and the
  // back panel's sides (where the strip ends are sewn) are the back verticals.
  function roundedPackingCubeSegments(p) {
    var length = p.length, width = p.width, height = p.height;
    var front = p.cornerRadius > 0 ? p.cornerRadius : 0;
    var back = p.backCornerRadius > 0 ? p.backCornerRadius : 0;
    var zipperHeight = height * p.zipperHeight;
    var outline = cubeOutline(length, width, front, back);
    var xs = outline.map(function (point) { return point[0]; });
    var ys = outline.map(function (point) { return point[1]; });
    function level(z) { return xs.map(function () { return z; }); }
    function vertical(x, y, color, lineWidth) { return seg([x, x], [y, y], [0, height], color, lineWidth); }
    var frontInset = front * (1 - Math.SQRT1_2), backInset = back * (1 - Math.SQRT1_2); // arc middles
    var segments = [];
    if (front > 0) {
      segments.push(vertical(frontInset, frontInset, GREY, 3), vertical(length - frontInset, frontInset, GREY, 3));
    } else {
      segments.push(vertical(0, 0, GREY, 5), vertical(length, 0, GREY, 5));
    }
    if (back > 0) {
      segments.push(vertical(backInset, width - backInset, GREY, 3), vertical(length - backInset, width - backInset, GREY, 3));
    }
    return segments.concat([
      vertical(back, width, BLACK, 5),
      vertical(length - back, width, BLACK, 5),
      seg(xs, ys, level(0), BLACK, 5),
      seg([back, length - back], [width, width], [0, 0], BLACK, 3),
      seg(xs, ys, level(height), BLACK, 5),
      seg([back, length - back], [width, width], [height, height], BLACK, 3),
      seg(xs, ys, level(zipperHeight), BLACK, 10, 'dot'),
    ]);
  }

  function packingCubeSegments(p) {
    if (p.cornerRadius > 0 || p.backCornerRadius > 0) return roundedPackingCubeSegments(p);
    var length = p.length, width = p.width, height = p.height;
    var zipperHeight = height * p.zipperHeight;

    return [
      seg([0, 0], [0, 0], [0, height], GREY, 5),
      seg([length, length], [0, 0], [0, height], GREY, 5),
      seg([0, 0], [width, width], [0, height], BLACK, 5),
      seg([length, length], [width, width], [0, height], BLACK, 5),
      seg([0, 0], [0, width], [0, 0], BLACK, 5),
      seg([length, length], [0, width], [0, 0], BLACK, 5),
      seg([0, length], [0, 0], [0, 0], BLACK, 3),
      seg([0, length], [width, width], [0, 0], BLACK, 3),
      seg([0, length], [0, 0], [height, height], BLACK, 5),
      seg([0, length], [width, width], [height, height], BLACK, 5),
      seg([0, 0], [0, width], [height, height], BLACK, 3),
      seg([length, length], [0, width], [height, height], BLACK, 3),
      seg([0, 0, length, length], [width, 0, 0, width],
          [zipperHeight, zipperHeight, zipperHeight, zipperHeight], BLACK, 10, 'dot'),
    ];
  }

  // Drawstring Bag, shown flat in the plane y = 0 (its true shape when empty).
  // height is the bag body; the string channel (width p.channel) sits on top,
  // so the finished bag is height + channel high. Side x = 0 is the fold of the
  // one-piece pattern, side x = width and the bottom are seams; the top edge is
  // the channel fold, the channel is sewn down at the body height. The string
  // runs through the middle of the channel.
  // widthBottom narrows the body towards the bottom on the seam side only.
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

  // Bottom corners: leftCornerRadius rounds the fold side (x = 0),
  // rightCornerRadius the seam side (x = widthBottom); 0 = sharp.
  function drawstringSegments(p) {
    var width = p.width, height = p.height, widthBottom = p.widthBottom;
    var top = height + p.channel;
    var stringHeight = height + p.channel / 2;
    var left = p.leftCornerRadius > 0 ? p.leftCornerRadius : 0;
    var right = p.rightCornerRadius > 0 ? p.rightCornerRadius : 0;
    // Symmetric (only with a narrower bottom): both sides slant, so the left
    // side is a seam too; it folds only through the channel.
    var inset = p.symmetric && widthBottom < width ? (width - widthBottom) / 2 : 0;
    if (inset > 0) {
      var path = roundCorners([[0, height], [inset, 0], [inset + widthBottom, 0], [width, height]], [1, 2], [left, right]);
      return [
        seg([0, 0], [0, 0], [height, top], GREY, 3),
        seg(path.map(function (q) { return q[0]; }), path.map(function () { return 0; }),
            path.map(function (q) { return q[1]; }), BLACK, 5),
        seg([width, width], [0, 0], [height, top], BLACK, 5),
        seg([0, width], [0, 0], [top, top], GREY, 3),
        seg([0, width], [0, 0], [height, height], BLACK, 3, 'dash'),
        seg([0, width], [0, 0], [stringHeight, stringHeight], BLACK, 10, 'dot'),
      ];
    }
    if (left > 0 || right > 0) {
      // fold side -> fold corner -> seam corner -> seam side, corners rounded;
      // the first point is dropped: the seam starts where the fold-side curve starts
      var seam = roundCorners([[0, height], [0, 0], [widthBottom, 0], [width, height]], [1, 2], [left, right]).slice(1);
      return [
        seg([0, 0], [0, 0], [seam[0][1], top], GREY, 3),
        seg(seam.map(function (q) { return q[0]; }), seam.map(function () { return 0; }),
            seam.map(function (q) { return q[1]; }), BLACK, 5),
        seg([width, width], [0, 0], [height, top], BLACK, 5),
        seg([0, width], [0, 0], [top, top], GREY, 3),
        seg([0, width], [0, 0], [height, height], BLACK, 3, 'dash'),
        seg([0, width], [0, 0], [stringHeight, stringHeight], BLACK, 10, 'dot'),
      ];
    }
    return [
      seg([0, 0], [0, 0], [0, top], GREY, 3),
      seg([widthBottom, width], [0, 0], [0, height], BLACK, 5),
      seg([width, width], [0, 0], [height, top], BLACK, 5),
      seg([0, widthBottom], [0, 0], [0, 0], BLACK, 5),
      seg([0, width], [0, 0], [top, top], GREY, 3),
      seg([0, width], [0, 0], [height, height], BLACK, 3, 'dash'),
      seg([0, width], [0, 0], [stringHeight, stringHeight], BLACK, 10, 'dot'),
    ];
  }

  // Drybag: a tube lofted from a length x width base (z = 0) to a round top of
  // the same circumference. Cross-sections blend linearly from the rectangle
  // to the circle with height. Zones from the top: stiffener channel (strap
  // width), roll-top allowance, body. Seams: one vertical seam in the middle
  // of the front (Length) face; on the base, one seam along its middle and a
  // corner seam across each end.
  var DRYBAG_SAMPLES_PER_SIDE = 16;

  function drybagTop(p) { return p.height + p.rollAllowance + p.strapWidth; }

  // Point on the base outline at distance t along it, starting at corner (0, 0)
  // and going counter-clockwise, blended (fraction f) towards the top circle.
  function drybagPoint(p, t, f) {
    var length = p.length, width = p.width;
    var perimeter = 2 * (length + width);
    t = ((t % perimeter) + perimeter) % perimeter;
    var x, y;
    if (t <= length) { x = t; y = 0; }
    else if (t <= length + width) { x = length; y = t - length; }
    else if (t <= 2 * length + width) { x = length - (t - length - width); y = width; }
    else { x = 0; y = width - (t - 2 * length - width); }
    // top circle: topCircumference when the bag flares (conical), else the base perimeter
    var radius = (p.topCircumference || perimeter) / (2 * Math.PI);
    var startAngle = Math.atan2(-width / 2, -length / 2); // corner (0, 0) direction
    var angle = startAngle + 2 * Math.PI * t / perimeter;
    var circleX = length / 2 + radius * Math.cos(angle);
    var circleY = width / 2 + radius * Math.sin(angle);
    return [x + f * (circleX - x), y + f * (circleY - y)];
  }

  function drybagRing(p, f) {
    var sides = [p.length, p.width, p.length, p.width];
    var xs = [], ys = [], t = 0;
    sides.forEach(function (side) {
      for (var i = 0; i < DRYBAG_SAMPLES_PER_SIDE; i++) {
        var point = drybagPoint(p, t + side * i / DRYBAG_SAMPLES_PER_SIDE, f);
        xs.push(point[0]); ys.push(point[1]);
      }
      t += side;
    });
    xs.push(xs[0]); ys.push(ys[0]);
    return { x: xs, y: ys };
  }

  function drybagSegments(p) {
    var length = p.length, width = p.width;
    var top = drybagTop(p);
    function ring(z, color, lineWidth, dash) {
      var r = drybagRing(p, z / top);
      return seg(r.x, r.y, r.x.map(function () { return z; }), color, lineWidth, dash);
    }
    function rise(t, color, lineWidth) {
      var bottom = drybagPoint(p, t, 0), upper = drybagPoint(p, t, 1);
      return seg([bottom[0], upper[0]], [bottom[1], upper[1]], [0, top], color, lineWidth);
    }
    var perimeter = 2 * (length + width);
    return [
      // base: corner seams across the ends, bottom seam along the middle,
      // creases along the long sides
      seg([0, 0], [0, width], [0, 0], BLACK, 5),
      seg([length, length], [0, width], [0, 0], BLACK, 5),
      seg([0, length], [width / 2, width / 2], [0, 0], BLACK, 5),
      seg([0, length], [0, 0], [0, 0], GREY, 3),
      seg([0, length], [width, width], [0, 0], GREY, 3),
      // the one vertical seam, middle of the front face
      rise(length / 2, BLACK, 5),
      // corner creases
      rise(0, GREY, 3), rise(length, GREY, 3), rise(length + width, GREY, 3), rise(perimeter - width, GREY, 3),
      ring(top, GREY, 3),                                   // top edge (channel fold)
    ].concat(
      p.rollAllowance > 0 ? [ring(p.height, BLACK, 3, 'dash')] : [],                 // roll-top starts here
      p.strapWidth > 0 ? [ring(p.height + p.rollAllowance, BLACK, 3, 'dash')] : []    // channel stitch line
    );
  }

  // Cylinder Bag: round bottom (diameter), straight side, centred on
  // (r, r). Above the body (height) the closure allowance (half the diameter:
  // the fabric the string gathers shut), the drawstring channel at its top.
  // One vertical side seam at the front (y = 0), from the bottom up to the channel.
  var CYLINDER_STEPS = 72;

  function cylinderTop(p) { return p.height + p.diameter / 2; }

  function cylinderSegments(p) {
    var r = p.diameter / 2, top = cylinderTop(p), channelBottom = top - p.channel;
    function point(angle) { return [r + r * Math.cos(angle), r + r * Math.sin(angle)]; }
    function ring(z, color, lineWidth, dash) {
      var xs = [], ys = [], zs = [];
      for (var i = 0; i <= CYLINDER_STEPS; i++) {
        var q = point(-Math.PI / 2 + 2 * Math.PI * i / CYLINDER_STEPS); // starts and ends at the seam
        xs.push(q[0]); ys.push(q[1]); zs.push(z);
      }
      return seg(xs, ys, zs, color, lineWidth, dash);
    }
    function rise(angle, z0, z1, color, lineWidth) {
      var q = point(angle);
      return seg([q[0], q[0]], [q[1], q[1]], [z0, z1], color, lineWidth);
    }
    return [
      ring(0, BLACK, 5),                                          // bottom seam
      rise(-Math.PI / 2, 0, channelBottom, BLACK, 5),             // side seam
      rise(-Math.PI / 2, channelBottom, top, BLACK, 5),           // channel opening
      rise(0, 0, top, GREY, 3), rise(Math.PI / 2, 0, top, GREY, 3), rise(Math.PI, 0, top, GREY, 3),
      ring(top, GREY, 3),                                         // top edge (channel fold)
      ring(channelBottom, BLACK, 3, 'dash'),                      // channel stitch line
      ring(p.height, GREY, 3, 'dash'),                            // closure allowance starts
      ring(top - p.channel / 2, BLACK, 10, 'dot'),                // drawstring
    ];
  }

  function polygonArea(xs, ys) {
    var sum = 0;
    for (var i = 0; i < xs.length - 1; i++) sum += xs[i] * ys[i + 1] - xs[i + 1] * ys[i];
    return Math.abs(sum) / 2;
  }

  // Drybag volume from the base up to upTo (default: the body, below the
  // roll-top), Simpson's rule over height.
  function drybagCubicUnits(p, upTo) {
    var steps = 20, top = drybagTop(p), sum = 0;
    var level = upTo === undefined ? p.height : upTo;
    for (var i = 0; i <= steps; i++) {
      var r = drybagRing(p, (level * i / steps) / top);
      var weight = i === 0 || i === steps ? 1 : (i % 2 ? 4 : 2);
      sum += weight * polygonArea(r.x, r.y);
    }
    return sum * (level / steps) / 3;
  }

  function toLitres(cubicUnits, units) {
    return units === 'cm' ? cubicUnits / 1000 : cubicUnits * 0.016387064;
  }

  // Drybag open (unrolled) volume: up to the top edge, roll-top and channel included.
  function drybagOpenLitres(params) {
    return toLitres(drybagCubicUnits(params, drybagTop(params)), params.units);
  }

  // Pouch Front face area; a rounded corner (radius r, tangent t, arc a)
  // removes r * t - r * a / 2.
  function pouchFaceArea(p) {
    var c = pouchCorners(p);
    return (p.lengthTop + p.lengthBottom) / 2 * p.height -
      2 * (c.bottomRadius * c.bottomTangent - c.bottomRadius * c.bottomArc / 2) -
      2 * (c.topRadius * c.topTangent - c.topRadius * c.topArc / 2);
  }

  // Volume in litres, or null when it is not defined (a flat drawstring bag).
  // Inches: in^3 -> L; centimetres: cm^3 -> L.
  function volumeLitres(params) {
    if (params.type === 'Drawstring Bag') return null;
    var cubicUnits = params.type === 'Drybag' ? drybagCubicUnits(params)
      : params.type === 'Cylinder Bag' ? Math.PI * params.diameter * params.diameter / 4 * params.height
      : params.type === 'Packing Cube'
      // each rounded corner removes r^2 - pi r^2 / 4 of the floor area
      ? (params.length * params.width -
         2 * (1 - Math.PI / 4) * (Math.pow(params.cornerRadius > 0 ? params.cornerRadius : 0, 2) +
                                  Math.pow(params.backCornerRadius > 0 ? params.backCornerRadius : 0, 2))) * params.height
      : pouchFaceArea(params) * params.width;
    return toLitres(cubicUnits, params.units);
  }

  // 3 significant digits, trailing zeros dropped: "0.001L", "0.0164L", "1.77L", "24.6L".
  // Values of 100 L and more keep all integer digits ("1234L"). The original R
  // app rounded to 1 decimal, which showed a 1 x 1 x 1 cm cube as "0L".
  function formatLitres(litres) {
    var magnitude = Math.floor(Math.log10(litres));
    var decimals = Math.max(0, 2 - magnitude);
    var text = litres.toFixed(decimals);
    if (text.indexOf('.') !== -1) text = text.replace(/\.?0+$/, '');
    return text + 'L';
  }

  function formatVolume(litres) {
    if (litres === null) return '';
    return 'Volume: ' + formatLitres(litres);
  }

  // Cylinder Bag open volume: up to the top edge (closure allowance, channel included).
  function cylinderOpenLitres(params) {
    return toLitres(Math.PI * params.diameter * params.diameter / 4 * cylinderTop(params), params.units);
  }

  // Volume label for the bag: drybags show rolled (body) and open (unrolled)
  // volume, "Volume: 1.13L rolled / 2.08L open"; cylinder bags closed (body)
  // and open.
  function volumeText(params) {
    if (params.type === 'Cylinder Bag') {
      return 'Volume: ' + formatLitres(volumeLitres(params)) + ' closed / ' +
        formatLitres(cylinderOpenLitres(params)) + ' open';
    }
    if (params.type !== 'Drybag') return formatVolume(volumeLitres(params));
    return 'Volume: ' + formatLitres(volumeLitres(params)) + ' rolled / ' +
      formatLitres(drybagOpenLitres(params)) + ' open';
  }

  function segments(params) {
    if (params.type === 'Packing Cube') return packingCubeSegments(params);
    if (params.type === 'Drawstring Bag') return drawstringSegments(params);
    if (params.type === 'Drybag') return drybagSegments(params);
    if (params.type === 'Cylinder Bag') return cylinderSegments(params);
    return pouchSegments(params);
  }

  var DIMENSIONS = {
    'Zipper Pouch': ['lengthTop', 'lengthBottom', 'width', 'height'],
    'Packing Cube': ['length', 'width', 'height'],
    'Drawstring Bag': ['width', 'widthBottom', 'height', 'channel'],
    'Drybag': ['length', 'width', 'height', 'rollAllowance', 'strapWidth'],
    'Cylinder Bag': ['diameter', 'height', 'channel'],
  };
  // 0 means "none": no roll-top zone / no stiffener channel.
  var OPTIONAL_DIMENSIONS = ['rollAllowance', 'strapWidth'];

  // Returns an error string, or null when the parameters can be drawn.
  function validate(params) {
    var dims = DIMENSIONS[params.type] || DIMENSIONS['Zipper Pouch'];
    for (var i = 0; i < dims.length; i++) {
      var value = params[dims[i]];
      var zeroAllowed = OPTIONAL_DIMENSIONS.indexOf(dims[i]) !== -1;
      if (typeof value !== 'number' || !isFinite(value) || value < 0 || (value === 0 && !zeroAllowed)) {
        return 'Enter a ' + (zeroAllowed ? 'number (0 or more)' : 'positive number') + ' for ' + dims[i] + '.';
      }
    }
    if (params.type === 'Zipper Pouch' && !(params.reach >= 0 && params.reach <= 1)) {
      return 'Zipper reach H must be between 0 and 100%.';
    }
    if (params.type === 'Zipper Pouch' && !(params.reachWidth >= 0 && params.reachWidth <= 1)) {
      return 'Zipper reach W must be between 0 and 100%.';
    }
    if (params.type === 'Packing Cube' && (params.cornerRadius !== undefined || params.backCornerRadius !== undefined)) {
      var frontRadius = params.cornerRadius === undefined ? 0 : params.cornerRadius;
      var backRadius = params.backCornerRadius === undefined ? 0 : params.backCornerRadius;
      if (!(frontRadius >= 0)) return 'Enter a number (0 or more) for the front corner radius.';
      if (!(backRadius >= 0)) return 'Enter a number (0 or more) for the back corner radius.';
      if (frontRadius > params.length / 2) return 'Front corner radius cannot be more than half the length.';
      if (backRadius > params.length / 2) return 'Back corner radius cannot be more than half the length.';
      if (frontRadius + backRadius > params.width) return 'Front + back corner radius cannot be more than the width.';
    }
    if (params.type === 'Zipper Pouch' && (params.topCornerRadius !== undefined || params.bottomCornerRadius !== undefined)) {
      var topCorner = params.topCornerRadius || 0, bottomCorner = params.bottomCornerRadius || 0;
      if (!(topCorner >= 0)) return 'Enter a number (0 or more) for the top corner radius.';
      if (!(bottomCorner >= 0)) return 'Enter a number (0 or more) for the bottom corner radius.';
      var corners = pouchCorners(params);
      if (2 * corners.bottomTangent > params.lengthBottom + 1e-9) return 'Bottom corner radius is too large for the bottom length.';
      if (2 * corners.topTangent > params.lengthTop + 1e-9) return 'Top corner radius is too large for the top length.';
      if (corners.endStraight < -1e-9) return 'Top + bottom corner radius is too large for the height.';
    }
    if (params.type === 'Cylinder Bag' && params.channel > params.diameter / 2) {
      return 'Channel width cannot be more than the closure allowance (half the diameter).';
    }
    if (params.type === 'Packing Cube' && !(params.zipperHeight >= 0 && params.zipperHeight <= 1)) {
      return 'Zipper height must be between 0 and 100%.';
    }
    if ((params.type === 'Zipper Pouch' || params.type === 'Packing Cube') && params.zipperWidth !== undefined) {
      var zipper = params.zipperWidth;
      if (!(zipper >= 0)) return 'Enter a number (0 or more) for the zipper width.';
      if (zipper > 0 && params.type === 'Zipper Pouch' &&
          !(params.width * params.reachWidth > zipper / 2 && params.width * (1 - params.reachWidth) > zipper / 2)) {
        return 'Zipper too wide for zipper reach W: each side of the zipper needs more than half the zipper width.';
      }
      if (zipper > 0 && params.type === 'Packing Cube' &&
          !(params.height * params.zipperHeight > zipper / 2 && params.height * (1 - params.zipperHeight) > zipper / 2)) {
        return 'Zipper too wide for this zipper height: each strip needs more than half the zipper width.';
      }
    }
    if (params.type === 'Drawstring Bag' && (params.leftCornerRadius !== undefined || params.rightCornerRadius !== undefined)) {
      var leftRadius = params.leftCornerRadius || 0, rightRadius = params.rightCornerRadius || 0;
      if (!(leftRadius >= 0)) return 'Enter a number (0 or more) for the left corner radius.';
      if (!(rightRadius >= 0)) return 'Enter a number (0 or more) for the right corner radius.';
      if (leftRadius + rightRadius > params.widthBottom) {
        return 'Left + right corner radius cannot be more than the bottom width.';
      }
      if (leftRadius > params.height) return 'Left corner radius cannot be more than the height.';
      if (rightRadius > params.height) return 'Right corner radius cannot be more than the height.';
    }
    if (params.type === 'Drawstring Bag' && params.widthBottom > params.width) {
      return 'Width bottom cannot be wider than the width (top).';
    }
    if (params.seamAllowance !== undefined && !(params.seamAllowance >= 0)) {
      return 'Enter a number (0 or more) for the seam allowance.';
    }
    if (params.type === 'Drybag' && params.topCircumference !== undefined) {
      var basePerimeter = 2 * (params.length + params.width);
      if (!isFinite(params.topCircumference) || params.topCircumference < basePerimeter - 1e-9) {
        return 'Top circumference cannot be smaller than the base perimeter (' +
          Number(basePerimeter.toFixed(2)) + ').';
      }
    }
    return null;
  }

  var api = {
    segments: segments,
    volumeLitres: volumeLitres,
    pouchCorners: pouchCorners,
    formatVolume: formatVolume,
    volumeText: volumeText,
    drybagOpenLitres: drybagOpenLitres,
    validate: validate,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ZwGeometry = api;
})(this);
