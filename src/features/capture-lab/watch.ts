// TU Capture on Apple Watch (docs/plan/capture-lab.md › Apple Watch): the watch is a remote for
// the phone on its stand. It starts a session when none is open, snaps a visit, saves what the
// model read (or just the photo, to label later), takes the last photo back, and ends the
// session. The phone does all the work through the session's own code; this file turns the
// watch's commands into it and says what the watch should show. The watch and the phone talk
// over WatchConnectivity (modules/watch-link): nothing leaves the two devices.
import { sessionPhotos, sessionsOn, type DraftStore, type OutboxStore } from './outbox';
import { newSessionId, useCapture } from './store';
import {
  canReview,
  confirmedAsRead,
  labelFile,
  start,
  startRead,
  visitTotal,
  type Photo,
  type SessionInfo,
  type VisitState,
} from './visit';
import type { DetectResult } from '@/services/vision';

/** What the watch shows, sent whenever it changes (WatchConnectivity's application context). */
export interface WatchState {
  v: 1;
  session: {
    id: string;
    startedAt: string;
    visits: number;
    toLabel: number;
    /** The last visit with values: its darts and total. */
    last: { values: string[]; total: number } | null;
    /** The model reads this session's visits, with this model. */
    reads: string | null;
  } | null;
  /** The tags a session started from the watch gets: the last session's. */
  tags: string[];
  /** The session screen is open on the phone, its camera ready to snap. */
  cameraReady: boolean;
}

/** What the watch asks for. */
export type WatchCommand =
  | { cmd: 'start' }
  | { cmd: 'snap' }
  | { cmd: 'save'; id: string; withValues: boolean }
  | { cmd: 'undo'; id: string }
  | { cmd: 'end' };

/** What the phone answers a snap (or a save) with. */
export type WatchReply =
  | { type: 'saved'; id: string; withValues: boolean }
  | {
      type: 'read';
      id: string;
      model: string;
      /** Each dart's value, and why the model is unsure of it (null when it's sure). */
      darts: { value: string; sure: boolean; doubt: 'nearWire' | 'faint' | null }[];
      total: number;
    }
  | { type: 'notReady'; why: 'camera' | 'noSession' }
  | { type: 'undone'; id: string }
  | { type: 'failed' };

/** Takes a photo with the session screen's camera, cropped as its viewfinder shows. */
export type CameraSnap = () => Promise<Photo | null>;

let camera: CameraSnap | null = null;
const cameraListeners = new Set<() => void>();

/** The session screen lends its camera while it's open (null when it closes). */
export function setWatchCamera(snap: CameraSnap | null) {
  camera = snap;
  cameraListeners.forEach((l) => l());
}

/** iPhone only takes photos in the foreground: with the app in the background, it can't snap. */
let appActive = true;
export function setWatchAppActive(active: boolean) {
  if (active === appActive) return;
  appActive = active;
  cameraListeners.forEach((l) => l());
}

const cameraNow = () => (appActive ? camera : null);

/** Told when the camera comes and goes, to tell the watch. */
export function onWatchCamera(listener: () => void) {
  cameraListeners.add(listener);
  return () => void cameraListeners.delete(listener);
}

export interface WatchDeps {
  outbox: OutboxStore;
  drafts: DraftStore;
  /** The model's detection of a photo, when a model is installed (queue.ts › prefillFor). */
  detect(photo: Photo): Promise<DetectResult | null>;
  send(reply: WatchReply): void;
  newId(): string;
  now(): Date;
  /** Send the outbox to Lab, if Lab is set. */
  sync(): void;
  /** A photo saved to label later: the phone shows its "Saved to label later" note. */
  savedLater?(id: string): void;
  /** A session started from the watch: ask Lab for its plan, as Home does. */
  started?(id: string): void;
}

/** A read the watch hasn't answered yet: kept until it says how to save it. */
let pending: { id: string; createdAt: string; session: SessionInfo; state: VisitState } | null =
  null;

/** The state the watch shows, from the phone's. */
export function watchState(outbox: OutboxStore, drafts: DraftStore): WatchState {
  const { session, lastTags } = useCapture.getState();
  if (!session) return { v: 1, session: null, tags: lastTags, cameraReady: cameraNow() !== null };
  const sessions = sessionsOn(outbox, drafts);
  const summary = sessions.find((s) => s.id === session.id);
  const withValues = sessionPhotos(outbox, drafts, session.id).filter(
    (p) => p.status === 'labelled' || p.status === 'values-only',
  );
  const lastVisit = withValues[withValues.length - 1];
  const lastItem = lastVisit
    ? [...outbox.pending(), ...outbox.sent()].find((i) => i.id === lastVisit.id)
    : undefined;
  const values = lastItem?.label.darts.map((d) => d.value) ?? [];
  const reads = session.plan?.reads;
  return {
    v: 1,
    session: {
      id: session.id,
      startedAt: session.startedAt,
      visits: summary?.visits ?? 0,
      toLabel: summary?.unlabelled ?? 0,
      last: lastItem ? { values, total: visitTotal(values) } : null,
      reads: reads?.on && reads.model ? reads.model : null,
    },
    tags: session.tags,
    cameraReady: cameraNow() !== null,
  };
}

