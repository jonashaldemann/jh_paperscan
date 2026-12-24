import UIKit

/// Baut aus den Scans ein PDF, in das der erkannte Text als unsichtbare
/// Textebene gelegt wird. Dadurch ist das PDF auf dem Mac durchsuchbar
/// und man kann Text daraus kopieren.
enum PDFBuilder {

    struct Page {
        let image: UIImage
        let lines: [RecognizedLine]
    }

    /// Breite einer A4-Seite in Punkten. Die Höhe ergibt sich aus dem
    /// Seitenverhältnis des Scans, damit nichts verzerrt wird.
    private static let pageWidth: CGFloat = 595

    static func makePDF(pages: [Page], title: String) -> Data {
        let format = UIGraphicsPDFRendererFormat()
        format.documentInfo = [
            kCGPDFContextTitle as String: title,
            kCGPDFContextCreator as String: "JH Scanner",
        ]

        // Das Renderer-Rechteck ist nur der Default; jede Seite bekommt unten
        // ihre eigene Grösse.
        let renderer = UIGraphicsPDFRenderer(
            bounds: CGRect(x: 0, y: 0, width: pageWidth, height: pageWidth * 1.414),
            format: format)

        return renderer.pdfData { context in
            for page in pages {
                let size = pageSize(for: page.image)
                let bounds = CGRect(origin: .zero, size: size)
                context.beginPage(withBounds: bounds, pageInfo: [:])
                page.image.draw(in: bounds)
                drawInvisibleText(page.lines, in: bounds)
            }
        }
    }

    private static func pageSize(for image: UIImage) -> CGSize {
        let imageSize = image.size
        guard imageSize.width > 0, imageSize.height > 0 else {
            return CGSize(width: pageWidth, height: pageWidth * 1.414)
        }
        let ratio = imageSize.height / imageSize.width
        return CGSize(width: pageWidth, height: (pageWidth * ratio).rounded())
    }

    /// Zeichnet jede erkannte Zeile transparent an ihre Originalposition.
    private static func drawInvisibleText(_ lines: [RecognizedLine], in bounds: CGRect) {
        for line in lines where !line.text.isEmpty {
            let box = line.boundingBox
            // Vision liefert normalisierte Koordinaten mit Ursprung unten links,
            // UIKit zeichnet mit Ursprung oben links.
            let rect = CGRect(
                x: box.minX * bounds.width,
                y: (1 - box.maxY) * bounds.height,
                width: box.width * bounds.width,
                height: box.height * bounds.height)
            guard rect.width > 1, rect.height > 1 else { continue }

            let font = fittingFont(for: line.text, in: rect)
            let attributes: [NSAttributedString.Key: Any] = [
                .font: font,
                .foregroundColor: UIColor.clear,
            ]
            // Vertikal grob an der Grundlinie ausrichten.
            let textHeight = font.lineHeight
            let drawRect = CGRect(
                x: rect.minX,
                y: rect.midY - textHeight / 2,
                width: rect.width * 1.5,  // Reserve, damit nichts abgeschnitten wird
                height: textHeight)
            (line.text as NSString).draw(in: drawRect, withAttributes: attributes)
        }
    }

    /// Sucht die Schriftgrösse, bei der die Zeile ungefähr so breit ist wie
    /// der erkannte Textkasten.
    private static func fittingFont(for text: String, in rect: CGRect) -> UIFont {
        let probeSize: CGFloat = 20
        let probe = UIFont.systemFont(ofSize: probeSize)
        let probeWidth = (text as NSString)
            .size(withAttributes: [.font: probe]).width
        guard probeWidth > 0 else { return probe }
        let scaled = probeSize * (rect.width / probeWidth)
        return UIFont.systemFont(ofSize: min(max(scaled, 4), 200))
    }
}
