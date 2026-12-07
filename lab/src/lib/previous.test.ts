import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { boardPointOf, CALIBRATION_IDS } from '@domain/camera';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { closeDbForTests } from './db/client';
import { ingestCapture } from './ingest';
import { getCapture } from './queries';

// A board square on in a 400 × 300 photo, shifted by `dx` between photos.
const at = (dx: number) =>
  CALIBRATION_IDS.map((id) => {
    const p = boardPointOf(id);
    return { x: 0.5 + dx + (p.x / 170) * 0.3, y: 0.5 - (p.y / 170) * 0.4 };
  });

const jpeg = () =>
  sharp({ create: { width: 400, height: 300, channels: 3, background: '#556677' } })
    .jpeg()
    .toBuffer();

const visit = (id: string, minute: number, extra: object) => ({
  id,
  image: `${id}.jpg`,
  width: 400,
  height: 300,
  createdAt: `2026-11-06T20:${String(minute).padStart(2, '0')}:00.000Z`,
  sessionId: 's1',
  sessionStartedAt: '2026-11-06T20:00:00.000Z',
  tags: [],
  valuesOnly: false,
  prefillModel: null,
  ...extra,
});

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-previous-'));
  process.env.TONUP_LAB_DATA = path.join(dir, 'data');
  closeDbForTests();
});
afterEach(() => {
  closeDbForTests();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('the previous photo’s board points', () => {
  it('are the session’s last labelled photo before this one', async () => {
    await ingestCapture(visit('a', 1, { calibration: at(0), darts: [] }), await jpeg(), 'phone');
    await ingestCapture(visit('b', 2, { calibration: at(0.01), darts: [] }), await jpeg(), 'phone');
    await ingestCapture(
      visit('c', 3, { calibration: [null, null, null, null, null], darts: [], unlabelled: true }),
      await jpeg(),
      'phone',
    );
    await ingestCapture(visit('d', 4, { calibration: at(0.02), darts: [] }), await jpeg(), 'phone');

    const c = getCapture('c')!;
    expect(c.points).toEqual([]);
    expect(c.previous?.id).toBe('b');
    expect(c.previous?.points.cal20?.x).toBeCloseTo(at(0.01)[0]!.x);
    expect(Object.keys(c.previous!.points)).toHaveLength(5);
    // The first photo has none before it.
    expect(getCapture('a')!.previous).toBeNull();
  });
});
