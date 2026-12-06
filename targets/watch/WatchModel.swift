import Foundation
import WatchConnectivity
import WatchKit

/// What the phone says the watch should show (src/features/capture-lab/watch.ts › WatchState),
/// sent as WatchConnectivity's application context: the latest one is all that matters.
struct PhoneState: Decodable, Equatable {
  struct Last: Decodable, Equatable {
    let values: [String]
    let total: Int
  }

  struct Session: Decodable, Equatable {
    let id: String
    let startedAt: String
    let visits: Int
    let toLabel: Int
    let last: Last?
    /// The model reading this session's visits, when Lab has reads on.
    let reads: String?
  }

  let session: Session?
  let tags: [String]
  let cameraReady: Bool
}

/// A dart the model read, and why it's unsure of it ("nearWire", "faint"), if it is.
struct ReadDart: Decodable, Equatable, Hashable {
  let value: String
  let sure: Bool
  let doubt: String?
}

/// The phone's answer to a command (watch.ts › WatchReply).
private struct Reply: Decodable {
  let type: String
  let id: String?
  let withValues: Bool?
  let model: String?
  let darts: [ReadDart]?
  let total: Int?
}

/// What shows over the session for a moment.
enum Overlay: Equatable {
  case none
  /// Waiting for the phone to snap (and the model to read).
  case snapping
  /// Saved: to label later (with Undo), or with the model's values.
  case saved(id: String, visit: Int, withValues: Bool)
  /// The model's read, for saving with its values or as just the photo.
  case read(id: String, visit: Int, model: String, darts: [ReadDart], total: Int)
  case confirmEnd
  /// The phone can't snap: TU Capture isn't open on its camera.
  case notReady
  case failed
}

/// The watch's end of TU Capture on Apple Watch (docs/plan/capture-lab.md › Apple Watch). The
/// phone does the work; the watch sends commands and shows what the phone says.
@MainActor
final class WatchModel: NSObject, ObservableObject {
  @Published private(set) var state: PhoneState?
  @Published private(set) var reachable = false
  @Published var overlay: Overlay = .none

  private var timeout: Task<Void, Never>?
  private var dismiss: Task<Void, Never>?

  override init() {
    super.init()
    guard WCSession.isSupported() else { return }
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  /// The phone can take a photo now.
  var canSnap: Bool { reachable && (state?.cameraReady ?? false) }

  // MARK: Commands

  func start() {
    send(["cmd": "start"], queueIfAway: true)
  }

  func recordVisit() {
    guard state?.session != nil else { return }
    guard canSnap else {
      WKInterfaceDevice.current().play(.failure)
      overlay = .notReady
      return
    }
    WKInterfaceDevice.current().play(.click)
    overlay = .snapping
    send(["cmd": "snap"], queueIfAway: false)
    // No answer from the phone: say so rather than waiting forever.
    timeout?.cancel()
    timeout = Task { [weak self] in
      try? await Task.sleep(for: .seconds(15))
      guard let self, !Task.isCancelled, self.overlay == .snapping else { return }
      self.overlay = .failed
    }
  }

  func save(id: String, withValues: Bool) {
    overlay = .snapping
    send(["cmd": "save", "id": id, "withValues": withValues], queueIfAway: true)
  }

  func undo(id: String) {
    send(["cmd": "undo", "id": id], queueIfAway: true)
    overlay = .none
  }

  func askToEnd() {
    overlay = .confirmEnd
  }

  func end() {
    send(["cmd": "end"], queueIfAway: true)
    overlay = .none
  }

  func close() {
    dismiss?.cancel()
    overlay = .none
  }

  private func send(_ command: [String: Any], queueIfAway: Bool) {
    guard
      let data = try? JSONSerialization.data(withJSONObject: command),
      let json = String(data: data, encoding: .utf8)
    else { return }
    let session = WCSession.default
    guard session.activationState == .activated else { return }
    if session.isReachable {
      session.sendMessage(["json": json], replyHandler: nil) { _ in
        if queueIfAway { session.transferUserInfo(["json": json]) }
      }
    } else if queueIfAway {
      session.transferUserInfo(["json": json])
    }
  }

  // MARK: From the phone

  fileprivate func received(state json: String) {
    guard let data = json.data(using: .utf8),
      let next = try? JSONDecoder().decode(PhoneState.self, from: data)
    else { return }
    state = next
    // The session ended on the phone: nothing of it stays on screen.
    if next.session == nil, overlay != .none, overlay != .notReady { overlay = .none }
  }

  fileprivate func received(reply json: String) {
    guard let data = json.data(using: .utf8),
      let reply = try? JSONDecoder().decode(Reply.self, from: data)
    else { return }
    timeout?.cancel()
    let visit = (state?.session?.visits ?? 0) + 1
    switch reply.type {
    case "saved":
      guard let id = reply.id else { return }
      WKInterfaceDevice.current().play(.success)
      overlay = .saved(id: id, visit: visit, withValues: reply.withValues ?? false)
      // Back to the session on its own.
      dismiss?.cancel()
      dismiss = Task { [weak self] in
        try? await Task.sleep(for: .seconds(4))
        guard let self, !Task.isCancelled else { return }
        if case .saved(let shown, _, _) = self.overlay, shown == id { self.overlay = .none }
      }
    case "read":
      guard let id = reply.id, let darts = reply.darts else { return }
      WKInterfaceDevice.current().play(.notification)
      overlay = .read(
        id: id, visit: visit, model: reply.model ?? "", darts: darts, total: reply.total ?? 0)
    case "undone":
      if case .saved(let shown, _, _) = overlay, shown == reply.id { overlay = .none }
    case "notReady":
      WKInterfaceDevice.current().play(.failure)
      overlay = .notReady
    default:
      WKInterfaceDevice.current().play(.failure)
      overlay = .failed
    }
  }

  fileprivate func setReachable(_ value: Bool) {
    reachable = value
  }
}

extension WatchModel: WCSessionDelegate {
  nonisolated func session(
    _ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState,
    error: Error?
  ) {
    let context = session.receivedApplicationContext["json"] as? String
    let reachable = session.isReachable
    Task { @MainActor in
      self.setReachable(reachable)
      if let context { self.received(state: context) }
    }
  }

  nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
    let reachable = session.isReachable
    Task { @MainActor in self.setReachable(reachable) }
  }

  nonisolated func session(
    _ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]
  ) {
    guard let json = applicationContext["json"] as? String else { return }
    Task { @MainActor in self.received(state: json) }
  }

  nonisolated func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
    guard let json = message["json"] as? String else { return }
    Task { @MainActor in self.received(reply: json) }
  }

  nonisolated func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
    guard let json = userInfo["json"] as? String else { return }
    Task { @MainActor in self.received(reply: json) }
  }
}
