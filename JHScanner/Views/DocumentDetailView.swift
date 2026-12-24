import SwiftUI
import UIKit

@MainActor
struct DocumentDetailView: View {

    @EnvironmentObject private var store: DocumentStore
    @Environment(\.dismiss) private var dismiss

    let document: ScannedDocument

    @AppStorage("sharePayload") private var sharePayloadRaw = SharePayload.pdf.rawValue

    @State private var selectedTab = Tab.pages
    @State private var shareRequest: ShareRequest?
    @State private var isRenaming = false
    @State private var draftTitle = ""

    private enum Tab: String, CaseIterable {
        case pages = "Seiten"
        case text = "Text"
    }

    /// Immer die aktuelle Fassung aus dem Store nehmen (Titel kann sich ändern).
    private var current: ScannedDocument {
        store.documents.first { $0.id == document.id } ?? document
    }

    private var sharePayload: SharePayload {
        SharePayload(rawValue: sharePayloadRaw) ?? .pdf
    }

    var body: some View {
        VStack(spacing: 0) {
            Picker("Ansicht", selection: $selectedTab) {
                ForEach(Tab.allCases, id: \.self) { Text($0.rawValue).tag($0) }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal)
            .padding(.bottom, 8)

            switch selectedTab {
            case .pages: pagesView
            case .text: textView
            }

            shareBar
        }
        .navigationTitle(current.title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Button {
                        draftTitle = current.title
                        isRenaming = true
                    } label: {
                        Label("Umbenennen", systemImage: "pencil")
                    }
                    Button {
                        UIPasteboard.general.string = current.text
                    } label: {
                        Label("Text kopieren", systemImage: "doc.on.doc")
                    }
                    Button(role: .destructive) {
                        store.delete(current)
                        dismiss()
                    } label: {
                        Label("Löschen", systemImage: "trash")
                    }
                } label: {
                    Label("Mehr", systemImage: "ellipsis.circle")
                }
            }
        }
        .alert("Umbenennen", isPresented: $isRenaming) {
            TextField("Titel", text: $draftTitle)
            Button("Sichern") { store.rename(current, to: draftTitle) }
            Button("Abbrechen", role: .cancel) {}
        } message: {
            Text("Der Titel wird auch als Dateiname beim Teilen verwendet.")
        }
        .sheet(item: $shareRequest) { request in
            ActivityView(items: request.urls, airDropOnly: request.airDropOnly) {
                shareRequest = nil
            }
        }
    }

    // MARK: - Teile der Oberfläche

    private var pagesView: some View {
        ScrollView {
            LazyVStack(spacing: 16) {
                ForEach(Array(store.pageURLs(for: current).enumerated()), id: \.offset) { index, url in
                    if let image = UIImage(contentsOfFile: url.path) {
                        Image(uiImage: image)
                            .resizable()
                            .scaledToFit()
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                            .shadow(radius: 2)
                            .overlay(alignment: .bottomTrailing) {
                                Text("\(index + 1)")
                                    .font(.caption2)
                                    .padding(6)
                                    .background(.regularMaterial, in: Capsule())
                                    .padding(6)
                            }
                    }
                }
            }
            .padding(.horizontal)
        }
    }

    private var textView: some View {
        ScrollView {
            Text(current.text.isEmpty ? "Kein Text erkannt." : current.text)
                .font(.callout)
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal)
        }
    }

    private var shareBar: some View {
        HStack(spacing: 12) {
            Button {
                share(airDropOnly: true)
            } label: {
                Label("AirDrop", systemImage: "wifi")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)

            Button {
                share(airDropOnly: false)
            } label: {
                Label("Teilen", systemImage: "square.and.arrow.up")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.bordered)
        }
        .padding()
        .background(.bar)
    }

    private func share(airDropOnly: Bool) {
        let urls = store.exportURLs(for: current, payload: sharePayload)
        guard !urls.isEmpty else { return }
        shareRequest = ShareRequest(urls: urls, airDropOnly: airDropOnly)
    }
}
