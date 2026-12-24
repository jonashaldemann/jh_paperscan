// Bildaufbereitung: Laden, Perspektive begradigen, für die Texterkennung aufbereiten.

/** Maximale Kantenlänge nach dem Laden. ~200 dpi bei A4, Safari-Canvas-Limits sicher eingehalten. */
const MAX_SIDE = 2400;

export function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`„${file.name}" konnte nicht gelesen werden.`));
    };
    img.src = url;
  });
}

/** Zeichnet das Bild verkleinert auf ein Canvas. Browser berücksichtigen dabei die EXIF-Drehung. */
export function toCanvas(img, maxSide = MAX_SIDE) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function rotate90(canvas) {
  const out = document.createElement('canvas');
  out.width = canvas.height;
  out.height = canvas.width;
  const ctx = out.getContext('2d');
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return out;
}

/** Viereck über die ganze Fläche – der Startzustand im Zuschnitt-Editor. */
export function fullQuad(canvas) {
  return [
    { x: 0, y: 0 },
    { x: canvas.width, y: 0 },
    { x: canvas.width, y: canvas.height },
    { x: 0, y: canvas.height },
  ];
}

export function isFullQuad(quad, canvas) {
  const full = fullQuad(canvas);
  return quad.every((p, i) => Math.abs(p.x - full[i].x) < 1 && Math.abs(p.y - full[i].y) < 1);
}

/**
 * Löst die Homographie, die Zielkoordinaten auf Quellkoordinaten abbildet.
 * Acht Unbekannte, acht Gleichungen aus den vier Eckpunkten – Gauss mit Pivotierung.
 */
function solveHomography(dst, src) {
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const { x: dx, y: dy } = dst[i];
    const { x: sx, y: sy } = src[i];
    A.push([dx, dy, 1, 0, 0, 0, -dx * sx, -dy * sx]);
    b.push(sx);
    A.push([0, 0, 0, dx, dy, 1, -dx * sy, -dy * sy]);
    b.push(sy);
  }

  const n = 8;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(A[row][col]) > Math.abs(A[pivot][col])) pivot = row;
    }
    if (Math.abs(A[pivot][col]) < 1e-12) return null;
    [A[col], A[pivot]] = [A[pivot], A[col]];
    [b[col], b[pivot]] = [b[pivot], b[col]];

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = A[row][col] / A[col][col];
      if (!factor) continue;
      for (let k = col; k < n; k++) A[row][k] -= factor * A[col][k];
      b[row] -= factor * b[col];
    }
  }

  const h = new Float64Array(9);
  for (let i = 0; i < n; i++) h[i] = b[i] / A[i][i];
  h[8] = 1;
  return h;
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Begradigt das von `quad` (Reihenfolge: oben links, oben rechts, unten rechts,
 * unten links) umschlossene Viereck zu einem Rechteck.
 */
export function warpPerspective(canvas, quad, maxSide = MAX_SIDE) {
  const [tl, tr, br, bl] = quad;
  let outW = Math.round(Math.max(distance(tl, tr), distance(bl, br)));
  let outH = Math.round(Math.max(distance(tl, bl), distance(tr, br)));
  if (outW < 8 || outH < 8) return canvas;

  const shrink = Math.min(1, maxSide / Math.max(outW, outH));
  outW = Math.max(8, Math.round(outW * shrink));
  outH = Math.max(8, Math.round(outH * shrink));

  const h = solveHomography(
    [{ x: 0, y: 0 }, { x: outW, y: 0 }, { x: outW, y: outH }, { x: 0, y: outH }],
    quad);
  if (!h) return canvas;

  const srcCtx = canvas.getContext('2d', { willReadFrequently: true });
  const src = srcCtx.getImageData(0, 0, canvas.width, canvas.height);
  const srcData = src.data;
  const sw = src.width;
  const sh = src.height;

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const outCtx = out.getContext('2d', { willReadFrequently: true });
  const dst = outCtx.createImageData(outW, outH);
  const dstData = dst.data;

  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const w = h[6] * x + h[7] * y + h[8];
      const sx = (h[0] * x + h[1] * y + h[2]) / w;
      const sy = (h[3] * x + h[4] * y + h[5]) / w;
      const di = (y * outW + x) * 4;

      if (sx < 0 || sy < 0 || sx > sw - 1 || sy > sh - 1) {
        dstData[di] = dstData[di + 1] = dstData[di + 2] = 255;
        dstData[di + 3] = 255;
        continue;
      }

      // Bilineare Interpolation – weicher als Nearest Neighbour, hilft der Erkennung.
      const x0 = sx | 0;
      const y0 = sy | 0;
      const x1 = Math.min(x0 + 1, sw - 1);
      const y1 = Math.min(y0 + 1, sh - 1);
      const fx = sx - x0;
      const fy = sy - y0;
      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      for (let c = 0; c < 3; c++) {
        dstData[di + c] =
          srcData[i00 + c] * w00 + srcData[i10 + c] * w10 +
          srcData[i01 + c] * w01 + srcData[i11 + c] * w11;
      }
      dstData[di + 3] = 255;
    }
  }

  outCtx.putImageData(dst, 0, 0);
  return out;
}

