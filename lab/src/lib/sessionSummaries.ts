// What Capture lists for each session Lab has (capture-lab.md › API used by Capture), so the
// phone can show sessions it no longer has the photos for (a reinstall, a new bundle ID, a new
// phone) and say which of its own are synced.
import { CALIBRATION_IDS } from '@domain/camera';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';

import { db } from './db/client';
import { captures, labelDarts, labelPoints, sessions, sessionTags } from './db/schema';

export interface LabSessionSummary {
  id: string;
  /** ISO time, as the phone keeps it. */
  startedAt: string;
  tags: string[];
  split: 'train' | 'val' | 'test';
  /** Photos Lab has, rejected ones left out. */
  visits: number;
  labelled: number;
  valuesOnly: number;
  /** Sent to be labelled in Lab, not labelled yet. */
  unlabelled: number;
}

export function sessionSummaries(): LabSessionSummary[] {
  const d = db();
  const counts = d
    .select({
      sessionId: captures.sessionId,
      visits: sql<number>`count(*)`,
      labelled: sql<number>`sum(case when ${captures.status} = 'labelled' then 1 else 0 end)`,
      valuesOnly: sql<number>`sum(case when ${captures.status} = 'values-only' then 1 else 0 end)`,
      unlabelled: sql<number>`sum(case when ${captures.status} = 'unlabelled' then 1 else 0 end)`,
    })
    .from(captures)
    .where(ne(captures.status, 'rejected'))
    .groupBy(captures.sessionId)
    .all();
  const bySession = new Map(counts.map((c) => [c.sessionId, c]));
  const tags = new Map<string, string[]>();
  for (const t of d.select().from(sessionTags).orderBy(asc(sessionTags.tag)).all()) {
    tags.set(t.sessionId, [...(tags.get(t.sessionId) ?? []), t.tag]);
  }
  return d
    .select()
    .from(sessions)
    .where(eq(sessions.source, 'capture'))
    .all()
    .map((s) => {
      const c = bySession.get(s.id);
      return {
        id: s.id,
        startedAt: s.startedAt.toISOString(),
        tags: tags.get(s.id) ?? [],
        split: s.split,
        visits: Number(c?.visits ?? 0),
        labelled: Number(c?.labelled ?? 0),
        valuesOnly: Number(c?.valuesOnly ?? 0),
        unlabelled: Number(c?.unlabelled ?? 0),
      };
    })
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

/** A visit in a session, as the phone draws it when it hasn't got the photo. */
export interface LabSessionVisit {
  id: string;
  /** ISO time it was taken. */
  createdAt: string;
  width: number;
  height: number;
  status: 'labelled' | 'values-only' | 'unlabelled';
  /** The board points in CALIBRATION_IDS order (normalised; null where not placed). */
  calibration: ({ x: number; y: number } | null)[];
  /** The darts in throwing order: the value entered (else what the tip scores) and the tip. */
  darts: { x: number | null; y: number | null; value: string; onWire: boolean }[];
}

/**
 * One session's visits with their current labels, oldest first, rejected ones left out: what
 * the phone shows of a session only Lab has (capture-lab.md › Photos and the full-size view).
 */
export function sessionVisits(
  sessionId: string,
): (LabSessionSummary & { visitsList: LabSessionVisit[] }) | null {
  const d = db();
  const summary = sessionSummaries().find((s) => s.id === sessionId);
  if (!summary) return null;
  const rows = d
    .select()
    .from(captures)
    .where(and(eq(captures.sessionId, sessionId), ne(captures.status, 'rejected')))
    .orderBy(asc(captures.takenAt), asc(captures.id))
    .all();
  const labelIds = rows.flatMap((r) => (r.labelId ? [r.labelId] : []));
  const points = labelIds.length
    ? d.select().from(labelPoints).where(inArray(labelPoints.labelId, labelIds)).all()
    : [];
  const darts = labelIds.length
    ? d
        .select()
        .from(labelDarts)
        .where(inArray(labelDarts.labelId, labelIds))
        .orderBy(asc(labelDarts.idx))
        .all()
    : [];
  const visitsList = rows.map((r) => {
    const mine = points.filter((p) => p.labelId === r.labelId);
    return {
      id: r.id,
      createdAt: r.takenAt.toISOString(),
      width: r.width,
      height: r.height,
      status: r.status as LabSessionVisit['status'],
      calibration: CALIBRATION_IDS.map((k) => {
        const p = mine.find((m) => m.kind === k);
        return p ? { x: p.x, y: p.y } : null;
      }),
      darts: darts
        .filter((x) => x.labelId === r.labelId)
        .map((x) => ({
          x: x.x,
          y: x.y,
          value: x.entered ?? x.scored ?? 'Miss',
          onWire: x.onWire,
        })),
    };
  });
  return { ...summary, visitsList };
}
