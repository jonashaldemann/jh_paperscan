import Foundation
import UIKit

/// Verwaltet die gescannten Dokumente auf der Platte.
///
/// Ablage: `Documents/Scans/<uuid>/`
///   - `meta.json`        Titel, Datum, Seitenzahl, erkannter Text
///   - `page-0.jpg` …     die begradigten Seitenbilder
///   - `document.pdf`     durchsuchbares PDF
@MainActor
final class DocumentStore: ObservableObject {

    @Published private(set) var documents: [ScannedDocument] = []

    private let fileManager = FileManager.default
    private let root: URL
    private let exportRoot: URL

    init() {
        let documentsDirectory = fileManager.urls(for: .documentDirectory, in: .userDomainMask)[0]
        root = documentsDirectory.appendingPathComponent("Scans", isDirectory: true)
        exportRoot = fileManager.temporaryDirectory.appendingPathComponent("Export", isDirectory: true)
        try? fileManager.createDirectory(at: root, withIntermediateDirectories: true)
        reload()
    }

    // MARK: - Pfade

    func folder(for document: ScannedDocument) -> URL {
        root.appendingPathComponent(document.id.uuidString, isDirectory: true)
    }

    func pdfURL(for document: ScannedDocument) -> URL {
        folder(for: document).appendingPathComponent("document.pdf")
    }

    func pageURLs(for document: ScannedDocument) -> [URL] {
        (0..<document.pageCount).map {
            folder(for: document).appendingPathComponent("page-\($0).jpg")
        }
    }

    // MARK: - Laden

    func reload() {
        let folders = (try? fileManager.contentsOfDirectory(
            at: root, includingPropertiesForKeys: nil)) ?? []

        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601

        documents = folders
            .compactMap { folder -> ScannedDocument? in
                let metaURL = folder.appendingPathComponent("meta.json")
                guard let data = try? Data(contentsOf: metaURL) else { return nil }
                return try? decoder.decode(ScannedDocument.self, from: data)
            }
            .sorted { $0.createdAt > $1.createdAt }
    }

    // MARK: - Schreiben

    /// Legt ein neues Dokument an: Bilder, PDF und Metadaten.
    func save(pages: [PDFBuilder.Page], title: String) throws -> ScannedDocument {
        let text = pages
            .map { TextRecognizer.plainText(from: $0.lines) }
            .joined(separator: "\n\n")

        let document = ScannedDocument(
            title: title, pageCount: pages.count, text: text)
        let folder = folder(for: document)
        try fileManager.createDirectory(at: folder, withIntermediateDirectories: true)

        for (index, page) in pages.enumerated() {
            guard let jpeg = page.image.jpegData(compressionQuality: 0.85) else { continue }
            try jpeg.write(to: folder.appendingPathComponent("page-\(index).jpg"))
        }

        let pdfData = PDFBuilder.makePDF(pages: pages, title: title)
        try pdfData.write(to: pdfURL(for: document))

        try writeMeta(document)
        documents.insert(document, at: 0)
        return document
    }

    func rename(_ document: ScannedDocument, to newTitle: String) {
        let trimmed = newTitle.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, let index = documents.firstIndex(of: document) else { return }
        var updated = document
        updated.title = trimmed
        documents[index] = updated
        try? writeMeta(updated)
    }

    func delete(_ document: ScannedDocument) {
        try? fileManager.removeItem(at: folder(for: document))
        documents.removeAll { $0.id == document.id }
    }

    func delete(atOffsets offsets: IndexSet) {
        for index in offsets {
            delete(documents[index])
        }
    }

    private func writeMeta(_ document: ScannedDocument) throws {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        let data = try encoder.encode(document)
        try data.write(to: folder(for: document).appendingPathComponent("meta.json"))
    }

    // MARK: - Export / Teilen

    /// Kopiert die zu teilenden Dateien unter sprechendem Namen in einen
    /// temporären Ordner – so heisst die Datei auf dem Mac z. B.
    /// `Mietvertrag.pdf` statt `document.pdf`.
    func exportURLs(for document: ScannedDocument, payload: SharePayload) -> [URL] {
        let folder = exportRoot.appendingPathComponent(document.id.uuidString, isDirectory: true)
        try? fileManager.removeItem(at: folder)
        try? fileManager.createDirectory(at: folder, withIntermediateDirectories: true)

        var urls: [URL] = []
        let name = document.safeFileName

        if payload.includesPDF {
            let destination = folder.appendingPathComponent("\(name).pdf")
            if (try? fileManager.copyItem(at: pdfURL(for: document), to: destination)) != nil {
                urls.append(destination)
            }
        }

        if payload.includesText {
            let destination = folder.appendingPathComponent("\(name).txt")
            if (try? document.text.write(to: destination, atomically: true, encoding: .utf8)) != nil {
                urls.append(destination)
            }
        }

        return urls
    }
}