function saveDraft(
  deps: WatchDeps,
  p: { id: string; createdAt: string; session: SessionInfo; state: VisitState },
) {
  deps.drafts.put(
    {
      id: p.id,
      createdAt: p.createdAt,
      session: p.session,
      width: p.state.photo.width,
      height: p.state.photo.height,
      ...(p.state.photo.zoom ? { zoom: p.state.photo.zoom } : {}),
    },
    p.state.photo.uri,
  );
  useCapture.getState().savedVisit();
  deps.savedLater?.(p.id);
}

function saveRead(
  deps: WatchDeps,
  p: { id: string; createdAt: string; session: SessionInfo; state: VisitState },
) {
  const file = labelFile(p.state, {
    id: p.id,
    createdAt: p.createdAt,
    session: p.session,
    zoom: p.state.photo.zoom,
  });
  deps.outbox.put(file, p.state.photo.uri);
  useCapture
    .getState()
    .countRead({ blind: false, confirmed: confirmedAsRead(p.state), agreed: false });
  useCapture.getState().savedVisit();
  deps.sync();
}

/** Runs one command from the watch. */
export async function handleWatchCommand(c: WatchCommand, deps: WatchDeps): Promise<void> {
  const store = useCapture.getState();
  try {
    switch (c.cmd) {
      case 'start': {
        if (store.session) return;
        const now = deps.now();
        const id = newSessionId(now, deps.newId());
        store.startSession({ id, startedAt: now.toISOString(), tags: store.lastTags });
        deps.started?.(id);
        return;
      }
      case 'end': {
        // A read still waiting is kept, to label later.
        if (pending) saveDraft(deps, pending);
        pending = null;
        if (store.session) store.endSession();
        return;
      }
      case 'snap': {
        const session = store.session;
        if (!session) return deps.send({ type: 'notReady', why: 'noSession' });
        const snap = cameraNow();
        if (!snap) return deps.send({ type: 'notReady', why: 'camera' });
        // Snapping again before answering the last read keeps that one, to label later.
        if (pending) {
          saveDraft(deps, pending);
          pending = null;
        }
        const photo = await snap();
        if (!photo) return deps.send({ type: 'failed' });
        const detected = await deps.detect(photo);
        const now = deps.now();
        const visit = {
          id: deps.newId(),
          createdAt: now.toISOString(),
          session,
          state: start(photo, detected, now.getTime()),
        };
        // The model reads it when Lab has reads on for this session, with the model Lab named.
        // (A blind check needs the values entered first, so the phone keeps those for labelling.)
        const reads = session.plan?.reads;
        const read =
          reads?.on && reads.model && detected?.modelVersion === reads.model
            ? startRead(visit.state)
            : null;
        if (read && read.step === 'read' && read.read && canReview(read)) {
          pending = { ...visit, state: read };
          return deps.send({
            type: 'read',
            id: visit.id,
            model: reads!.model!,
            darts: read.read.map((r) => ({ value: r.value, sure: r.sure, doubt: r.doubt })),
            total: visitTotal(read.entered),
          });
        }
        saveDraft(deps, visit);
        return deps.send({ type: 'saved', id: visit.id, withValues: false });
      }
      case 'save': {
        if (!pending || pending.id !== c.id) return;
        const p = pending;
        pending = null;
        if (c.withValues) saveRead(deps, p);
        else saveDraft(deps, p);
        return deps.send({ type: 'saved', id: p.id, withValues: c.withValues });
      }
      case 'undo': {
        // Only a photo saved to label later can be taken back from the watch.
        if (pending?.id === c.id) pending = null;
        else if (deps.drafts.list().some((d) => d.id === c.id)) {
          deps.drafts.remove(c.id);
          useCapture.getState().unsavedVisit();
        } else return;
        return deps.send({ type: 'undone', id: c.id });
      }
    }
  } catch {
    deps.send({ type: 'failed' });
  }
}

/** For tests: forget a read waiting for the watch. */
export function resetWatchForTests() {
  pending = null;
  camera = null;
  appActive = true;
}

/** Parses a command from the watch, ignoring anything it doesn't know. */
export function parseWatchCommand(json: string): WatchCommand | null {
  try {
    const c = JSON.parse(json) as { cmd?: unknown; id?: unknown; withValues?: unknown };
    if (c.cmd === 'start' || c.cmd === 'snap' || c.cmd === 'end') return { cmd: c.cmd };
    if (c.cmd === 'save' && typeof c.id === 'string')
      return { cmd: 'save', id: c.id, withValues: c.withValues === true };
    if (c.cmd === 'undo' && typeof c.id === 'string') return { cmd: 'undo', id: c.id };
    return null;
  } catch {
    return null;
  }
}
