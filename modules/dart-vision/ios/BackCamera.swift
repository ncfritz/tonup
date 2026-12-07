import AVFoundation

/// The back camera expo-camera shows (its DeviceDiscovery › defaultBackCamera, kept in step) and
/// its zoom range, so TU Capture can say 1×, 2×, 5× (src/features/capture-lab/cameraZoom.ts).
/// AVCaptureDevice objects are shared, so its active format is the one the camera is using.
enum BackCamera {
  private static let types: [AVCaptureDevice.DeviceType] = [
    .builtInWideAngleCamera, .builtInTelephotoCamera, .builtInUltraWideCamera,
    .builtInTripleCamera, .builtInDualCamera, .builtInDualWideCamera,
  ]

  static func device() -> AVCaptureDevice? {
    let lenses = AVCaptureDevice.DiscoverySession(
      deviceTypes: types, mediaType: .video, position: .back
    ).devices
    // A virtual camera whose ultra-wide focuses closer than its wide lens (expo-camera's macro).
    for type in [AVCaptureDevice.DeviceType.builtInTripleCamera, .builtInDualWideCamera] {
      guard let virtual = lenses.first(where: { $0.deviceType == type }) else { continue }
      let parts = virtual.constituentDevices
      guard let ultraWide = parts.first(where: { $0.deviceType == .builtInUltraWideCamera }),
        let wide = parts.first(where: { $0.deviceType == .builtInWideAngleCamera }),
        ultraWide.minimumFocusDistance > 0,
        ultraWide.minimumFocusDistance < wide.minimumFocusDistance
      else { continue }
      return virtual
    }
    if let wide = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
      lenses.contains(wide)
    {
      return wide
    }
    if #available(iOS 17.0, *), let preferred = AVCaptureDevice.systemPreferredCamera,
      preferred.position == .back, lenses.contains(preferred)
    {
      return preferred
    }
    if let any = AVCaptureDevice.default(for: .video), any.position == .back, lenses.contains(any) {
      return any
    }
    return lenses.first
  }

  /// `wide`: the device's factor at 1×; `max`: its most; `lenses`: where each further lens takes
  /// over, as ×.
  static func zoomRange() -> [String: Any]? {
    guard let device = device() else { return nil }
    let switchOvers = device.virtualDeviceSwitchOverVideoZoomFactors.map { CGFloat(truncating: $0) }
    let hasUltraWide = device.constituentDevices.contains { $0.deviceType == .builtInUltraWideCamera }
    let wide = hasUltraWide ? (switchOvers.first ?? 1) : 1
    return [
      "wide": Double(wide),
      "max": Double(device.activeFormat.videoMaxZoomFactor),
      "lenses": switchOvers.filter { $0 > wide }.map { Double($0 / wide) },
    ]
  }
}
