import { centreOf } from '@/domain/board';
import { applyHomography, boardPointOf, CALIBRATION_IDS, fitHomography } from '@/domain/camera';
import type { Point } from '@/domain/darts';
import type { DetectResult } from '@/services/vision';

import type { Draft, DraftStore, OutboxStore, SentItem } from './outbox';
import { useCapture } from './store';
import type { SessionPlan } from './visit';
import {
  handleWatchCommand,
  parseWatchCommand,
  resetWatchForTests,
  setWatchAppActive,
  setWatchCamera,
  watchState,
  type WatchDeps,
  type WatchReply,
} from './watch';

jest.mock('expo-file-system', () => ({
  File: class {},
  Directory: class {},
  Paths: {},
  UploadType: { MULTIPART: 1 },
}));

const CAMERA = fitHomography([
  { from: { x: -170, y: 170 }, to: { x: 0.25, y: 0.1 } },
  { from: { x: 170, y: 170 }, to: { x: 0.78, y: 0.12 } },
  { from: { x: 170, y: -170 }, to: { x: 0.75, y: 0.9 } },
  { from: { x: -170, y: -170 }, to: { x: 0.28, y: 0.88 } },
])!;
const img = (p: Point) => applyHomography(CAMERA, p);
const photo = { uri: 'file:///p.jpg', width: 400, height: 300 };
const detected: DetectResult = {
  width: 400,
  height: 300,
  sharpness: 1,
  modelVersion: 'v6',
  keypoints: Object.fromEntries(
    CALIBRATION_IDS.map((id) => [id, { ...img(boardPointOf(id)), c: 0.9 }]),
  ),
  tips: [
    { ...img(centreOf({ segment: 20, multiplier: 3 })), c: 0.95 },
    { ...img(centreOf({ segment: 5, multiplier: 1 })), c: 0.4 },
  ],
};
const readsOn: SessionPlan = {
  split: 'train',
  reads: { on: true, every: 10, model: 'v6', why: 'on' },
} as SessionPlan;

function setup(found: DetectResult | null = detected) {
  const items = new Map<string, SentItem>();
  const outbox = {
    pending: () => [...items.values()],
    sent: () => [],
    put: (label) => items.set(label.id, { id: label.id, label }),
    photoUri: (id) => `file:///outbox/${id}.jpg`,
    sentPhotoUri: () => null,
    markSent: () => {},
    sentPhotoCount: () => 0,
    clearSent: () => 0,
    forgetSent: () => 0,
  } as OutboxStore;
  const draftItems = new Map<string, Draft>();
  const drafts: DraftStore = {
    list: () => [...draftItems.values()],
    put: (d) => draftItems.set(d.id, d),
    photoUri: (id) => `file:///drafts/${id}.jpg`,
    remove: (id) => draftItems.delete(id),
    mark: () => {},
  };
  const replies: WatchReply[] = [];
  let n = 0;
  const deps: WatchDeps = {
    outbox,
    drafts,
    detect: async () => found,
    send: (r) => replies.push(r),
    newId: () => `id${++n}`,
    now: () => new Date('2026-12-06T20:00:00Z'),
    sync: jest.fn(),
    started: jest.fn(),
  };
  return { deps, replies, items, draftItems };
}

beforeEach(() => {
  resetWatchForTests();
  useCapture.setState({ session: null, visits: 0, lastTags: [] });
});

