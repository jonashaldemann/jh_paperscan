import {
  loadImage, toCanvas, rotate90, fullQuad, isFullQuad,
  warpPerspective, enhance, toJpegDataUrl,
} from './imaging.js';
import { recognize } from './ocr.js';
import { buildPDF } from './pdfbuild.js';
import { makeFile, shareFiles, download, canShareFiles } from './share.js';

const $ = (id) => document.getElementById(id);

const views = {
  capture: $('captureView'),
  crop: $('cropView'),
  progress: $('progressView'),
  result: $('resultView'),
};

const state = {
  pages: [],      // { id, canvas, quad, thumb }
  result: null,   // { title, pdfBlob, text, pageCount }
  crop: null,     // { pageId, scale, quad, dragging }
  busy: false,
};

const settings = loadSettings();

// ---------------------------------------------------------------- Einstellungen

function loadSettings() {
  const defaults = { lang: 'deu', mode: 'gray', payload: 'pdf' };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem('jhpaperscan.settings') || '{}') };
  } catch {
    return defaults;
  }
}

function saveSettings() {
  try {
    localStorage.setItem('jhpaperscan.settings', JSON.stringify(settings));
  } catch {
    // Privater Modus o. ä. – Einstellungen gelten dann nur für diese Sitzung.
  }
}

// ---------------------------------------------------------------- Oberfläche

function showView(name) {
  for (const [key, element] of Object.entries(views)) {
    element.hidden = key !== name;
  }
}

let toastTimer = null;
function toast(message) {
  const element = $('toast');
  element.textContent = message;
  element.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { element.hidden = true; }, 3200);
}

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

// ---------------------------------------------------------------- Seiten

let nextPageId = 1;

async function addFiles(fileList) {
  const files = Array.from(fileList).filter((file) => file.type.startsWith('image/'));
  if (!files.length) return;

  for (const file of files) {
    try {
      const image = await loadImage(file);
      const canvas = toCanvas(image);
      state.pages.push({
        id: nextPageId++,
        canvas,
        quad: fullQuad(canvas),
        thumb: makeThumb(canvas),
      });
    } catch (error) {
      toast(error.message);
    }
  }
  renderPages();
}

function makeThumb(canvas) {
  const target = document.createElement('canvas');
  const scale = Math.min(1, 160 / Math.max(canvas.width, canvas.height));
  target.width = Math.max(1, Math.round(canvas.width * scale));
  target.height = Math.max(1, Math.round(canvas.height * scale));
  target.getContext('2d').drawImage(canvas, 0, 0, target.width, target.height);
  return target.toDataURL('image/jpeg', 0.6);
}

function renderPages() {
  const list = $('pageList');
  list.textContent = '';

  state.pages.forEach((page, index) => {
    const item = document.createElement('li');
    item.className = 'page-item';

    const img = document.createElement('img');
    img.src = page.thumb;
    img.alt = '';

    const meta = document.createElement('div');
    meta.className = 'meta';
    const title = document.createElement('strong');
    title.textContent = `Seite ${index + 1}`;
    const info = document.createElement('span');
    info.textContent = isFullQuad(page.quad, page.canvas) ? 'ganze Aufnahme' : 'zugeschnitten';
    meta.append(title, info);

    const row = document.createElement('div');
    row.className = 'row';
    row.append(
      iconButton('⤢', 'Zuschneiden', () => openCrop(page.id)),
      iconButton('↻', 'Drehen', () => rotatePage(page.id)),
      iconButton('✕', 'Entfernen', () => removePage(page.id)),
    );

    item.append(img, meta, row);
    list.append(item);
  });

  $('emptyHint').hidden = state.pages.length > 0;
  $('processButton').disabled = state.pages.length === 0 || state.busy;
}

function iconButton(symbol, label, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = symbol;
  button.setAttribute('aria-label', label);
  button.addEventListener('click', onClick);
  return button;
}

function findPage(id) {
  return state.pages.find((page) => page.id === id);
}

function rotatePage(id) {
  const page = findPage(id);
  if (!page) return;
  page.canvas = rotate90(page.canvas);
  page.quad = fullQuad(page.canvas);
  page.thumb = makeThumb(page.canvas);
  renderPages();
}

function removePage(id) {
  state.pages = state.pages.filter((page) => page.id !== id);
  renderPages();
}

// ---------------------------------------------------------------- Zuschnitt

const cropCanvas = $('cropCanvas');
const HANDLE_RADIUS = 11;
const GRAB_RADIUS = 26;
/** Rand um das Bild, damit die Eckpunkte am Bildrand ganz sichtbar und
    mit dem Finger greifbar bleiben statt halb abgeschnitten zu werden. */
const CROP_PAD = 18;

