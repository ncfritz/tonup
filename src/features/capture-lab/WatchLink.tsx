// The phone's end of TU Capture on Apple Watch (capture-lab.md › Apple Watch): commands from the
// watch run through watch.ts; the state the watch shows goes back whenever it changes. Phone and
// watch only, over WatchConnectivity (modules/watch-link).
import WatchLinkNative from '@modules/watch-link';
import { randomUUID } from 'expo-crypto';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { log } from '@/services/diagnostics';
import { haptics } from '@/services/haptics';

import { uploader } from './lab';
import { fetchSessionPlan } from './labData';
import { syncOutbox } from './outbox';
import { fileDrafts, fileOutbox } from './outboxFiles';
import { prefillFor } from './queue';
import { useCapture, useLabelRun, useLaterNote } from './store';
import {
  handleWatchCommand,
  onWatchCamera,
  parseWatchCommand,
  setWatchAppActive,
  watchState,
  type WatchDeps,
} from './watch';

let lastSent: string | null = null;

/** Sends the watch what it should show, when that's changed. */
function pushState() {
  // No watch with TU Capture on it: nothing to read the outbox for.
  if (!WatchLinkNative?.status().installed) return;
  try {
    const json = JSON.stringify(watchState(fileOutbox, fileDrafts));
    if (json === lastSent) return;
    lastSent = json;
    WatchLinkNative.updateState(json);
  } catch (e) {
    log('warn', 'capture: telling the watch failed', { error: String(e) });
  }
}

const deps: WatchDeps = {
  outbox: fileOutbox,
  drafts: fileDrafts,
  detect: prefillFor,
  send: (reply) => WatchLinkNative?.send(JSON.stringify(reply)),
  newId: () => randomUUID(),
  now: () => new Date(),
  sync: () => {
    const { labUrl } = useCapture.getState();
    if (labUrl) void syncOutbox(fileOutbox, uploader(labUrl)).catch(() => {});
  },
  savedLater: (id) => {
    haptics.success();
    useLaterNote.getState().setNote(id);
  },
  started: (id) => {
    const { labUrl } = useCapture.getState();
    if (!labUrl) return;
    void fetchSessionPlan(labUrl, id).then((r) => {
      if (r.ok) useCapture.getState().setPlan(id, r.data);
    });
  },
};

// One command at a time, in the order they came.
let running: Promise<void> = Promise.resolve();
function run(json: string) {
  const command = parseWatchCommand(json);
  if (!command) return;
  running = running.then(() => handleWatchCommand(command, deps)).finally(pushState);
}

/** Mounted once in Capture's root: listens to the watch while the app runs. */
export function WatchLinkWatch() {
  useEffect(() => {
    const native = WatchLinkNative;
    if (!native?.isSupported()) return;
    const command = native.addListener('onCommand', (e) => run(e.json));
    const status = native.addListener('onStatus', () => {
      lastSent = null;
      pushState();
    });
    // What came before JS was listening.
    native.takeQueued().forEach(run);
    const unsubscribe = [
      useCapture.subscribe(pushState),
      useLabelRun.subscribe(pushState),
      useLaterNote.subscribe(pushState),
      onWatchCamera(pushState),
    ];
    const app = AppState.addEventListener('change', (s) => {
      // Telling the watch the camera's gone (or back) pushes the state.
      setWatchAppActive(s === 'active');
    });
    pushState();
    return () => {
      command.remove();
      status.remove();
      unsubscribe.forEach((u) => u());
      app.remove();
    };
  }, []);
  return null;
}
