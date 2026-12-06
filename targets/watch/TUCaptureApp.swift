import SwiftUI

/// TU Capture on Apple Watch (docs/plan/capture-lab.md › Apple Watch): start a session, record a
/// visit with the phone's camera, end the session. The phone, on its stand, does the rest.
@main
struct TUCaptureApp: App {
  @StateObject private var model = WatchModel()

  var body: some Scene {
    WindowGroup {
      RootView()
        .environmentObject(model)
    }
  }
}
