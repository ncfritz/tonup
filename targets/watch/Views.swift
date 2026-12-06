import SwiftUI

// The screens, as mocked on the Ton Up Lab canvas (TU Capture on Apple Watch): start, the
// session, saved with Undo, the model's read, ending, and the phone not ready.

private enum Palette {
  static let accent = Color.accentColor
  static let onAccent = Color("onAccent")
  static let accentSoft = Color("accentSoft")
  static let surface = Color("surface")
  static let surface2 = Color("surface2")
  static let text = Color("text")
  static let muted = Color("muted")
  static let danger = Color("danger")
  static let pending = Color("pending")
  static let pendingSoft = Color("pendingSoft")
  static let wire = Color("wire")
}

private let mono = Font.system(.title3, design: .monospaced).weight(.bold)

struct RootView: View {
  @EnvironmentObject private var model: WatchModel

  var body: some View {
    NavigationStack {
      Group {
        switch model.overlay {
        case .snapping:
          SnappingView()
        case .saved(let id, let visit, let withValues):
          SavedView(id: id, visit: visit, withValues: withValues)
        case .read(let id, let visit, let name, let darts, let total):
          ReadView(id: id, visit: visit, model: name, darts: darts, total: total)
        case .confirmEnd:
          EndView()
        case .notReady:
          PhoneAwayView()
        case .failed:
          FailedView()
        case .none:
          if let session = model.state?.session {
            SessionView(session: session)
          } else if model.state == nil {
            PhoneAwayView()
          } else {
            StartView()
          }
        }
      }
    }
    .tint(Palette.accent)
  }
}

// MARK: Buttons

private struct FilledButton: View {
  let title: LocalizedStringKey
  var systemImage: String?
  var fill: Color = Palette.accent
  var foreground: Color = Palette.onAccent
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack(spacing: 6) {
        if let systemImage { Image(systemName: systemImage) }
        Text(title).fontWeight(.semibold)
      }
      .frame(maxWidth: .infinity, minHeight: 40)
    }
    .buttonStyle(.borderedProminent)
    .tint(fill)
    .foregroundStyle(foreground)
    .buttonBorderShape(.capsule)
  }
}

private struct QuietButton: View {
  let title: LocalizedStringKey
  let action: () -> Void

  var body: some View {
    FilledButton(title: title, fill: Palette.surface2, foreground: Palette.text, action: action)
  }
}

// MARK: Screens

/// No session on the phone: start one, with the last session's tags.
struct StartView: View {
  @EnvironmentObject private var model: WatchModel

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 8) {
        HStack(spacing: 8) {
          BoardMark()
          Text("No session on the phone")
            .font(.headline)
        }
        VStack(alignment: .leading, spacing: 2) {
          Text("Tags, as last time")
            .font(.footnote)
            .foregroundStyle(Palette.muted)
          Text(tagsText)
            .font(.body.weight(.semibold))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 9)
        .padding(.vertical, 7)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 12))
        FilledButton(title: "Start session") { model.start() }
          .padding(.top, 4)
      }
    }
    .navigationTitle("TU Capture")
  }

  private var tagsText: String {
    let tags = model.state?.tags ?? []
    return tags.isEmpty ? String(localized: "No tags") : tags.joined(separator: " · ")
  }
}

