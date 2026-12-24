import SwiftUI
import UIKit
import VisionKit

struct ShareRequest: Identifiable {
    let id = UUID()
    let urls: [URL]
    let airDropOnly: Bool
}

@MainActor
struct ContentView: View {

    @EnvironmentObject private var store: DocumentStore

    /// Nach dem Scannen direkt das AirDrop-Blatt öffnen.
    @AppStorage("autoShareAfterScan") private var autoShareAfterScan = true
    @AppStorage("sharePayload") private var sharePayloadRaw = SharePayload.pdf.rawValue

    @State private var isScanning = false
    @State private var isProcessing = false
    @State private var progressText = ""
    @State private var shareRequest: ShareRequest?
    @State private var errorMessage: String?
    @State private var showSettings = false

    private var sharePayload: SharePayload {
        SharePayload(rawValue: sharePayloadRaw) ?? .pdf
    }

    var body: some View {
        NavigationStack {
            Group {
                if store.documents.isEmpty && !isProcessing {
                    emptyState
                } else {
                    documentList
                }
            }
            .navigationTitle("Scans")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button {
                        showSettings = true
                    } label: {
                        Label("Einstellungen", systemImage: "gearshape")
                    }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        startScan()
                    } label: {
                        Label("Scannen", systemImage: "doc.viewfinder")
                    }
                    .disabled(isProcessing)
                }
            }
            .overlay { if isProcessing { processingOverlay } }
        }
        .fullScreenCover(isPresented: $isScanning) {
            ScannerView(
                onFinish: { images in
                    isScanning = false
                    process(images: images)
                },
                onCancel: { isScanning = false },
                onError: { error in
                    isScanning = false
                    errorMessage = error.localizedDescription
                })
            .ignoresSafeArea()
        }
        .sheet(item: $shareRequest) { request in
            ActivityView(items: request.urls, airDropOnly: request.airDropOnly) {
                shareRequest = nil
            }
        }
        .sheet(isPresented: $showSettings) {
            SettingsView(
                autoShareAfterScan: $autoShareAfterScan,
                sharePayloadRaw: $sharePayloadRaw)
        }
        .alert("Fehler", isPresented: Binding(
            get: { errorMessage != nil },
            set: { if !$0 { errorMessage = nil } })) {
            Button("OK") { errorMessage = nil }
        } message: {
            Text(errorMessage ?? "")
        }
    }

    // MARK: - Teile der Oberfläche

    private var documentList: some View {
        List {
            ForEach(store.documents) { document in
                NavigationLink(value: document) {
                    DocumentRow(document: document)
                }
            }
            .onDelete { store.delete(atOffsets: $0) }
        }
        .navigationDestination(for: ScannedDocument.self) { document in
            DocumentDetailView(document: document)
        }
    }

    private var emptyState: some View {
        ContentUnavailableView {
            Label("Noch keine Scans", systemImage: "doc.viewfinder")
        } description: {
            Text("Dokument fotografieren, Text wird automatisch erkannt und anschliessend per AirDrop verschickt.")
        } actions: {
            Button("Dokument scannen") { startScan() }
                .buttonStyle(.borderedProminent)
        }
    }

    private var processingOverlay: some View {
        ZStack {
            Color.black.opacity(0.35).ignoresSafeArea()
            VStack(spacing: 12) {
                ProgressView()
                Text(progressText)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            .padding(24)
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 16))
        }
    }

    // MARK: - Ablauf

    private func startScan() {
        guard VNDocumentCameraViewController.isSupported else {
            errorMessage = "Dieses Gerät unterstützt den Dokumentenscanner nicht. Bitte auf einem echten iPhone statt im Simulator ausführen."
            return
        }
        isScanning = true
    }

    private func process(images: [UIImage]) {
        guard !images.isEmpty else { return }
        isProcessing = true

        Task {
            do {
                var pages: [PDFBuilder.Page] = []
                for (index, image) in images.enumerated() {
                    progressText = "Text erkennen – Seite \(index + 1) von \(images.count)"
                    let lines = try await TextRecognizer.recognize(in: image)
                    pages.append(PDFBuilder.Page(image: image, lines: lines))
                }

                progressText = "PDF erstellen …"
                let title = suggestedTitle(for: pages)
                let document = try store.save(pages: pages, title: title)

                isProcessing = false

                if autoShareAfterScan {
                    // Kurz warten, damit sich die Kamera-Vollbildansicht sicher
                    // geschlossen hat – sonst erscheint das Teilen-Blatt nicht.
                    try? await Task.sleep(nanoseconds: 300_000_000)
                    let urls = store.exportURLs(for: document, payload: sharePayload)
                    if !urls.isEmpty {
                        shareRequest = ShareRequest(urls: urls, airDropOnly: true)
                    }
                }
            } catch {
                isProcessing = false
                errorMessage = error.localizedDescription
            }
        }
    }

    /// Nimmt die erste brauchbare Textzeile der ersten Seite als Titel.
    private func suggestedTitle(for pages: [PDFBuilder.Page]) -> String {
        let firstPageLines = pages.first?.lines ?? []
        let candidate = firstPageLines
            .sorted { $0.boundingBox.midY > $1.boundingBox.midY }
            .map { $0.text.trimmingCharacters(in: .whitespacesAndNewlines) }
            .first { $0.count >= 4 && $0.count <= 60 }

        if let candidate {
            return candidate
        }

        let formatter = DateFormatter()
        formatter.dateFormat = "yyyy-MM-dd HH.mm"
        return "Scan \(formatter.string(from: Date()))"
    }
}

struct DocumentRow: View {
    let document: ScannedDocument

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(document.title)
                .font(.body)
                .lineLimit(1)
            Text("\(document.createdAt.formatted(date: .abbreviated, time: .shortened)) · \(document.pageCount) Seite\(document.pageCount == 1 ? "" : "n")")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .padding(.vertical, 2)
    }
}

struct SettingsView: View {
    @Binding var autoShareAfterScan: Bool
    @Binding var sharePayloadRaw: String
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Toggle("Nach dem Scan direkt teilen", isOn: $autoShareAfterScan)
                } footer: {
                    Text("Öffnet sofort das AirDrop-Blatt, sobald die Texterkennung fertig ist.")
                }

                Section("Was wird verschickt") {
                    Picker("Dateien", selection: $sharePayloadRaw) {
                        ForEach(SharePayload.allCases) { payload in
                            Text(payload.label).tag(payload.rawValue)
                        }
                    }
                    .pickerStyle(.inline)
                    .labelsHidden()
                }

                Section {
                    LabeledContent("Erkannte Sprachen",
                                   value: TextRecognizer.availableLanguages.joined(separator: ", "))
                }
            }
            .navigationTitle("Einstellungen")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Fertig") { dismiss() }
                }
            }
        }
    }
}
