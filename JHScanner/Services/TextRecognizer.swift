import UIKit
import Vision

/// Eine erkannte Textzeile mit ihrer Position auf der Seite.
struct RecognizedLine {
    let text: String
    /// Normalisiert (0...1), Ursprung unten links – wie von Vision geliefert.
    let boundingBox: CGRect
    let confidence: Float
}

enum TextRecognizerError: LocalizedError {
    case noCGImage

    var errorDescription: String? {
        switch self {
        case .noCGImage: return "Das Bild konnte nicht gelesen werden."
        }
    }
}

enum TextRecognizer {

    /// Sprachen, die bevorzugt erkannt werden. Nicht unterstützte werden
    /// automatisch weggelassen, damit Vision nicht mit einem Fehler abbricht.
    static let preferredLanguages = ["de-CH", "de-DE", "en-US", "fr-FR", "it-IT"]

    static let availableLanguages: [String] = {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        let supported = (try? request.supportedRecognitionLanguages()) ?? []
        let filtered = preferredLanguages.filter { supported.contains($0) }
        return filtered.isEmpty ? ["en-US"] : filtered
    }()

    /// Erkennt Text auf einem Bild. Läuft synchron und gehört auf einen
    /// Hintergrund-Thread (siehe `recognize(in:) async`).
    static func recognizeSync(in image: UIImage) throws -> [RecognizedLine] {
        guard let cgImage = image.cgImage else { throw TextRecognizerError.noCGImage }

        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = true
        request.recognitionLanguages = availableLanguages

        let handler = VNImageRequestHandler(
            cgImage: cgImage,
            orientation: CGImagePropertyOrientation(image.imageOrientation),
            options: [:])
        try handler.perform([request])

        let observations = request.results ?? []
        return observations.compactMap { observation in
            guard let candidate = observation.topCandidates(1).first else { return nil }
            return RecognizedLine(
                text: candidate.string,
                boundingBox: observation.boundingBox,
                confidence: candidate.confidence)
        }
    }

    static func recognize(in image: UIImage) async throws -> [RecognizedLine] {
        try await withCheckedThrowingContinuation { continuation in
            DispatchQueue.global(qos: .userInitiated).async {
                continuation.resume(with: Result { try recognizeSync(in: image) })
            }
        }
    }

    /// Setzt die Zeilen einer Seite in Lesereihenfolge (oben nach unten) zusammen.
    static func plainText(from lines: [RecognizedLine]) -> String {
        lines
            .sorted { $0.boundingBox.midY > $1.boundingBox.midY }
            .map(\.text)
            .joined(separator: "\n")
    }
}

extension CGImagePropertyOrientation {
    init(_ orientation: UIImage.Orientation) {
        switch orientation {
        case .up: self = .up
        case .upMirrored: self = .upMirrored
        case .down: self = .down
        case .downMirrored: self = .downMirrored
        case .left: self = .left
        case .leftMirrored: self = .leftMirrored
        case .right: self = .right
        case .rightMirrored: self = .rightMirrored
        @unknown default: self = .up
        }
    }
}
