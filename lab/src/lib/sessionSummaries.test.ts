import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { closeDbForTests, db } from './db/client';
import { captures, labelDarts, labelPoints, labels, sessions, sessionTags } from './db/schema';
import { sessionSummaries, sessionVisits } from './sessionSummaries';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-sessions-'));
  process.env.TONUP_LAB_DATA = dir;
  closeDbForTests();
});
afterEach(() => {
  closeDbForTests();
  fs.rmSync(dir, { recursive: true, force: true });
});

function session(id: string, startedAt: string, source: 'capture' | 'import' = 'capture') {
  db()
    .insert(sessions)
    .values({ id, startedAt: new Date(startedAt), split: 'train', source, createdAt: new Date() })
    .run();
}
function capture(
  id: string,
  sessionId: string,
  status: 'labelled' | 'values-only' | 'unlabelled' | 'rejected',
) {
  db()
    .insert(captures)
    .values({
      id,
      sessionId,
      photo: `${id}.jpg`,
      width: 100,
      height: 100,
      takenAt: new Date(),
      status,
      createdAt: new Date(),
    })
    .run();
}

describe('session summaries for the phone', () => {
  it('counts each Capture session’s photos by status, newest first, with its tags', () => {
    session('s-old', '2026-11-01T10:00:00.000Z');
    session('s-new', '2026-11-18T10:00:00.000Z');
    session('imported', '2026-11-10T10:00:00.000Z', 'import');
    db()
      .insert(sessionTags)
      .values([
        { sessionId: 's-new', tag: 'lamp' },
        { sessionId: 's-new', tag: 'close' },
      ])
      .run();
    capture('a', 's-new', 'labelled');
    capture('b', 's-new', 'values-only');
    capture('c', 's-new', 'unlabelled');
    capture('d', 's-new', 'rejected');
    capture('e', 'imported', 'labelled');

    expect(sessionSummaries()).toEqual([
      {
        id: 's-new',
        startedAt: '2026-11-18T10:00:00.000Z',
        tags: ['close', 'lamp'],
        split: 'train',
        visits: 3,
        labelled: 1,
        valuesOnly: 1,
        unlabelled: 1,
      },
      {
        id: 's-old',
        startedAt: '2026-11-01T10:00:00.000Z',
        tags: [],
        split: 'train',
        visits: 0,
        labelled: 0,
        valuesOnly: 0,
        unlabelled: 0,
      },
    ]);
  });
});

describe('a session’s visits for the phone', () => {
  it('lists them oldest first with their current labels, rejected ones left out', () => {
    session('s', '2026-11-18T10:00:00.000Z');
    const at = (n: number) => new Date(Date.parse('2026-11-18T10:00:00.000Z') + n * 1000);
    const insert = (id: string, status: 'labelled' | 'unlabelled' | 'rejected', n: number) =>
      db()
        .insert(captures)
        .values({
          id,
          sessionId: 's',
          photo: `${id}.jpg`,
          width: 400,
          height: 300,
          takenAt: at(n),
          status,
          createdAt: new Date(),
        })
        .run();
    insert('later', 'unlabelled', 2);
    insert('first', 'labelled', 1);
    insert('gone', 'rejected', 3);
    const labelId = db()
      .insert(labels)
      .values({ captureId: 'first', version: 1, source: 'phone', createdAt: new Date() })
      .returning({ id: labels.id })
      .get().id;
    db().update(captures).set({ labelId }).where(eq(captures.id, 'first')).run();
    db()
      .insert(labelPoints)
      .values([
        { labelId, kind: 'cal20', x: 0.5, y: 0.1 },
        { labelId, kind: 'bull', x: 0.5, y: 0.5 },
      ])
      .run();
    db()
      .insert(labelDarts)
      .values([
        { labelId, idx: 1, entered: null, scored: '5', x: 0.4, y: 0.2, onWire: true },
        { labelId, idx: 0, entered: 'T20', scored: 'T20', x: 0.5, y: 0.2 },
        { labelId, idx: 2, entered: 'Miss', x: null, y: null },
      ])
      .run();

    const s = sessionVisits('s')!;
    expect(s.visits).toBe(2);
    expect(s.visitsList.map((v) => [v.id, v.status])).toEqual([
      ['first', 'labelled'],
      ['later', 'unlabelled'],
    ]);
    expect(s.visitsList[0]).toMatchObject({
      createdAt: at(1).toISOString(),
      calibration: [{ x: 0.5, y: 0.1 }, null, null, null, { x: 0.5, y: 0.5 }],
      darts: [
        { value: 'T20', x: 0.5, y: 0.2, onWire: false },
        { value: '5', x: 0.4, y: 0.2, onWire: true },
        { value: 'Miss', x: null, y: null, onWire: false },
      ],
    });
    expect(s.visitsList[1]!.darts).toEqual([]);
    expect(sessionVisits('nope')).toBeNull();
  });
});
