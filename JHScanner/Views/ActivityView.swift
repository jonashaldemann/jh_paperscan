import SwiftUI
import UIKit

/// Das System-Teilen-Blatt. Mit `airDropOnly` werden alle anderen
/// Systemziele ausgeblendet, damit AirDrop direkt oben steht.
struct ActivityView: UIViewControllerRepresentable {

    let items: [Any]
    var airDropOnly: Bool = false
    var onDismiss: () -> Void = {}

    func makeUIViewController(context: Context) -> UIActivityViewController {
        let controller = UIActivityViewController(activityItems: items, applicationActivities: nil)

        if airDropOnly {
            controller.excludedActivityTypes = Self.everythingExceptAirDrop
        }

        controller.completionWithItemsHandler = { _, _, _, _ in
            onDismiss()
        }
        return controller
    }

    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}

    private static var everythingExceptAirDrop: [UIActivity.ActivityType] {
        var types: [UIActivity.ActivityType] = [
            .addToReadingList,
            .assignToContact,
            .copyToPasteboard,
            .mail,
            .markupAsPDF,
            .message,
            .openInIBooks,
            .postToFacebook,
            .postToFlickr,
            .postToTencentWeibo,
            .postToTwitter,
            .postToVimeo,
            .postToWeibo,
            .print,
            .saveToCameraRoll,
        ]
        if #available(iOS 15.4, *) {
            types.append(.sharePlay)
        }
        if #available(iOS 16.0, *) {
            types.append(.collaborationCopyLink)
            types.append(.collaborationInviteWithLink)
        }
        return types
    }
}
