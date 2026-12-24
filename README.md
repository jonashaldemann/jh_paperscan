# JH Paperscan

Dokumente mit dem iPhone scannen, Text erkennen, als durchsuchbares PDF per
AirDrop auf den Mac schicken. Läuft als Web-App vom Home-Bildschirm — **ohne
Xcode, ohne Apple-Konto, ohne Ablaufdatum.**

Alles passiert lokal im Browser. Es werden keine Daten verschickt.

## Einrichten

### 1. Repo auf GitHub legen

```bash
cd /Users/jonashaldemann/Documents/Repositories/jh_scanner
git init
git add .
git commit -m "JH Paperscan: Web-App mit OCR und AirDrop"
gh repo create jh_paperscan --public --source=. --push
```

Ohne `gh` stattdessen auf github.com ein leeres Repo anlegen und:

```bash
git remote add origin git@github.com:<dein-name>/jh_paperscan.git
git branch -M main
git push -u origin main
```

### 2. GitHub Pages anschalten

Im Repo: **Settings → Pages → Build and deployment**
→ Source: *Deploy from a branch*, Branch: **main**, Ordner: **/docs** → Save.

Nach ein bis zwei Minuten liegt die App unter
`https://<dein-name>.github.io/jh_paperscan/`.

Das Repo ist öffentlich. Der Code enthält nichts Persönliches, und deine Scans
landen nie darin — sie verlassen dein iPhone nur über AirDrop.

### 3. Aufs iPhone legen

Die Adresse in **Safari** öffnen (nicht Chrome — nur Safari darf auf dem iPhone
installieren), dann Teilen-Symbol → **Zum Home-Bildschirm**.

Beim ersten Start lädt die App rund 5 MB Erkennungsdaten und legt sie offline
ab. Danach startet sie auch ohne Netz.

## Benutzen

1. **Seite aufnehmen** — Blatt flach hinlegen, gutes Licht, formatfüllend von
   oben fotografieren. Mehrere Seiten nacheinander möglich.
2. **Zuschneiden** (⤢) — die vier Ecken auf die Blattkanten ziehen. Die Seite
   wird danach begradigt, auch wenn du schräg fotografiert hast.
3. **Text erkennen & PDF erstellen**
4. **Teilen / AirDrop** — öffnet das iOS-Teilen-Blatt, dein MacBook steht oben.

Der Dateiname kommt aus der ersten erkannten Textzeile und lässt sich vor dem
Teilen ändern.

Unter ⚙︎: Sprache (Deutsch / Englisch / beides), Bildaufbereitung und ob PDF,
`.txt` oder beides verschickt wird.

### Bildaufbereitung

| Modus | wofür |
|---|---|
| Graustufen | Standard, für die meisten Vorlagen |
| Schwarzweiss | gedruckter Text, ungleichmässiges Licht — schärfste Erkennung |
| Farbe | wenn das Bild unverändert bleiben soll |

## Was dabei herauskommt

Ein PDF, das aussieht wie der Scan, aber eine **unsichtbare Textebene**
enthält: auf dem Mac durchsuchbar (Spotlight, Vorschau) und Text lässt sich
herauskopieren. Optional zusätzlich eine `.txt` mit dem reinen Text.

## Grenzen — ehrlich

- **Die Erkennung ist Tesseract, nicht Apples Vision.** Auf flach liegendem,
  gut beleuchtetem Druck sehr brauchbar. Bei schlechtem Licht, starker
  Schräglage, zerknittertem Papier oder Durchschlägen fällt sie deutlich ab.
  **Handschrift wird praktisch nicht erkannt.**
- **Keine automatische Kantenerkennung.** Die vier Ecken ziehst du selbst —
  iOS' eigener Scanner macht das von alleine, im Browser gibt es das nicht.
- **Kein Archiv.** Die App ist eine Durchlaufstrecke: scannen → erkennen →
  verschicken. Beim Neuladen ist alles weg. Dein Archiv ist der Mac.