/// A session open: how it's going, Record visit and End session.
struct SessionView: View {
  @EnvironmentObject private var model: WatchModel
  let session: PhoneState.Session

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 6) {
        HStack(alignment: .firstTextBaseline, spacing: 7) {
          Text("\(session.visits)")
            .font(.system(size: 38, weight: .heavy, design: .monospaced))
          Text(
            session.visits == 1
              ? LocalizedStringKey("visit · \(session.toLabel) to label")
              : "visits · \(session.toLabel) to label"
          )
            .font(.footnote)
            .foregroundStyle(Palette.muted)
        }
        if let lastLine {
          Text(lastLine)
            .font(.footnote)
            .foregroundStyle(Palette.muted)
        }
        FilledButton(title: "Record visit", systemImage: "camera.fill") { model.recordVisit() }
          .padding(.top, 6)
        QuietButton(title: "End session") { model.askToEnd() }
      }
    }
    .navigationTitle {
      TimelineView(.periodic(from: .now, by: 1)) { context in
        Text("Shooting · \(elapsed(since: session.startedAt, at: context.date))")
          .foregroundStyle(Palette.accent)
      }
    }
  }

  private var lastLine: String? {
    var parts: [String] = []
    if let last = session.last {
      parts.append(
        String(
          localized: "Last: \(last.values.joined(separator: " · ")) = \(last.total)"))
    }
    if let reads = session.reads { parts.append(String(localized: "\(reads) reads")) }
    return parts.isEmpty ? nil : parts.joined(separator: " · ")
  }
}

/// Waiting for the phone's photo, and the model's read of it.
struct SnappingView: View {
  var body: some View {
    VStack(spacing: 10) {
      ProgressView()
      Text("Snapping…")
        .foregroundStyle(Palette.muted)
    }
    .navigationTitle("TU Capture")
  }
}

/// Snapped and saved: to label later (with Undo), or with the model's values.
struct SavedView: View {
  @EnvironmentObject private var model: WatchModel
  let id: String
  let visit: Int
  let withValues: Bool

  var body: some View {
    ScrollView {
      VStack(spacing: 6) {
        ZStack {
          Circle().fill(Palette.accentSoft)
          Image(systemName: "checkmark")
            .font(.system(size: 30, weight: .bold))
            .foregroundStyle(Palette.accent)
        }
        .frame(width: 66, height: 66)
        .accessibilityHidden(true)
        Text(withValues ? LocalizedStringKey("Saved with its values") : "Snapped and saved")
          .font(.headline)
        Text(
          withValues
            ? LocalizedStringKey("Back to the session in a moment.")
            : "Label it later on the phone. Back to the session in a moment."
        )
          .font(.footnote)
          .foregroundStyle(Palette.muted)
          .multilineTextAlignment(.center)
        if !withValues {
          QuietButton(title: "Undo") { model.undo(id: id) }
            .padding(.top, 4)
        }
      }
    }
    .navigationTitle {
      Text("Visit \(visit)").foregroundStyle(Palette.accent)
    }
    .onTapGesture { model.close() }
  }
}

/// The model's read: its values and total, unsure darts in amber; save it with these values or
/// just the photo, to label later.
struct ReadView: View {
  @EnvironmentObject private var model: WatchModel
  let id: String
  let visit: Int
  let model_: String
  let darts: [ReadDart]
  let total: Int

  init(id: String, visit: Int, model: String, darts: [ReadDart], total: Int) {
    self.id = id
    self.visit = visit
    self.model_ = model
    self.darts = darts
    self.total = total
  }

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 6) {
        HStack(spacing: 4) {
          ForEach(Array(darts.enumerated()), id: \.offset) { _, dart in
            Text(dart.value)
              .font(mono)
              .lineLimit(1)
              .minimumScaleFactor(0.6)
              .frame(maxWidth: .infinity)
              .padding(.vertical, 5)
              .background(
                dart.sure ? Palette.surface : Palette.pendingSoft,
                in: RoundedRectangle(cornerRadius: 10)
              )
              .overlay {
                if !dart.sure {
                  RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.pending, lineWidth: 1.5)
                }
              }
          }
        }
        HStack(alignment: .firstTextBaseline) {
          if let doubt = doubtLine {
            Text(doubt)
              .font(.footnote)
              .foregroundStyle(Palette.pending)
          }
          Spacer(minLength: 4)
          Text("\(total)")
            .font(.system(size: 22, weight: .heavy, design: .monospaced))
        }
        FilledButton(title: "Save with these values") { model.save(id: id, withValues: true) }
          .padding(.top, 4)
        QuietButton(title: "Just save the visit") { model.save(id: id, withValues: false) }
      }
    }
    .navigationTitle {
      Text("\(model_) read").foregroundStyle(Palette.accent)
    }
  }

  /// The first dart the model is unsure of, and why.
  private var doubtLine: String? {
    guard let i = darts.firstIndex(where: { !$0.sure }) else { return nil }
    switch darts[i].doubt {
    case "nearWire": return String(localized: "Dart \(i + 1) near a wire")
    case "faint": return String(localized: "Dart \(i + 1) faint")
    default: return String(localized: "Dart \(i + 1) unsure")
    }
  }
}

