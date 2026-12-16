# bagmaker

Client-side 3D wireframe preview (Plotly) and printable sewing pattern for:

- **Zipper Pouch** – zippered pouch, one piece
- **Packing Cube** – main piece + two zipper strips
- **Drawstring Bag** – one piece with a string channel, optional narrower bottom
- **Drybag** – roll-top tube with a rectangular base, optional wider (conical) top
- **Cylinder Bag** – round-bottom bag with a string channel and a closure allowance of half the diameter

## Run

Open `index.html` in a browser. Needs internet access to load Plotly and jsPDF from cdnjs.
"Download pattern PDF" saves a 1:1 pattern on A4 or A3, tiled over several pages when needed,
with the chosen seam allowance.

## Test

```
node test/geometry.test.js && node test/pattern.test.js
```
