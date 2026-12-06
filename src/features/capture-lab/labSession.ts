// A session only Lab has (capture-lab.md › Photos and the full-size view): its visits, fetched
// from Lab, shown like the phone's own: Lab's thumbnails, or each visit drawn from its label.
import { create } from 'zustand';

import type { LabSessionDetail, LabVisit } from './labData';
import type { SessionPhoto } from './outbox';
import { sketchTips } from './sketch';
import { visitTotal, type LabelFile } from './visit';

/** Lab's sessions the phone has looked at, by ID, for the session screen and the viewer. */
export const useLabSessionCache = create<{
  sessions: Record<string, LabSessionDetail>;
  put(s: LabSessionDetail): void;
}>((set) => ({
  sessions: {},
  put: (s) => set((st) => ({ sessions: { ...st.sessions, [s.id]: s } })),
}));

/** The session's visits as the photo grid's tiles (no photo on the phone; Lab has them). */
export function labSessionPhotos(s: LabSessionDetail): SessionPhoto[] {
  return s.visitsList.map((v) => ({
    id: v.id,
    createdAt: v.createdAt,
    status: v.status,
    total: v.status === 'unlabelled' ? null : visitTotal(v.darts.map((d) => d.value)),
    uri: null,
    tips: v.status === 'unlabelled' ? null : sketchTips(v),
  }));
}

/** A visit's label in the phone's own shape, for the full-size view. */
export function labVisitLabel(s: LabSessionDetail, v: LabVisit): LabelFile {
  return {
    id: v.id,
    image: `${v.id}.jpg`,
    width: v.width,
    height: v.height,
    createdAt: v.createdAt,
    sessionId: s.id,
    sessionStartedAt: s.startedAt,
    tags: s.tags,
    calibration: v.calibration,
    darts: v.darts,
    valuesOnly: v.status === 'values-only',
    prefillModel: null,
  };
}

/** A visit in a session Lab sent, and that session: what the viewer shows when the phone has none. */
export function findLabVisit(
  sessions: Record<string, LabSessionDetail>,
  id: string,
): { session: LabSessionDetail; visit: LabVisit } | null {
  for (const session of Object.values(sessions)) {
    const visit = session.visitsList.find((v) => v.id === id);
    if (visit) return { session, visit };
  }
  return null;
}