function openCrop(pageId) {
  const page = findPage(pageId);
  if (!page) return;

  const available = Math.min(window.innerWidth - 48, 560) - 2 * CROP_PAD;
  const maxHeight = window.innerHeight * 0.6 - 2 * CROP_PAD;
  const scale = Math.min(available / page.canvas.width, maxHeight / page.canvas.height);

  state.crop = {
    pageId,
    scale,
    quad: page.quad.map((point) => ({ ...point })),
    dragging: -1,
  };

  const ratio = window.devicePixelRatio || 1;
  const displayWidth = page.canvas.width * scale + 2 * CROP_PAD;
  const displayHeight = page.canvas.height * scale + 2 * CROP_PAD;
  cropCanvas.width = Math.round(displayWidth * ratio);
  cropCanvas.height = Math.round(displayHeight * ratio);
  cropCanvas.style.width = `${displayWidth}px`;
  cropCanvas.style.height = `${displayHeight}px`;

  drawCrop();
  showView('crop');
}

function drawCrop() {
  const crop = state.crop;
  const page = findPage(crop.pageId);
  if (!page) return;

  const ratio = window.devicePixelRatio || 1;
  const ctx = cropCanvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

  const width = page.canvas.width * crop.scale;
  const height = page.canvas.height * crop.scale;
  const fullWidth = width + 2 * CROP_PAD;
  const fullHeight = height + 2 * CROP_PAD;
  ctx.clearRect(0, 0, fullWidth, fullHeight);
  ctx.drawImage(page.canvas, CROP_PAD, CROP_PAD, width, height);

  const points = crop.quad.map((point) => ({
    x: CROP_PAD + point.x * crop.scale,
    y: CROP_PAD + point.y * crop.scale,
  }));

  // Alles ausserhalb des Vierecks abdunkeln.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, fullWidth, fullHeight);
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = points.length - 1; i >= 1; i--) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.fill('evenodd');
  ctx.restore();

  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
  ctx.strokeStyle = '#ffc93f';
  ctx.lineWidth = 2;
  ctx.stroke();

  for (const point of points) {
    ctx.beginPath();
    ctx.arc(point.x, point.y, HANDLE_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = '#ffc93f';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

function cropPointerPosition(event) {
  const rect = cropCanvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left - CROP_PAD) / state.crop.scale,
    y: (event.clientY - rect.top - CROP_PAD) / state.crop.scale,
  };
}

cropCanvas.addEventListener('pointerdown', (event) => {
  if (!state.crop) return;
  const position = cropPointerPosition(event);
  const grab = GRAB_RADIUS / state.crop.scale;

  let nearest = -1;
  let best = Infinity;
  state.crop.quad.forEach((point, index) => {
    const distance = Math.hypot(point.x - position.x, point.y - position.y);
    if (distance < best) { best = distance; nearest = index; }
  });

  if (best > grab) return;
  state.crop.dragging = nearest;
  try {
    cropCanvas.setPointerCapture(event.pointerId);
  } catch {
    // Ohne Capture funktioniert das Ziehen auch, nur weniger robust am Rand.
  }
  event.preventDefault();
});

cropCanvas.addEventListener('pointermove', (event) => {
  if (!state.crop || state.crop.dragging < 0) return;
  const page = findPage(state.crop.pageId);
  const position = cropPointerPosition(event);
  state.crop.quad[state.crop.dragging] = {
    x: Math.min(Math.max(position.x, 0), page.canvas.width),
    y: Math.min(Math.max(position.y, 0), page.canvas.height),
  };
  drawCrop();
  event.preventDefault();
});

for (const type of ['pointerup', 'pointercancel']) {
  cropCanvas.addEventListener(type, () => {
    if (state.crop) state.crop.dragging = -1;
  });
}

$('cropApply').addEventListener('click', () => {
  const page = findPage(state.crop.pageId);
  if (page) page.quad = state.crop.quad;
  state.crop = null;
  renderPages();
  showView('capture');
});

$('cropReset').addEventListener('click', () => {
  const page = findPage(state.crop.pageId);
  if (!page) return;
  state.crop.quad = fullQuad(page.canvas);
  drawCrop();
});

$('cropCancel').addEventListener('click', () => {
  state.crop = null;
  showView('capture');
});

// ---------------------------------------------------------------- Verarbeitung

const STATUS_LABELS = {
  'loading tesseract core': 'Erkennung wird geladen',
  'initializing tesseract': 'Erkennung wird vorbereitet',
  'loading language traineddata': 'Sprachdaten werden geladen',
  'initializing api': 'Erkennung wird vorbereitet',
  'recognizing text': 'Text wird gelesen',
};

function setProgress(label, fraction) {
  $('progressLabel').textContent = label;
  $('progressBar').style.width = `${Math.round(Math.min(Math.max(fraction, 0), 1) * 100)}%`;
}

