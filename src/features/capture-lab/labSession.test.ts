import type { LabSessionDetail } from './labData';
import { findLabVisit, labSessionPhotos, labVisitLabel } from './labSession';

jest.mock('expo-file-system', () => ({ File: class {}, Directory: class {}, Paths: {} }));

const board = [
  { x: 0.5, y: 0.2 },
  { x: 0.8, y: 0.5 },
  { x: 0.5, y: 0.8 },
  { x: 0.2, y: 0.5 },
  { x: 0.5, y: 0.5 },
];
const session: LabSessionDetail = {
  id: 's',
  startedAt: '2026-11-01T10:00:00.000Z',
  tags: ['Light on'],
  split: 'train',
  visits: 2,
  labelled: 1,
  valuesOnly: 0,
  unlabelled: 1,
  visitsList: [
    {
      id: 'a',
      createdAt: '2026-11-01T10:01:00.000Z',
      width: 1000,
      height: 1000,
      status: 'labelled',
      calibration: board,
      darts: [
        { x: 0.5, y: 0.3, value: 'T20', onWire: false },
        { x: null, y: null, value: 'Miss', onWire: false },
      ],
    },
    {
      id: 'b',
      createdAt: '2026-11-01T10:02:00.000Z',
      width: 1000,
      height: 1000,
      status: 'unlabelled',
      calibration: [null, null, null, null, null],
      darts: [],
    },
  ],
};

describe('a session only Lab has', () => {
  it('becomes the grid’s tiles: totals and the board drawn from each label', () => {
    const [a, b] = labSessionPhotos(session);
    expect(a).toMatchObject({ id: 'a', status: 'labelled', total: 60, uri: null });
    expect(a!.tips).toHaveLength(1);
    expect(a!.tips![0]!.n).toBe(1);
    expect(b).toMatchObject({ id: 'b', status: 'unlabelled', total: null, tips: null });
  });

  it('gives the viewer each visit’s label in the phone’s shape', () => {
    const found = findLabVisit({ s: session }, 'a')!;
    expect(labVisitLabel(found.session, found.visit)).toMatchObject({
      id: 'a',
      sessionId: 's',
      sessionStartedAt: '2026-11-01T10:00:00.000Z',
      tags: ['Light on'],
      valuesOnly: false,
      calibration: board,
    });
    expect(findLabVisit({ s: session }, 'z')).toBeNull();
  });
});
