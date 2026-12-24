import Foundation

/// Ein gescanntes Dokument. Die eigentlichen Dateien (Seitenbilder, PDF, Text)
/// liegen im Ordner `Documents/Scans/<id>/`, siehe `DocumentStore`.
struct ScannedDocument: Identifiable, Codable, Hashable {
    let id: UUID
    var title: String
    var createdAt: Date
    var pageCount: Int
    /// Der per OCR erkannte Text, Seiten durch Leerzeilen getrennt.
    var text: String

    init(id: UUID = UUID(), title: String, createdAt: Date = Date(), pageCount: Int, text: String) {
        self.id = id
        self.title = title
        self.createdAt = createdAt
        self.pageCount = pageCount
        self.text = text
    }
}

extension ScannedDocument {
    /// Für Dateinamen tauglicher Titel.
    var safeFileName: String {
        let forbidden = CharacterSet(charactersIn: "/\\:?%*|\"<>\n\r\t")
        let cleaned = title
            .components(separatedBy: forbidden)
            .joined(separator: " ")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let collapsed = cleaned.replacingOccurrences(
            of: " +", with: " ", options: .regularExpression)
        let limited = String(collapsed.prefix(60)).trimmingCharacters(in: .whitespaces)
        return limited.isEmpty ? "Scan" : limited
    }
}

/// Was beim Teilen mitgeschickt wird.
enum SharePayload: String, CaseIterable, Identifiable {
    case pdf
    case text
    case both

    var id: String { rawValue }

    var label: String {
        switch self {
        case .pdf: return "Nur PDF"
        case .text: return "Nur Text (.txt)"
        case .both: return "PDF + Text"
        }
    }

    var includesPDF: Bool { self != .text }
    var includesText: Bool { self != .pdf }
}