async function processPages() {
  if (state.busy || !state.pages.length) return;
  state.busy = true;
  $('processButton').disabled = true;
  showView('progress');
  setProgress('Wird vorbereitet …', 0);

  const langs = settings.lang.split('+');
  const total = state.pages.length;
  const built = [];

  try {
    for (let index = 0; index < total; index++) {
      const page = state.pages[index];
      const prefix = total > 1 ? `Seite ${index + 1} von ${total}: ` : '';

      setProgress(`${prefix}Bild wird aufbereitet`, index / total);
      await nextFrame();

      let canvas = isFullQuad(page.quad, page.canvas)
        ? copyCanvas(page.canvas)
        : warpPerspective(page.canvas, page.quad);
      canvas = enhance(canvas, settings.mode);

      const result = await recognize(canvas, langs, (status, fraction) => {
        const label = STATUS_LABELS[status] || 'Wird verarbeitet';
        const within = status === 'recognizing text' ? fraction : 0;
        setProgress(`${prefix}${label}`, (index + within) / total);
      });

      built.push({
        jpegDataUrl: toJpegDataUrl(canvas),
        width: canvas.width,
        height: canvas.height,
        words: result.words,
        text: result.text,
      });
    }

    setProgress('PDF wird gebaut …', 1);
    await nextFrame();

    const text = built.map((page) => page.text).filter(Boolean).join('\n\n');
    const title = suggestTitle(text);
    const pdfBlob = buildPDF(built, title);

    state.result = { title, pdfBlob, text, pageCount: built.length };
    showResult();
  } catch (error) {
    console.error(error);
    toast(`Fehlgeschlagen: ${error.message}`);
    showView('capture');
  } finally {
    state.busy = false;
    $('processButton').disabled = state.pages.length === 0;
  }
}

function copyCanvas(source) {
  const target = document.createElement('canvas');
  target.width = source.width;
  target.height = source.height;
  target.getContext('2d', { willReadFrequently: true }).drawImage(source, 0, 0);
  return target;
}

/** Erste brauchbare Textzeile als Dateiname, sonst Datum und Uhrzeit. */
function suggestTitle(text) {
  const candidate = text
    .split('\n')
    .map((line) => safeName(line))
    .find((line) => line.length >= 4 && line.length <= 60);
  if (candidate) return candidate;

  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `Scan ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ` +
         `${pad(now.getHours())}.${pad(now.getMinutes())}`;
}

function safeName(value) {
  return value
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[/\\:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .trim();
}

// ---------------------------------------------------------------- Ergebnis

function showResult() {
  const result = state.result;
  $('titleInput').value = result.title;
  $('resultText').textContent = result.text || 'Kein Text erkannt.';

  const pages = `${result.pageCount} Seite${result.pageCount === 1 ? '' : 'n'}`;
  const size = `${Math.max(1, Math.round(result.pdfBlob.size / 1024))} KB`;
  const words = result.text ? result.text.split(/\s+/).filter(Boolean).length : 0;
  $('resultMeta').textContent = `${pages} · ${size} · ${words} Wörter erkannt`;

  $('shareButton').textContent = canShareFiles([makeFile(result.pdfBlob, 'a.pdf', 'application/pdf')])
    ? 'Teilen / AirDrop'
    : 'Teilen';

  showView('result');
}

/** Baut die zu verschickenden Dateien. Muss synchron bleiben – siehe share.js. */
function resultFiles() {
  const name = safeName($('titleInput').value) || 'Scan';
  const files = [];
  if (settings.payload !== 'text') {
    files.push(makeFile(state.result.pdfBlob, `${name}.pdf`, 'application/pdf'));
  }
  if (settings.payload !== 'pdf') {
    const blob = new Blob([state.result.text], { type: 'text/plain;charset=utf-8' });
    files.push(makeFile(blob, `${name}.txt`, 'text/plain'));
  }
  return { name, files };
}

$('shareButton').addEventListener('click', async () => {
  if (!state.result) return;
  const { name, files } = resultFiles();
  try {
    const outcome = await shareFiles(files, name);
    if (outcome === 'downloaded') toast('Teilen nicht verfügbar – stattdessen gesichert.');
  } catch (error) {
    toast(`Teilen fehlgeschlagen: ${error.message}`);
  }
});

$('downloadButton').addEventListener('click', () => {
  if (!state.result) return;
  for (const file of resultFiles().files) download(file);
});

$('newScanButton').addEventListener('click', () => {
  state.pages = [];
  state.result = null;
  renderPages();
  showView('capture');
});

// ---------------------------------------------------------------- Verdrahtung

$('cameraButton').addEventListener('click', () => $('cameraInput').click());
$('libraryButton').addEventListener('click', () => $('libraryInput').click());

for (const id of ['cameraInput', 'libraryInput']) {
  $(id).addEventListener('change', async (event) => {
    const input = event.target;
    // Erst kopieren, dann leeren – sonst ist die Liste beim Verarbeiten weg.
    const files = Array.from(input.files || []);
    input.value = '';  // damit dieselbe Datei erneut gewählt werden kann
    await addFiles(files);
  });
}

$('processButton').addEventListener('click', processPages);

$('settingsButton').addEventListener('click', () => {
  $('langSelect').value = settings.lang;
  $('modeSelect').value = settings.mode;
  $('payloadSelect').value = settings.payload;
  $('settingsDialog').showModal();
});

$('settingsDialog').addEventListener('close', () => {
  settings.lang = $('langSelect').value;
  settings.mode = $('modeSelect').value;
  settings.payload = $('payloadSelect').value;
  saveSettings();
});

renderPages();
showView('capture');

// isSecureContext deckt https und localhost ab – über http registriert
// Safari ohnehin nichts.
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(new URL('./sw.js', import.meta.url))
      .catch((error) => console.warn('Service Worker nicht registriert:', error));
  });
}
