// Wires the form to a Plotly scatter3d preview. All geometry runs in the browser:
// every input change rebuilds the traces locally and calls Plotly.react (no server).
(function () {
  'use strict';

  var form = document.getElementById('params');
  var previewElement = document.getElementById('preview');
  var volumeElement = document.getElementById('volume');
  var errorElement = document.getElementById('error');
  var reachOutput = document.getElementById('reach-value');
  var reachWidthOutput = document.getElementById('reach-width-value');
  var zipperHeightOutput = document.getElementById('zipper-height-value');
  var patternSummary = document.getElementById('pattern-summary');

  // Axis with only its title: no grid mesh on the back planes, no zero line,
  // no background fill, no tick labels, no hover spike lines.
  function plainAxis(title) {
    return {
      title: { text: title },
      showticklabels: false,
      showgrid: false,
      zeroline: false,
      showbackground: false,
      showspikes: false,
    };
  }

  // Floor grid: square cells on the Length x Width plane at height 0, covering
  // only the model's footprint (Plotly's own grid cannot be limited to the floor:
  // the x/y grid lines would also show on the back walls).
  var FLOOR_GRID_COLOR = 'rgba(0,0,0,0.15)';

  // Largest 1-2-5 step (..., 0.5, 1, 2, 5, ...) not above size / 10.
  function niceStep(size) {
    var raw = size / 10;
    var power = Math.pow(10, Math.floor(Math.log10(raw)));
    var mantissa = raw / power;
    return (mantissa >= 5 ? 5 : mantissa >= 2 ? 2 : 1) * power;
  }

  // One line trace with null breaks; lines on step multiples inside the footprint.
  function floorGridTrace(segments) {
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    segments.forEach(function (segment) {
      segment.x.forEach(function (v) { minX = Math.min(minX, v); maxX = Math.max(maxX, v); });
      segment.y.forEach(function (v) { minY = Math.min(minY, v); maxY = Math.max(maxY, v); });
    });
    var step = niceStep(Math.max(maxX - minX, maxY - minY));
    var eps = step * 1e-9;
    var x = [], y = [], z = [], i;
    for (i = Math.ceil((minX - eps) / step); i * step <= maxX + eps; i++) {
      x.push(i * step, i * step, null); y.push(minY, maxY, null); z.push(0, 0, null);
    }
    for (i = Math.ceil((minY - eps) / step); i * step <= maxY + eps; i++) {
      x.push(minX, maxX, null); y.push(i * step, i * step, null); z.push(0, 0, null);
    }
    return {
      type: 'scatter3d', mode: 'lines', x: x, y: y, z: z,
      line: { color: FLOOR_GRID_COLOR, width: 1 }, hoverinfo: 'skip',
    };
  }

  var layout = {
    margin: { l: 0, r: 0, t: 0, b: 0 },
    hovermode: false,
    showlegend: false,
    paper_bgcolor: 'rgba(0,0,0,0)',
    // A constant uirevision keeps the user's camera when the figure is replaced.
    uirevision: 'keep-camera',
    scene: {
      // Plotly's 3D view has a fixed vertical field of view, so a taller view
      // enlarges the model; the eye is moved 1.3x further out to keep it inside the width.
      camera: { eye: { x: -1.95, y: -2.925, z: 1.3 }, center: { x: 0, y: 0, z: -0.25 } },
      xaxis: plainAxis('Length'),
      yaxis: plainAxis('Width'),
      zaxis: plainAxis('Height'),
      aspectmode: 'manual', // box sized by setSceneBox
    },
  };

  var config = { displaylogo: false, responsive: true };

  function readNumber(name) {
    var value = form.elements[name].value;
    return value === '' ? NaN : Number(value);
  }

  function readParams() {
    return {
      units: form.elements.units.value,
      type: form.elements.type.value,
      lengthTop: readNumber('lengthTop'),
      lengthBottom: readNumber('lengthBottom'),
      length: readNumber('cubeLength'), // not 'length': form.elements.length is the element count
      width: readNumber('width'),
      height: readNumber('height'),
      reach: readNumber('reach') / 100,
      reachWidth: readNumber('reachWidth') / 100,
      zipperHeight: readNumber('zipperHeight') / 100,
      channel: readNumber('channel'),
      rollAllowance: readNumber('rollAllowance'),
      strapWidth: readNumber('strapWidth'),
      seamAllowance: readNumber('seamAllowance'),
      cornerRadius: readNumber('cornerRadius'), // packing cube front corners, 0 = sharp
      backCornerRadius: readNumber('backCornerRadius'), // packing cube back corners, 0 = sharp
      // Without the Top circumference toggle the drybag is straight: top = base perimeter.
      topCircumference: form.elements.flare.checked
        ? readNumber('topCircumference')
        : 2 * (readNumber('cubeLength') + readNumber('width')),
      widthBottom: readNumber('widthBottom'),
      diameter: readNumber('diameter'),                   // cylinder bag
      // pouch, cube; entered in mm whatever the units, used in the user's units; 0 = none
      zipperWidth: readNumber('zipperWidthMm') / (form.elements.units.value === 'in' ? 25.4 : 10),
      topCornerRadius: readNumber('topCornerRadius'),       // pouch, 0 = sharp
      bottomCornerRadius: readNumber('bottomCornerRadius'), // pouch, 0 = sharp
      symmetric: form.elements.symmetric.checked,         // drawstring bag, taper both sides
      leftCornerRadius: readNumber('leftCornerRadius'),   // drawstring bag, fold side, 0 = sharp
      rightCornerRadius: readNumber('rightCornerRadius'), // drawstring bag, seam side, 0 = sharp
    };
  }

  function toTrace(segment) {
    return {
      type: 'scatter3d',
      mode: 'lines',
      x: segment.x,
      y: segment.y,
      z: segment.z,
      line: { color: segment.color, width: segment.width, dash: segment.dash || 'solid' },
      hoverinfo: 'skip',
    };
  }

  // data-for on a field lists the types it belongs to (space-separated keys).
  var TYPE_KEYS = { 'Zipper Pouch': 'pouch', 'Packing Cube': 'cube', 'Drawstring Bag': 'drawstring', 'Drybag': 'drybag',
                    'Cylinder Bag': 'cylinder' };
  function syncVisibility(type) {
    var key = TYPE_KEYS[type];
    document.querySelectorAll('[data-for]').forEach(function (element) {
      element.hidden = element.getAttribute('data-for').split(' ').indexOf(key) === -1;
    });
  }

  // Fields shared by all types whose default differs per type (others use the
  // value attribute in index.html). On a type change a field still at the old
  // type's default moves to the new type's default; edited values are kept.
  // Packing Cube 10 x 8 x 5: the pattern (with the 0.6 seam allowance) fits
  // one A4 page (186 x 272 mm).
  var TYPE_DEFAULTS = {
    cubeLength: { 'Packing Cube': 10 },
    width: { 'Zipper Pouch': 4, 'Packing Cube': 8, 'Drybag': 7 },
    height: { 'Zipper Pouch': 6, 'Packing Cube': 5, 'Drawstring Bag': 13, 'Drybag': 12, 'Cylinder Bag': 8 },
  };
  var lastType = null;

  function typeDefault(name, type) {
    var overrides = TYPE_DEFAULTS[name] || {};
    return String(type in overrides ? overrides[type] : form.elements[name].defaultValue);
  }

  function applyTypeDefaults(type, force) {
    Object.keys(TYPE_DEFAULTS).forEach(function (name) {
      var field = form.elements[name];
      if (force || lastType === null || Number(field.value) === Number(typeDefault(name, lastType))) {
        field.value = typeDefault(name, type);
      }
    });
    lastType = type;
  }

  // Axis titles with the dimensions, e.g. "Height: 8" (in the selected units).
  // Heights are the full unrolled/open height: drawstring body + channel,
  // drybag body + roll-top allowance + strap channel. The drawstring bag's
  // x axis is its width (no length) and y its (unset) depth.
  function axisTitles(p) {
    function n(value) { return String(Number(value.toFixed(2))); }
    function pair(a, b) { return Math.abs(a - b) > 1e-9 ? n(a) + '/' + n(b) : n(a); } // top/bottom
    if (p.type === 'Drawstring Bag') {
      return {
        x: 'Width: ' + pair(p.width, p.widthBottom),
        y: 'Depth',
        z: 'Height: ' + n(p.height + p.channel),
      };
    }
    if (p.type === 'Cylinder Bag') {
      return {
        x: 'Diameter: ' + n(p.diameter),
        y: 'Diameter: ' + n(p.diameter),
        z: 'Height: ' + n(p.height + p.diameter / 2),
      };
    }
    var length = p.type === 'Zipper Pouch' ? pair(p.lengthTop, p.lengthBottom) : n(p.length);
    var height = p.type === 'Drybag' ? p.height + p.rollAllowance + p.strapWidth : p.height;
    return { x: 'Length: ' + length, y: 'Width: ' + n(p.width), z: 'Height: ' + n(height) };
  }

  // Fields that follow others: Width bottom while connected to Width, and the
  // Top circumference (greyed out) while its toggle is off.
  function syncDerivedFields() {
    // Drawstring Bag: while connected, Width bottom follows Width.
    if (bottomFollowsWidth) form.elements.widthBottom.value = form.elements.width.value;
    // Top circumference toggle off: greyed out, showing the base perimeter it falls back to.
    form.elements.topCircumference.disabled = !form.elements.flare.checked;
    if (!form.elements.flare.checked) {
      var basePerimeter = 2 * (readNumber('cubeLength') + readNumber('width'));
      form.elements.topCircumference.value = isFinite(basePerimeter) ? Number(basePerimeter.toFixed(2)) : '';
    }
  }

  // Scene scale. Plotly normalises the 3D box, so with aspectmode 'data' every
  // edit would refit the bag to the view. Instead the axis ranges are the data
  // extents and the box is sized manually: viewScale data units per unit of
  // Plotly's box, kept between edits, so a bigger bag shows bigger and the zoom
  // stays. "Fit to screen" and a type change set it from the current bag:
  // the geometric mean of the three sides, as aspectmode 'data' does.
  var viewScale = null;
  var DEFAULT_CAMERA = JSON.parse(JSON.stringify(layout.scene.camera));

  function setSceneBox(traces) {
    var spans = {};
    ['x', 'y', 'z'].forEach(function (axis) {
      var min = Infinity, max = -Infinity;
      traces.forEach(function (trace) {
        trace[axis].forEach(function (value) {
          if (value !== null) { min = Math.min(min, value); max = Math.max(max, value); }
        });
      });
      spans[axis] = [min, max];
    });
    function size(axis) { return Math.max(spans[axis][1] - spans[axis][0], 1e-9); }
    if (viewScale === null) viewScale = Math.cbrt(size('x') * size('y') * size('z'));
    ['x', 'y', 'z'].forEach(function (axis) {
      layout.scene[axis + 'axis'].range = spans[axis];
      layout.scene[axis + 'axis'].autorange = false;
    });
    layout.scene.aspectmode = 'manual';
    layout.scene.aspectratio = { x: size('x') / viewScale, y: size('y') / viewScale, z: size('z') / viewScale };
  }

  function fitToScreen() {
    viewScale = null;
    render();
    Plotly.relayout(previewElement, { 'scene.camera': JSON.parse(JSON.stringify(DEFAULT_CAMERA)) });
  }

  // Clamping. Each valid render records the number fields. When a number is
  // committed (Enter, leaving the field, spinner) and the bag is then invalid,
  // the field moves to the allowed value nearest to what was entered: the
  // boundary between the last valid value and the entered one (bisection, so
  // every rule in ZwGeometry.validate is covered), rounded to as few decimals
  // (1 to 4) as stay valid. The warning stays up, saying what the value was set to,
  // until the next edit. Empty or non-numbers go back to the last valid value.
  var lastValid = null;
  var clampNote = '';

  function numberFieldValues() {
    var values = {};
    Array.prototype.forEach.call(form.elements, function (element) {
      if (element.type === 'number' || element.type === 'range') values[element.name] = element.value;
    });
    return values;
  }

  function isValidWith(field, value) {
    field.value = String(value);
    syncDerivedFields();
    return !ZwGeometry.validate(readParams());
  }

  function clampField(field) {
    if (!(field.type === 'number' || field.type === 'range') || !lastValid || !(field.name in lastValid)) return;
    syncDerivedFields();
    var error = ZwGeometry.validate(readParams());
    if (!error) return;
    var previous = Number(lastValid[field.name]);
    var entered = readNumber(field.name);
    if (!isValidWith(field, previous)) { field.value = lastValid[field.name]; syncDerivedFields(); return; }
    if (!isFinite(entered)) { clampNote = error + ' Set back to ' + previous + '.'; return; }
    var low = previous, high = entered; // low valid, high invalid
    for (var i = 0; i < 60; i++) {
      var middle = (low + high) / 2;
      if (isValidWith(field, middle)) low = middle; else high = middle;
    }
    var value = low;
    for (var decimals = 1; decimals <= 4; decimals++) {
      var scale = Math.pow(10, decimals);
      var nearest = Math.round(low * scale) / scale;
      var towardPrevious = (previous > low ? Math.ceil(low * scale) : Math.floor(low * scale)) / scale;
      if (isValidWith(field, nearest)) { value = nearest; break; }
      if (isValidWith(field, towardPrevious)) { value = towardPrevious; break; }
    }
    // the rule that stops it: the one broken just past the boundary
    isValidWith(field, high);
    var limit = ZwGeometry.validate(readParams()) || error;
    isValidWith(field, value);
    clampNote = limit + ' Set to ' + field.value + (field.type === 'range' ? '%' : '') + '.'; // a slider snaps to its step
  }

  function render() {
    if (form.elements.type.value !== lastType) {
      applyTypeDefaults(form.elements.type.value, false);
      viewScale = null; // other bag, other size: fit it (the camera stays)
    }
    document.getElementById('title').textContent = form.elements.type.value;
    document.title = form.elements.type.value;
    syncDerivedFields();
    var params = readParams();
    syncVisibility(params.type);
    // Percent plus the length it gives: reach H as the height from the top down
    // to the zipper end ("50% (2.5cm)"; with rounded corners the reach covers the
    // straight part of the end, below the top curve), reach W as the two widths
    // either side of the zipper ("30% (3cm/7cm)").
    var corners = ZwGeometry.pouchCorners(params);
    var reachDrop = corners.slant > 0
      ? params.height / corners.slant * (corners.topTangent + params.reach * corners.endStraight) : 0;
    reachOutput.textContent = form.elements.reach.value + '%' +
      lengthsText([reachDrop], params.units);
    reachWidthOutput.textContent = form.elements.reachWidth.value + '%' +
      lengthsText([params.width * params.reachWidth, params.width * (1 - params.reachWidth)], params.units);
    // Cube zipper height: height below / above the zipper ("25% (2cm/6cm)").
    zipperHeightOutput.textContent = form.elements.zipperHeight.value + '%' +
      lengthsText([params.height * params.zipperHeight, params.height * (1 - params.zipperHeight)], params.units);

    // Drybag: about 3 rolls of the strap width are needed to seal the top.
    var minimumRoll = 3 * params.strapWidth;
    document.getElementById('roll-hint').textContent = isFinite(minimumRoll) && minimumRoll > 0
      ? '(\u2265 ' + Number(minimumRoll.toFixed(2)) + params.units + ' recommended, 0 = none)' : '(0 = none)';

    var error = ZwGeometry.validate(params);
    errorElement.textContent = error || clampNote;
    if (error) return; // keep the last valid figure on screen
    lastValid = numberFieldValues();

    var segments = ZwGeometry.segments(params);
    // The drawstring bag is flat (y = 0): give the scene some depth, or Plotly's
    // 'data' aspect would get a zero-size y axis. Grid and y range span +-width/2.
    var gridSource = segments;
    var titles = axisTitles(params);
    layout.scene.xaxis.title.text = titles.x;
    layout.scene.yaxis.title.text = titles.y;
    layout.scene.zaxis.title.text = titles.z;
    if (params.type === 'Drawstring Bag') {
      var halfDepth = params.width / 2;
      gridSource = segments.concat([{ x: [0], y: [-halfDepth, halfDepth] }]);
    }
    var traces = [floorGridTrace(gridSource)].concat(segments.map(toTrace)); // grid first, model on top
    setSceneBox(traces);
    Plotly.react(previewElement, traces, layout, config);
    volumeElement.textContent = ZwGeometry.volumeText(params);

    var pattern = ZwPattern.buildPattern(params);
    var pages = ZwPattern.layoutPages(pattern, form.elements.paper.value);
    patternSummary.textContent = 'Pattern ' + Math.round(pattern.widthMm) + ' x ' + Math.round(pattern.heightMm) +
      ' mm: ' + pages.tiles.length + ' page(s) + 1 info page, ' + pages.paper + ' ' + pages.orientation + '.';
  }

  // " (2.5cm)" or " (3cm/7cm)"; empty while an input is not a valid number.
  function lengthsText(values, unit) {
    if (!values.every(function (value) { return isFinite(value) && value >= 0; })) return '';
    return ' (' + values.map(function (value) { return Number(value.toFixed(2)) + unit; }).join('/') + ')';
  }

  function round1(value) { return String(Number(value.toFixed(1))); }

  function patternInfo(params, pattern) {
    var unit = params.units;
    var lines;
    if (params.type === 'Drawstring Bag') {
      var symmetric = params.symmetric && params.widthBottom < params.width;
      lines = [
        'Width ' + round1(params.width) + ' ' + unit + ' (bottom ' + round1(params.widthBottom) + ' ' + unit +
          (symmetric ? ', symmetric' : '') + ')' +
          (params.leftCornerRadius > 0 ? ', left corner radius ' + round1(params.leftCornerRadius) + ' ' + unit : '') +
          (params.rightCornerRadius > 0 ? ', right corner radius ' + round1(params.rightCornerRadius) + ' ' + unit : '') +
          ', body height ' + round1(params.height) + ' ' + unit +
          ', channel ' + round1(params.channel) + ' ' + unit + ' (finished height ' +
          round1(params.height + params.channel) + ' ' + unit + ').',
        symmetric
          ? 'Fold in half on the vertical dashed line; sew the bottom and both sides up to the'
          : 'Fold in half on the vertical dashed line; sew the bottom and the open side up to the',
        'channel. Fold the top on the horizontal dashed line so the edge meets the blue stitch',
        'line, and sew along it. Drawstring: at least ' + round1(2 * params.width) + ' ' + unit + ' plus ties.',
      ];
      return { title: params.type + ' pattern', units: unit, lines: lines };
    }
    if (params.type === 'Cylinder Bag') {
      var closure = params.diameter / 2;
      lines = [
        'Diameter ' + round1(params.diameter) + ' ' + unit + ', body height ' + round1(params.height) + ' ' + unit +
          ', closure allowance ' + round1(closure) + ' ' + unit + ' (half the diameter, channel ' +
          round1(params.channel) + ' ' + unit + ' included; finished height ' +
          round1(params.height + closure) + ' ' + unit + '). ' + ZwGeometry.volumeText(params) + '.',
        'Sew the side edges together up to the channel, then sew the bottom edge round the',
        'bottom circle. The lower dashed line marks the top of the body. Fold the top on the upper',
        'dashed line so the edge meets the blue stitch line, and sew along it.',
        'Drawstring: at least ' + round1(Math.PI * params.diameter) + ' ' + unit + ' plus ties.',
      ];
      return { title: params.type + ' pattern', units: unit, lines: lines };
    }
    if (params.type === 'Drybag') {
      lines = [
        'Base ' + round1(params.length) + ' x ' + round1(params.width) + ' ' + unit + ', body height ' +
          round1(params.height) + ' ' + unit + ', roll-top ' + round1(params.rollAllowance) + ' ' + unit +
          ', strap ' + round1(params.strapWidth) + ' ' + unit +
          ', top circumference ' + round1(params.topCircumference) + ' ' + unit + '. ' +
          ZwGeometry.volumeText(params) + '.',
        'Sew the side edges together into a tube. Flatten it with that seam in the middle and sew',
        'the bottom shut. Flatten each bottom corner and sew it off along the blue corner line,',
        'then cut the corner away. Fold the top channel on the dashed line onto the blue stitch',
        'line, sew, insert the stiffener. Roll down to the roll line, at least 3 times; buckle.',
      ];
      return { title: params.type + ' pattern', units: unit, lines: lines };
    }
    var size = params.type === 'Packing Cube'
      ? 'Length ' + round1(params.length) + ' ' + unit
      : 'Length top ' + round1(params.lengthTop) + ' / bottom ' + round1(params.lengthBottom) + ' ' + unit;
    lines = [
      size + ', width ' + round1(params.width) + ' ' + unit + ', height ' + round1(params.height) + ' ' + unit + '.',
      params.type === 'Packing Cube'
        ? 'Zipper height ' + Math.round(params.zipperHeight * 100) + '%, zipper width ' + form.elements.zipperWidthMm.value + ' mm' +
          (params.cornerRadius > 0 ? ', front corner radius ' + round1(params.cornerRadius) + ' ' + unit : '') +
          (params.backCornerRadius > 0 ? ', back corner radius ' + round1(params.backCornerRadius) + ' ' + unit : '') + '.'
        : 'Zipper reach H ' + Math.round(params.reach * 100) + '%, reach W ' + Math.round(params.reachWidth * 100) + '%' +
          ', zipper width ' + form.elements.zipperWidthMm.value + ' mm' +
          (params.topCornerRadius > 0 ? ', top corner radius ' + round1(params.topCornerRadius) + ' ' + unit : '') +
          (params.bottomCornerRadius > 0 ? ', bottom corner radius ' + round1(params.bottomCornerRadius) + ' ' + unit : '') + '.',
      'Zipper length ' + round1(pattern.zipperLength) + ' ' + unit + '. ' +
        ZwGeometry.formatVolume(ZwGeometry.volumeLitres(params)) + '.',
      'Fold on the dashed lines, sew matching cut edges together, zipper along the red edges.',
    ];
    return { title: params.type + ' pattern', units: unit, lines: lines };
  }

  function downloadPattern() {
    var params = readParams();
    var error = ZwGeometry.validate(params);
    if (error) { errorElement.textContent = error; return; }
    var paper = form.elements.paper.value;
    var pattern = ZwPattern.buildPattern(params);
    var pages = ZwPattern.layoutPages(pattern, paper);
    var doc = ZwPdf.buildPdf(window.jspdf.jsPDF, pattern, pages, patternInfo(params, pattern));
    doc.save(params.type.toLowerCase().replace(/ /g, '-') + '-pattern-' + paper + '.pdf');
  }

  // Width bottom is connected to Width while both are equal: editing Width
  // moves it along. Setting it lower disconnects it; setting it back to Width,
  // or lowering Width to it or below, connects it again.
  var bottomFollowsWidth = true;
  function updateBottomLink(event) {
    var width = Number(form.elements.width.value), bottom = Number(form.elements.widthBottom.value);
    if (event.target.name === 'widthBottom') bottomFollowsWidth = bottom === width;
    if (event.target.name === 'width' && !bottomFollowsWidth && width <= bottom) bottomFollowsWidth = true;
  }

  form.addEventListener('input', function (event) { clampNote = ''; updateBottomLink(event); render(); });
  form.addEventListener('change', function (event) {
    clampNote = '';
    updateBottomLink(event);
    clampField(event.target);
    updateBottomLink(event); // a clamped Width bottom may now equal Width
    render();
  });
  form.addEventListener('submit', function (event) { event.preventDefault(); });
  document.getElementById('pattern-button').addEventListener('click', downloadPattern);
  document.getElementById('fit-button').addEventListener('click', fitToScreen);

  // Restores every field of both types to the defaults in index.html
  // (the value/checked attributes) but keeps the selected Type, so the view
  // does not jump. The camera is left where the user put it.
  // The button id is not "reset": that would shadow form.reset().
  document.getElementById('reset-button').addEventListener('click', function () {
    var selectedType = form.elements.type.value;
    form.reset();
    form.elements.type.value = selectedType;
    applyTypeDefaults(selectedType, true);
    bottomFollowsWidth = true;
    clampNote = '';
    render();
  });
  // About: the "i" button shows the acknowledgement; it hides again when the
  // mouse leaves the button and text (after a short delay, so the mouse can
  // cross the gap to the link), on a click elsewhere, or on Escape.
  var info = document.getElementById('info');
  var infoButton = document.getElementById('info-button');
  var infoText = document.getElementById('info-text');
  var infoHideTimer = null;
  function showInfo(visible) {
    clearTimeout(infoHideTimer);
    infoText.hidden = !visible;
    infoButton.setAttribute('aria-expanded', String(visible));
  }
  infoButton.addEventListener('click', function () { showInfo(infoText.hidden); });
  info.addEventListener('mouseleave', function () {
    if (!infoText.hidden) infoHideTimer = setTimeout(function () { showInfo(false); }, 400);
  });
  info.addEventListener('mouseenter', function () { clearTimeout(infoHideTimer); });
  document.addEventListener('click', function (event) { if (!info.contains(event.target)) showInfo(false); });
  document.addEventListener('keydown', function (event) { if (event.key === 'Escape') showInfo(false); });

  render();
})();