- **Tempo.** Auf dem iPhone etwa 5–15 Sekunden pro Seite, beim allerersten Mal
  zusätzlich der Download der Erkennungsdaten.
- **iOS 16.4 oder neuer** wird empfohlen (davor fehlt WASM-SIMD; die App fällt
  dann auf eine langsamere Variante zurück und braucht dafür einmal Netz).

## Aufbau

```
docs/                        ← das ist die App, GitHub Pages zeigt auf diesen Ordner
├─ index.html                Oberfläche
├─ styles.css
├─ app.js                    Ablauf, Seitenliste, Zuschnitt-Editor
├─ imaging.js                Laden, Perspektivkorrektur (Homographie), Aufbereitung
├─ ocr.js                    Tesseract-Anbindung
├─ pdfbuild.js               PDF mit unsichtbarer Textebene
├─ share.js                  Web Share API → iOS-Teilen-Blatt → AirDrop
├─ sw.js                     Service Worker, macht die App offline-fähig
├─ manifest.webmanifest
├─ lang/                     Tesseract-Sprachdaten (tessdata_fast)
└─ vendor/                   tesseract.js 6.0.1, tesseract.js-core 6.1.2, jsPDF 4.2.1
```

Die Bibliotheken liegen bewusst im Repo statt auf einem CDN: die App soll in
fünf Jahren noch laufen, auch wenn ein CDN verschwindet. Das macht das Repo
rund 14 MB gross.

### Lokal testen

```bash
cd docs && python3 -m http.server 8000
```

Dann `http://localhost:8000` öffnen. Localhost gilt als sicherer Kontext, der
Service Worker funktioniert also auch dort.

### Sprachen ergänzen

Weitere `.traineddata` aus
[tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) nach `docs/lang/`
legen und in `index.html` als Option im `langSelect` ergänzen.

## Was getestet ist

Geprüft mit Chrome headless gegen die echten Module, das erzeugte PDF jeweils
mit macOS-PDFKit gegengelesen:

- Texterkennung über sieben Bildvarianten (weisses Blatt, grauer Rand, graues
  Papier mit blasser Tinte, dunkle Aufnahme; je Graustufen/Schwarzweiss/Farbe)
- Perspektivkorrektur eines schief fotografierten Blatts
- Mehrseitiges PDF mit Hoch-, Quer- und quadratischem Format — Textebene in
  allen Seiten auslesbar und durchsuchbar, inklusive Umlauten und ß
- Kompletter App-Ablauf: Seiten hinzufügen, drehen, zuschneiden, verarbeiten,
  Ergebnis, Neustart
- Dass jeweils genau eine Ansicht sichtbar ist (über die berechnete
  `display`-Eigenschaft, nicht nur über das `hidden`-Attribut)
- Darstellung im iPhone-Format (390x844): kein horizontaler Überlauf
- Service Worker: alle 17 Dateien im Offline-Cache
- Alles zusätzlich gegen die ausgelieferte GitHub-Pages-Seite, nicht nur lokal

**Nicht testbar ohne Gerät:** die Kamera-Aufnahme und das AirDrop-Teilen selbst
(`navigator.share` mit Dateien). Beides ist in Safari ab iOS 15 unterstützt,
aber auf deinem iPhone nicht von mir verifiziert.

---

## Anhang: die native iOS-App

Unter `JHScanner/` und `JHScanner.xcodeproj` liegt zusätzlich eine native
SwiftUI-App mit Apples Dokumentenkamera und Vision-OCR — deutlich bessere
Erkennung und automatische Kantenerkennung.

Sie ist nur sinnvoll **mit einem bezahlten Apple-Developer-Konto** (99 $/Jahr):
mit einer kostenlosen Apple-ID läuft sie nach jeder Installation nur 7 Tage.
Zum Bauen: Xcode öffnen, Target *JHScanner* → *Signing & Capabilities* → Team
wählen, iPhone anschliessen, ⌘R. Der Dokumentenscanner braucht eine echte
Kamera, im Simulator funktioniert er nicht.
