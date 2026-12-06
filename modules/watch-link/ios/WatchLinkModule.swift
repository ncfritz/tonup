import ExpoModulesCore
import WatchConnectivity

/// TU Capture's side of the Apple Watch app (docs/plan/capture-lab.md › Apple Watch), over
/// WatchConnectivity: phone and watch only, nothing goes anywhere else.
///
/// The watch sends commands as `["json": String]` (a message when the phone is reachable, user
/// info when not); they go to JS as `onCommand`, or wait in a queue until JS takes them. JS sends
/// the state the watch shows as its application context, and replies as messages.
public class WatchLinkModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WatchLink")

    Events("onCommand", "onStatus")

    OnCreate {
      WatchLink.shared.module = self
      WatchLink.shared.activate()
    }

    OnStartObserving {
      WatchLink.shared.listening = true
    }

    OnStopObserving {
      WatchLink.shared.listening = false
    }

    Function("isSupported") { () -> Bool in
      WCSession.isSupported()
    }

    Function("status") { () -> [String: Bool] in
      WatchLink.shared.status()
    }

    Function("takeQueued") { () -> [String] in
      WatchLink.shared.takeQueued()
    }

    Function("updateState") { (json: String) in
      WatchLink.shared.updateState(json)
    }

    Function("send") { (json: String) in
      WatchLink.shared.send(json)
    }
  }

  func emit(_ name: String, _ body: [String: Any]) {
    sendEvent(name, body)
  }
}

/// One WCSession for the app, whatever creates the module.
final class WatchLink: NSObject, WCSessionDelegate {
  static let shared = WatchLink()

  weak var module: WatchLinkModule?
  /// JS is listening for commands: send them on; otherwise queue them.
  var listening = false {
    didSet { if listening { flushStatus() } }
  }
  private var queued: [String] = []
  private let lock = NSLock()
  private var lastState: String?

  func activate() {
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    if session.delegate == nil { session.delegate = self }
    if session.activationState != .activated { session.activate() }
  }

  func status() -> [String: Bool] {
    guard WCSession.isSupported() else {
      return ["paired": false, "installed": false, "reachable": false]
    }
    let s = WCSession.default
    guard s.activationState == .activated else {
      return ["paired": false, "installed": false, "reachable": false]
    }
    return ["paired": s.isPaired, "installed": s.isWatchAppInstalled, "reachable": s.isReachable]
  }

  func takeQueued() -> [String] {
    lock.lock()
    defer { lock.unlock() }
    let all = queued
    queued = []
    return all
  }

  func updateState(_ json: String) {
    lastState = json
    pushState()
  }

  private func pushState() {
    guard WCSession.isSupported(), let json = lastState else { return }
    let s = WCSession.default
    guard s.activationState == .activated, s.isPaired, s.isWatchAppInstalled else { return }
    // Only the latest context matters; a failure is retried with the next change.
    try? s.updateApplicationContext(["json": json])
  }

  func send(_ json: String) {
    guard WCSession.isSupported() else { return }
    let s = WCSession.default
    guard s.activationState == .activated, s.isPaired, s.isWatchAppInstalled else { return }
    if s.isReachable {
      s.sendMessage(["json": json], replyHandler: nil) { _ in
        s.transferUserInfo(["json": json])
      }
    } else {
      s.transferUserInfo(["json": json])
    }
  }

  private func received(_ payload: [String: Any]) {
    guard let json = payload["json"] as? String else { return }
    DispatchQueue.main.async {
      if self.listening, let module = self.module {
        module.emit("onCommand", ["json": json])
      } else {
        self.lock.lock()
        self.queued.append(json)
        self.lock.unlock()
      }
    }
  }

  private func flushStatus() {
    let body = status()
    DispatchQueue.main.async {
      guard self.listening else { return }
      self.module?.emit("onStatus", body)
    }
  }

  // MARK: WCSessionDelegate

  func session(
    _ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState,
    error: Error?
  ) {
    pushState()
    flushStatus()
  }

  func sessionDidBecomeInactive(_ session: WCSession) {}

  func sessionDidDeactivate(_ session: WCSession) {
    // Switched to another watch: activate again for it.
    session.activate()
  }

  func sessionReachabilityDidChange(_ session: WCSession) {
    flushStatus()
  }

  func sessionWatchStateDidChange(_ session: WCSession) {
    pushState()
    flushStatus()
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
    received(message)
  }

  func session(
    _ session: WCSession, didReceiveMessage message: [String: Any],
    replyHandler: @escaping ([String: Any]) -> Void
  ) {
    received(message)
    replyHandler([:])
  }

  func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
    received(userInfo)
  }
}
