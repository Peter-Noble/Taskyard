'use client';

import { createContext, useContext } from 'react';
import { CollectionProvider } from '@/components/collection-provider';
import type { SessionPerson } from '@/lib/web-session';

const SessionContext = createContext<SessionPerson | null>(null);

export function useSessionPerson() {
  return useContext(SessionContext);
}

export function Providers({
  person,
  collectionId,
  children,
}: {
  person: SessionPerson | null;
  collectionId: string | null;
  children: React.ReactNode;
}) {
  return (
    <SessionContext.Provider value={person}>
      <CollectionProvider initialId={collectionId} enabled={person?.internalAccess === true}>
        {children}
      </CollectionProvider>
    </SessionContext.Provider>
  );
}
