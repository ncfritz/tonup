import { NextResponse } from 'next/server';

import { deleteSession, IngestError } from '~/lib/ingest';
import { sessionVisits } from '~/lib/sessionSummaries';

export const dynamic = 'force-dynamic';

// A session's visits with their labels, for the phone to show a session only Lab has
// (lib/sessionSummaries.ts › sessionVisits).
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = sessionVisits((await params).id);
  return s
    ? NextResponse.json(s)
    : NextResponse.json({ error: 'No such session' }, { status: 404 });
}

// Deletes a session and all its captures (lib/ingest.ts › deleteSession).
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    return NextResponse.json(deleteSession((await params).id));
  } catch (e) {
    if (e instanceof IngestError) return NextResponse.json({ error: e.message }, { status: 404 });
    throw e;
  }
}
