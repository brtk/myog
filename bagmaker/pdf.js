// Writes a pattern layout (pattern.js) to a 1:1 PDF with jsPDF.
// Page 1: legend, size summary, test square and page map. Then one page per tile.
// Browser global window.ZwPdf, or CommonJS (the jsPDF class is passed in).
(function (root) {
  'use strict';

  var CUT = { width: 0.4, color: [0, 0, 0] };
  var FOLD = { width: 0.3, color: [110, 110, 110], dash: [3, 2] };
  var ZIPPER = { width: 0.9, color: [200, 30, 30] };
  var STITCH = { width: 0.3, color: [30, 80, 170], dash: [4, 1, 1, 1] };
  var BORDER = { width: 0.1, color: [180, 180, 180] };

  function setStroke(doc, style) {
    doc.setLineWidth(style.width);
    doc.setDrawColor(style.color[0], style.color[1], style.color[2]);
    doc.setLineDashPattern(style.dash || [], 0);
  }

  function drawLines(doc, lines, style, offsetX, offsetY, scale) {
    setStroke(doc, style);
    lines.forEach(function (line) {
      doc.line(offsetX + line[0] * scale, offsetY + line[1] * scale,
               offsetX + line[2] * scale, offsetY + line[3] * scale);
    });
  }

  function drawInfoPage(doc, pattern, layout, info) {
    var margin = layout.margin;
    var y = margin + 8;
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(16);
    doc.text(info.title, margin, y);
    doc.setFontSize(10);
    y += 8;
    info.lines.forEach(function (line) { doc.text(line, margin, y); y += 5; });
    y += 2;
    doc.text('Pattern ' + Math.round(pattern.widthMm) + ' x ' + Math.round(pattern.heightMm) + ' mm, ' +
      layout.tiles.length + ' pattern page(s) on ' + layout.paper + ' ' + layout.orientation + '.', margin, y);
    y += 5;
    doc.text('Print at 100% / "Actual size" (no "Fit to page"). ' + (pattern.seamAllowance > 0
      ? 'Seam allowance ' + Number(pattern.seamAllowance.toFixed(2)) + ' ' + info.units +
        ' included: cut on the outer line, sew on the blue line.'
      : 'Seam allowance is NOT included.'), margin, y);

    // Legend
    y += 10;
    // Legend: only the line kinds this pattern uses.
    var legend = [[CUT, 'Cut line'], [FOLD, 'Fold line (do not cut)']];
    if (pattern.zippers.length) legend.push([ZIPPER, 'Zipper edge']);
    if (pattern.stitches.length) legend.push([STITCH, 'Stitch line (sew here)']);
    legend.forEach(function (entry) {
      setStroke(doc, entry[0]);
      doc.line(margin, y - 1.2, margin + 15, y - 1.2);
      doc.text(entry[1], margin + 19, y);
      y += 6;
    });

    // Test square: 5 cm, or 2 in for inch patterns.
    y += 4;
    var squareMm = info.units === 'in' ? 50.8 : 50;
    setStroke(doc, CUT);
    setStroke(doc, { width: 0.1, color: CUT.color });
    doc.rect(margin, y, squareMm, squareMm, 'S');
    doc.text('Test square: ' + (info.units === 'in' ? '2 in' : '5 cm') + '. Measure it after printing.',
      margin + squareMm + 5, y + 5);

    // Page map: the pattern scaled down with the tile grid; pages that are
    // left out (empty) show no label.
    var mapTop = y + squareMm + 12;
    var mapWidth = layout.pageWidth - 2 * margin;
    var mapHeight = layout.pageHeight - margin - mapTop;
    var gridWidth = layout.columns * layout.printWidth, gridHeight = layout.rows * layout.printHeight;
    var scale = Math.min(mapWidth / gridWidth, mapHeight / gridHeight);
    if (scale <= 0) return;
    doc.text('Page map: tape pages together edge to edge along their grey borders.', margin, mapTop - 3);
    drawLines(doc, pattern.cuts, { width: 0.2, color: [0, 0, 0] }, margin, mapTop, scale);
    drawLines(doc, pattern.zippers, { width: 0.4, color: ZIPPER.color }, margin, mapTop, scale);
    setStroke(doc, BORDER);
    for (var row = 0; row < layout.rows; row++) {
      for (var column = 0; column < layout.columns; column++) {
        doc.rect(margin + column * layout.printWidth * scale, mapTop + row * layout.printHeight * scale,
          layout.printWidth * scale, layout.printHeight * scale, 'S');
      }
    }
    doc.setTextColor(120, 120, 120);
    layout.tiles.forEach(function (tile) {
      doc.text(tile.name, margin + (tile.column + 0.5) * layout.printWidth * scale,
        mapTop + (tile.row + 0.5) * layout.printHeight * scale, { align: 'center' });
    });
    doc.setTextColor(0, 0, 0);
  }

  function drawTilePage(doc, layout, tile) {
    var margin = layout.margin;
    setStroke(doc, BORDER);
    doc.rect(margin, margin, layout.printWidth, layout.printHeight, 'S');
    doc.setFontSize(9);
    doc.setTextColor(120, 120, 120);
    doc.text('Page ' + tile.name + '  (row ' + (tile.row + 1) + ' of ' + layout.rows +
      ', column ' + (tile.column + 1) + ' of ' + layout.columns + ')', margin, margin - 3);

    drawLines(doc, tile.folds, FOLD, margin, margin, 1);
    drawLines(doc, tile.cuts, CUT, margin, margin, 1);
    drawLines(doc, tile.zippers, ZIPPER, margin, margin, 1);
    drawLines(doc, tile.stitches, STITCH, margin, margin, 1);

    doc.setFontSize(11);
    doc.setTextColor(80, 80, 80);
    tile.labels.forEach(function (label) {
      var nameY = label.size ? label.y - 2.5 : label.y;
      doc.setFontSize(11);
      doc.text(label.text, margin + label.x, margin + nameY, { align: 'center', baseline: 'middle' });
      if (label.size) {
        doc.setFontSize(9);
        doc.text(label.size, margin + label.x, margin + label.y + 2.5, { align: 'center', baseline: 'middle' });
      }
    });
    doc.setTextColor(0, 0, 0);
  }

  // info: { title, units, lines: [string] }
  function buildPdf(JsPDF, pattern, layout, info) {
    var format = layout.paper.toLowerCase();
    var doc = new JsPDF({ unit: 'mm', format: format, orientation: layout.orientation });
    drawInfoPage(doc, pattern, layout, info);
    layout.tiles.forEach(function (tile) {
      doc.addPage(format, layout.orientation);
      drawTilePage(doc, layout, tile);
    });
    return doc;
  }

  var api = { buildPdf: buildPdf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ZwPdf = api;
})(this);
