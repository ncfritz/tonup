// Zooming the session's camera (docs/plan/capture-lab.md › Screens › Session). expo-camera takes a
// zoom from 0 to 1 and sets the lens to wide · (max / wide)^zoom, where `wide` is the 1× lens's
// factor on a virtual camera (2 on one with an ultra-wide) and `max` the active format's most. The
// phone asks for those (dart-vision › backCameraZoom) so the viewfinder can say 1×, 2×, 5× as
// the Camera app does, and each photo's label records the zoom it was shot at.

/** The back camera's zoom range, from dart-vision; null where it can't say (tests, old builds). */
export interface CameraZoomRange {
  /** The device's factor at 1× (the wide lens). */
  wide: number;
  /** The device's most, as a device factor. */
  max: number;
  /** Where another lens takes over, as × (5 for the 16 Pro's telephoto). */
  lenses: number[];
}

/** Digital zoom past what's useful for a board across the room stays out. */
export const MOST_ZOOM = 10;

/** The most × this camera goes to. */
export const mostZoom = (r: CameraZoomRange) => Math.max(1, Math.min(MOST_ZOOM, r.max / r.wide));

/** expo-camera's zoom (0–1) for a × (1× and up). */
export function zoomProp(x: number, r: CameraZoomRange): number {
  const span = Math.log(r.max / r.wide);
  if (!(span > 0)) return 0;
  const clamped = Math.max(1, Math.min(mostZoom(r), x));
  return Math.log(clamped) / span;
}

/** The presets: 1×, 2×, and each lens past it (rounded as the Camera app shows them). */
export function zoomPresets(r: CameraZoomRange): number[] {
  const most = mostZoom(r);
  const lenses = r.lenses.map((l) => Math.round(l * 10) / 10).filter((l) => l > 1 && l <= most);
  return [...new Set([1, ...(most >= 2 ? [2] : []), ...lenses])].sort((a, b) => a - b);
}

/** "1×", "2.4×", "5×". */
export const zoomLabel = (x: number) =>
  `${Math.abs(x - Math.round(x)) < 0.05 ? Math.round(x) : x.toFixed(1)}×`;
