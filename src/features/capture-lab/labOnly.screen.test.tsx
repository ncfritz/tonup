import { act, fireEvent, render, screen } from '@testing-library/react-native';

import i18next from '@/i18n';
import capture from '@/i18n/locales/en/capture.json';

import SessionPhotos from '../../capture-app/(tabs)/(home)/sessions/[id]';
import type { LabSessionDetail } from './labData';
import { forgetLab, recheckLab } from './labHealth';
import { useLabSessionCache } from './labSession';
import { useCapture } from './store';

i18next.addResourceBundle('en', 'capture', capture);

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { back: jest.fn(), push: jest.fn() },
    useLocalSearchParams: () => ({ id: 'lab-s' }),
    useFocusEffect: (cb: () => void | (() => void)) => useEffect(cb, [cb]),
  };
});
const router = jest.requireMock<{ router: { push: jest.Mock } }>('expo-router').router;
jest.mock('expo-file-system', () => ({ File: class {}, Directory: class {}, Paths: {} }));
// Nothing of the session on the phone.
jest.mock('./outboxFiles', () => ({
  fileOutbox: { pending: () => [], sent: () => [], photoUri: () => '', sentPhotoUri: () => null },
  fileDrafts: { list: () => [], photoUri: () => null },
}));

const board = [
  { x: 0.5, y: 0.2 },
  { x: 0.8, y: 0.5 },
  { x: 0.5, y: 0.8 },
  { x: 0.2, y: 0.5 },
  { x: 0.5, y: 0.5 },
];
const mockSession: LabSessionDetail = {
  id: 'lab-s',
  startedAt: '2026-11-01T10:00:00.000Z',
  tags: [],
  split: 'train',
  visits: 2,
  labelled: 1,
  valuesOnly: 0,
  unlabelled: 1,
  visitsList: [
    {
      id: 'L1',
      createdAt: '2026-11-01T10:01:00.000Z',
      width: 1000,
      height: 1000,
      status: 'labelled',
      calibration: board,
      darts: [{ x: 0.5, y: 0.3, value: 'T20', onWire: false }],
    },
    {
      id: 'L2',
      createdAt: '2026-11-01T10:02:00.000Z',
      width: 1000,
      height: 1000,
      status: 'unlabelled',
      calibration: [null, null, null, null, null],
      darts: [],
    },
  ],
};
jest.mock('./labData', () => ({
  ...jest.requireActual('./labData'),
  fetchLabSessions: async () => {
    const { visitsList: _v, ...summary } = mockSession;
    return { ok: true, data: { ids: ['lab-s'], sessions: [summary] } };
  },
  fetchLabSession: async () => ({ ok: true, data: mockSession }),
}));

beforeEach(() => {
  forgetLab();
  useCapture.setState({ labUrl: 'my-mac.local:3100' });
  useLabSessionCache.setState({ sessions: {} });
});

it('shows a session only Lab has: each visit drawn from its label while Lab can’t send photos', async () => {
  await act(async () => {
    await recheckLab('my-mac.local:3100', async () => ({ ok: false, error: 'down' }));
  });
  await act(async () => {
    await render(<SessionPhotos />);
  });
  expect(screen.getByTestId('photos-lab-only')).toBeOnTheScreen();
  expect(screen.getByTestId('sketch-L1')).toBeOnTheScreen();
  // Its visit to label is labelled in Lab.
  expect(screen.getByTestId('photo-L2')).toBeDisabled();
  await fireEvent.press(screen.getByTestId('photo-L1'));
  expect(router.push).toHaveBeenCalledWith('/photo/L1');
});
