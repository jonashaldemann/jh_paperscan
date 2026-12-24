// Texterkennung mit Tesseract. Läuft vollständig lokal im Browser.

const WORKER_PATH = new URL('./vendor/tesseract/worker.min.js', import.meta.url).href;
const CORE_PATH = new URL('./vendor/tesseract-core/', import.meta.url).href;
const LANG_PATH = new URL('./lang', import.meta.url).href;

let worker = null;
let workerLangs = null;
let progressHandler = null;

/**
 * Hält einen Worker pro Sprachauswahl vor – das Laden der Sprachdaten dauert
 * ein paar Sekunden und soll sich nicht pro Seite wiederholen.
 */
async function getWorker(langs) {
  const key = langs.join('+');
  if (worker && workerLangs === key) return worker;
  if (worker) {
    await worker.terminate();
    worker = null;
    workerLangs = null;
  }

  worker = await Tesseract.createWorker(langs, 1, {
    workerPath: WORKER_PATH,
    corePath: CORE_PATH,
    langPath: LANG_PATH,
    gzip: false,
    logger: (message) => progressHandler && progressHandler(message),
  });
  await worker.setParameters({
    user_defined_dpi: '300',
    preserve_interword_spaces: '1',
  });
  workerLangs = key;
  return worker;
}

/**
 * Erkennt den Text auf einem Canvas.
 * Liefert den Fliesstext und die Wörter mit Position (Pixel, Ursprung oben links).
 */
export async function recognize(canvas, langs, onProgress) {
  progressHandler = (message) => {
    if (onProgress) onProgress(message.status, message.progress ?? 0);
  };
  try {
    const engine = await getWorker(langs);
    const { data } = await engine.recognize(canvas, {}, { text: true, blocks: true });

    const words = [];
    for (const block of data.blocks ?? []) {
      for (const paragraph of block.paragraphs ?? []) {
        for (const line of paragraph.lines ?? []) {
          for (const word of line.words ?? []) {
            const text = (word.text ?? '').trim();
            if (!text || !word.bbox) continue;
            words.push({ text, bbox: word.bbox, confidence: word.confidence ?? 0 });
          }
        }
      }
    }

    return {
      text: (data.text ?? '').replace(/[ \t]+\n/g, '\n').trim(),
      words,
      confidence: data.confidence ?? 0,
    };
  } finally {
    progressHandler = null;
  }
}

export async function shutdown() {
  if (!worker) return;
  await worker.terminate();
  worker = null;
  workerLangs = null;
}