/// End the session? From the watch, with what's still to label.
struct EndView: View {
  @EnvironmentObject private var model: WatchModel

  var body: some View {
    let session = model.state?.session
    ScrollView {
      VStack(alignment: .leading, spacing: 6) {
        if let session {
          Text("^[\(session.visits) visit](inflect: true) · \(minutes(since: session.startedAt)) min")
          if session.toLabel > 0 {
            Text("\(session.toLabel) still to label: they stay on the phone, or go to Lab to label there.")
              .font(.footnote)
              .foregroundStyle(Palette.muted)
          }
        }
        FilledButton(title: "End session", fill: Palette.danger, foreground: Palette.onAccent) {
          model.end()
        }
        .padding(.top, 6)
        QuietButton(title: "Keep going") { model.close() }
      }
    }
    .navigationTitle("End session?")
  }
}

/// The phone can't snap: TU Capture has to be open on its camera.
struct PhoneAwayView: View {
  @EnvironmentObject private var model: WatchModel

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 8) {
        HStack(spacing: 8) {
          Image(systemName: "iphone")
            .font(.title2)
            .foregroundStyle(Palette.pending)
            .accessibilityHidden(true)
          Text("Phone isn't ready")
            .font(.headline)
            .foregroundStyle(Palette.pending)
        }
        Text(
          "Open TU Capture on the phone and leave it on the camera, aimed at the board. iPhone only takes photos with the app open."
        )
        .font(.footnote)
        QuietButton(title: "Try again") {
          if model.state?.session != nil, model.canSnap {
            model.recordVisit()
          } else {
            model.close()
          }
        }
        .padding(.top, 4)
      }
    }
    .navigationTitle("TU Capture")
  }
}

/// The phone didn't answer, or couldn't snap.
struct FailedView: View {
  @EnvironmentObject private var model: WatchModel

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 8) {
        Text("Couldn't snap the visit")
          .font(.headline)
        Text("Check the phone, then try again.")
          .font(.footnote)
          .foregroundStyle(Palette.muted)
        QuietButton(title: "Back to the session") { model.close() }
          .padding(.top, 4)
      }
    }
    .navigationTitle("TU Capture")
  }
}

/// The lab board, small: Capture's mark.
private struct BoardMark: View {
  var body: some View {
    ZStack {
      Circle().fill(Palette.surface)
      Circle().strokeBorder(Palette.wire, lineWidth: 1).padding(2)
      Circle().strokeBorder(Palette.wire, lineWidth: 1).padding(8)
      Circle().fill(Palette.accent).frame(width: 5, height: 5)
    }
    .frame(width: 34, height: 34)
    .accessibilityHidden(true)
  }
}

// MARK: Time

private func parseDate(_ iso: String) -> Date? {
  let f = ISO8601DateFormatter()
  f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
  if let d = f.date(from: iso) { return d }
  f.formatOptions = [.withInternetDateTime]
  return f.date(from: iso)
}

/// "0:42", "1:05:12": how long the session's been going.
private func elapsed(since iso: String, at now: Date) -> String {
  guard let start = parseDate(iso) else { return "" }
  let s = max(0, Int(now.timeIntervalSince(start)))
  let (h, m, sec) = (s / 3600, (s % 3600) / 60, s % 60)
  return h > 0
    ? String(format: "%d:%02d:%02d", h, m, sec)
    : String(format: "%d:%02d", m, sec)
}

private func minutes(since iso: String) -> Int {
  guard let start = parseDate(iso) else { return 0 }
  return max(0, Int(Date().timeIntervalSince(start)) / 60)
}