describe('the watch', () => {
  it('starts a session with the last tags, and says the camera isn’t ready until it is', async () => {
    const { deps, replies } = setup();
    useCapture
      .getState()
      .startSession({ id: 'old', startedAt: 'x', tags: ['Steel tip', 'Evening'] });
    useCapture.getState().endSession();
    expect(watchState(deps.outbox, deps.drafts)).toMatchObject({
      session: null,
      tags: ['Steel tip', 'Evening'],
      cameraReady: false,
    });
    await handleWatchCommand({ cmd: 'start' }, deps);
    const session = useCapture.getState().session!;
    expect(session.tags).toEqual(['Steel tip', 'Evening']);
    expect(deps.started).toHaveBeenCalledWith(session.id);
    await handleWatchCommand({ cmd: 'snap' }, deps);
    expect(replies).toEqual([{ type: 'notReady', why: 'camera' }]);
    setWatchCamera(async () => photo);
    expect(watchState(deps.outbox, deps.drafts).cameraReady).toBe(true);
    // In the background, iPhone can't take a photo.
    setWatchAppActive(false);
    expect(watchState(deps.outbox, deps.drafts).cameraReady).toBe(false);
    await handleWatchCommand({ cmd: 'snap' }, deps);
    expect(replies.at(-1)).toEqual({ type: 'notReady', why: 'camera' });
  });

  it('with reads off, snaps straight to label later, and Undo takes it back', async () => {
    const { deps, replies, draftItems } = setup();
    useCapture.getState().startSession({ id: 's', startedAt: '2026-12-06T19:00:00Z', tags: [] });
    setWatchCamera(async () => photo);
    await handleWatchCommand({ cmd: 'snap' }, deps);
    expect(replies).toEqual([{ type: 'saved', id: 'id1', withValues: false }]);
    expect([...draftItems.keys()]).toEqual(['id1']);
    expect(useCapture.getState().visits).toBe(1);
    expect(watchState(deps.outbox, deps.drafts).session).toMatchObject({
      visits: 1,
      toLabel: 1,
      last: null,
      reads: null,
    });
    await handleWatchCommand({ cmd: 'undo', id: 'id1' }, deps);
    expect(draftItems.size).toBe(0);
    expect(useCapture.getState().visits).toBe(0);
    expect(replies[1]).toEqual({ type: 'undone', id: 'id1' });
  });

  it('with reads on, shows the read and saves it with its values, or just the photo', async () => {
    const { deps, replies, items, draftItems } = setup();
    useCapture
      .getState()
      .startSession({ id: 's', startedAt: '2026-12-06T19:00:00Z', tags: [], plan: readsOn });
    setWatchCamera(async () => photo);
    await handleWatchCommand({ cmd: 'snap' }, deps);
    expect(replies[0]).toEqual({
      type: 'read',
      id: 'id1',
      model: 'v6',
      darts: [
        { value: 'T20', sure: true, doubt: null },
        { value: '5', sure: false, doubt: 'faint' },
      ],
      total: 65,
    });
    // Nothing is saved until the watch says how.
    expect(items.size + draftItems.size).toBe(0);
    await handleWatchCommand({ cmd: 'save', id: 'id1', withValues: true }, deps);
    expect(items.get('id1')!.label.labelMode).toBe('read');
    expect(deps.sync).toHaveBeenCalled();
    expect(useCapture.getState().readTally.confirmed).toBe(1);
    expect(watchState(deps.outbox, deps.drafts).session).toMatchObject({
      visits: 1,
      last: { values: ['T20', '5'], total: 65 },
      reads: 'v6',
    });

    await handleWatchCommand({ cmd: 'snap' }, deps);
    await handleWatchCommand({ cmd: 'save', id: 'id2', withValues: false }, deps);
    expect([...draftItems.keys()]).toEqual(['id2']);
    expect(replies.at(-1)).toEqual({ type: 'saved', id: 'id2', withValues: false });
  });

  it('keeps the camera’s zoom with the photo, in a draft and in a label', async () => {
    const { deps, items, draftItems } = setup();
    useCapture
      .getState()
      .startSession({ id: 's', startedAt: '2026-12-06T19:00:00Z', tags: [], plan: readsOn });
    setWatchCamera(async () => ({ ...photo, zoom: 2.5 }));
    await handleWatchCommand({ cmd: 'snap' }, deps);
    await handleWatchCommand({ cmd: 'save', id: 'id1', withValues: true }, deps);
    expect(items.get('id1')!.label.zoom).toBe(2.5);
    await handleWatchCommand({ cmd: 'snap' }, deps);
    await handleWatchCommand({ cmd: 'save', id: 'id2', withValues: false }, deps);
    expect(draftItems.get('id2')!.zoom).toBe(2.5);
  });

  it('keeps an unanswered read to label later when the session ends', async () => {
    const { deps, draftItems } = setup();
    useCapture
      .getState()
      .startSession({ id: 's', startedAt: '2026-12-06T19:00:00Z', tags: [], plan: readsOn });
    setWatchCamera(async () => photo);
    await handleWatchCommand({ cmd: 'snap' }, deps);
    await handleWatchCommand({ cmd: 'end' }, deps);
    expect([...draftItems.keys()]).toEqual(['id1']);
    expect(useCapture.getState().session).toBeNull();
  });

  it('doesn’t read with another model, or without a board', async () => {
    const other = setup({ ...detected, modelVersion: 'v5' });
    useCapture
      .getState()
      .startSession({ id: 's', startedAt: '2026-12-06T19:00:00Z', tags: [], plan: readsOn });
    setWatchCamera(async () => photo);
    await handleWatchCommand({ cmd: 'snap' }, other.deps);
    expect(other.replies[0]).toMatchObject({ type: 'saved', withValues: false });
    const none = setup(null);
    await handleWatchCommand({ cmd: 'snap' }, none.deps);
    expect(none.replies[0]).toMatchObject({ type: 'saved', withValues: false });
  });

  it('says when the camera fails, and when there’s no session', async () => {
    const { deps, replies } = setup();
    setWatchCamera(async () => null);
    await handleWatchCommand({ cmd: 'snap' }, deps);
    useCapture.getState().startSession({ id: 's', startedAt: 'x', tags: [] });
    await handleWatchCommand({ cmd: 'snap' }, deps);
    expect(replies).toEqual([{ type: 'notReady', why: 'noSession' }, { type: 'failed' }]);
  });
});

describe('parseWatchCommand', () => {
  it('reads what the watch sends and ignores the rest', () => {
    expect(parseWatchCommand('{"cmd":"snap"}')).toEqual({ cmd: 'snap' });
    expect(parseWatchCommand('{"cmd":"save","id":"a","withValues":true}')).toEqual({
      cmd: 'save',
      id: 'a',
      withValues: true,
    });
    expect(parseWatchCommand('{"cmd":"undo"}')).toBeNull();
    expect(parseWatchCommand('{"cmd":"wipe"}')).toBeNull();
    expect(parseWatchCommand('not json')).toBeNull();
  });
});