/**
 * Bereitet das Bild für die Erkennung auf.
 *   color – unverändert
 *   gray  – Graustufen mit gestrecktem Kontrast
 *   bw    – zusätzlich adaptive Schwellwertbildung (sauberste Vorlage für Tesseract)
 */
export function enhance(canvas, mode) {
  if (mode === 'color') return canvas;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = image.data;
  const width = image.width;
  const height = image.height;
  const count = width * height;

  const gray = new Uint8ClampedArray(count);
  const histogram = new Uint32Array(256);
  for (let i = 0, p = 0; i < count; i++, p += 4) {
    const value = (data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114) | 0;
    gray[i] = value;
    histogram[value]++;
  }

  // Kontrast auf das 0,5.–99,5.-Perzentil strecken. Der Schnitt muss klein
  // bleiben: auf einer sauberen Seite macht der Text nur wenige Prozent der
  // Pixel aus und würde sonst mit weggeschnitten.
  const cut = Math.max(1, Math.round(count * 0.005));
  let low = 0;
  let high = 255;
  for (let sum = 0, v = 0; v < 256; v++) {
    sum += histogram[v];
    if (sum >= cut) { low = v; break; }
  }
  for (let sum = 0, v = 255; v >= 0; v--) {
    sum += histogram[v];
    if (sum >= cut) { high = v; break; }
  }

  // Liegen die Grenzen zu eng beieinander, ist das Bild sehr gleichförmig
  // (z. B. weisses Blatt mit wenig Text). Strecken würde es zerstören.
  const MIN_SPAN = 48;
  if (high - low >= MIN_SPAN) {
    const span = high - low;
    for (let i = 0; i < count; i++) {
      gray[i] = ((gray[i] - low) * 255) / span;
    }
  }

  if (mode === 'bw') {
    applyAdaptiveThreshold(gray, width, height);
  }

  for (let i = 0, p = 0; i < count; i++, p += 4) {
    data[p] = data[p + 1] = data[p + 2] = gray[i];
    data[p + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** Schwellwert je Pixel aus dem lokalen Mittelwert (Integralbild, Bradley-Verfahren). */
function applyAdaptiveThreshold(gray, width, height) {
  const integral = new Uint32Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    for (let x = 0; x < width; x++) {
      rowSum += gray[y * width + x];
      integral[(y + 1) * (width + 1) + (x + 1)] = integral[y * (width + 1) + (x + 1)] + rowSum;
    }
  }

  const radius = Math.max(8, Math.round(width / 32));
  const factor = 0.88;  // etwas unter dem lokalen Mittel, sonst wird Papier grau

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        integral[(y1 + 1) * (width + 1) + (x1 + 1)] -
        integral[y0 * (width + 1) + (x1 + 1)] -
        integral[(y1 + 1) * (width + 1) + x0] +
        integral[y0 * (width + 1) + x0];
      gray[y * width + x] = gray[y * width + x] * area < sum * factor ? 0 : 255;
    }
  }
}

export function toJpegDataUrl(canvas, quality = 0.82) {
  return canvas.toDataURL('image/jpeg', quality);
}
