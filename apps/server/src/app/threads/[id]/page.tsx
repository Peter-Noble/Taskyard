import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { canReadThread, getDb, getThreadDetail } from '@taskyard/core';
import { ThreadDetailClient } from '@/components/thread-detail-client';
import { readWebGate, SESSION_COOKIE } from '@/lib/web-session';

export const dynamic = 'force-dynamic';

type PageProps = { params: Promise<{ id: string }> };

export default async function ThreadDetailPage({ params }: PageProps) {
  const { id } = await params;
  const jar = await cookies();
  const gate = readWebGate(jar.get(SESSION_COOKIE)?.value);
  if (gate.kind !== 'app' || !gate.person.internalAccess) return null;

  if (id.startsWith('demo-')) {
    return <ThreadDetailClient demoThreadId={id} />;
  }

  const db = getDb();
  if (!canReadThread(db, id, gate.person.id)) notFound();
  const thread = getThreadDetail(db, id);
  if (!thread) notFound();
  return <ThreadDetailClient initialThread={thread} />;
}
