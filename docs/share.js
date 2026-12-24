// Teilen über das native iOS-Teilen-Blatt (dort liegt AirDrop ganz oben).

export function makeFile(blob, name, type) {
  return new File([blob], name, { type });
}

export function canShareFiles(files) {
  return typeof navigator.canShare === 'function' && navigator.canShare({ files });
}

/**
 * Muss direkt aus einer Nutzeraktion heraus aufgerufen werden, sonst blockt
 * Safari den Aufruf. Ohne Unterstützung fällt die Funktion auf einen Download zurück.
 */
export async function shareFiles(files, title) {
  if (canShareFiles(files)) {
    try {
      await navigator.share({ files, title });
      return 'shared';
    } catch (error) {
      if (error && error.name === 'AbortError') return 'cancelled';
      throw error;
    }
  }

  for (const file of files) download(file);
  return 'downloaded';
}

export function download(file) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
