import { NativeModule, requireOptionalNativeModule } from 'expo';

export interface WatchLinkStatus {
  /** A watch is paired with this phone. */
  paired: boolean;
  /** TU Capture is installed on it. */
  installed: boolean;
  /** The watch app is open and can be messaged now. */
  reachable: boolean;
}

type Events = {
  /** A command from the watch, as JSON (src/features/capture-lab/watch.ts › WatchCommand). */
  onCommand(event: { json: string }): void;
  /** The watch came or went, or the app was installed or removed on it. */
  onStatus(event: WatchLinkStatus): void;
};

declare class WatchLinkModule extends NativeModule<Events> {
  isSupported(): boolean;
  status(): WatchLinkStatus;
  /** Commands that came while nothing was listening (before JS loaded), oldest first. */
  takeQueued(): string[];
  /** What the watch shows (WatchState as JSON): its latest application context. */
  updateState(json: string): void;
  /** A reply to the watch: a message when it's reachable, queued for it when not. */
  send(json: string): void;
}

// Optional: null in tests, in Ton Up (which leaves the module out) and on a build without it.
export default requireOptionalNativeModule<WatchLinkModule>('WatchLink');
