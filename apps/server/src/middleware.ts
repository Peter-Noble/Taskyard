import { NextResponse, type NextRequest } from 'next/server';
import { getDb, needsFirstProject, ownsAProject } from '@taskyard/core';
import { requireFullSession, requireSignedInSession } from '@/lib/people-api';
import { jsonError } from '@/lib/api-response';

// These handlers manage session creation, inspection, and restricted sessions themselves.
const SESSION_ROUTES = new Set([
  'POST /api/auth/setup',
  'POST /api/auth/login',
  'POST /api/auth/logout',
  'POST /api/auth/password',
  'GET /api/auth/session',
  'POST /api/auth/cli/start',
  'POST /api/auth/cli/poll',
]);

export function middleware(req: NextRequest): NextResponse {
  const pathname = req.nextUrl.pathname;
  if (!pathname.startsWith('/api')) {
    const session = requireSignedInSession(req);
    if (!session.ok || needsFirstProject(getDb(), session.person.id)) return NextResponse.next();
    if (!requireFullSession(req).ok) return NextResponse.redirect(new URL('/tickets', req.url));
    if ((pathname === '/people' || pathname === '/machines') && !ownsAProject(getDb(), session.person.id)) {
      return NextResponse.redirect(new URL('/overview', req.url));
    }
    return NextResponse.next();
  }

  const route = `${req.method} ${pathname}`;
  let response: NextResponse;
  if (SESSION_ROUTES.has(route)) {
    response = NextResponse.next();
  } else if (route === 'POST /api/projects') {
    const gate = requireSignedInSession(req);
    response = gate.ok ? NextResponse.next() : gate.response;
  } else if (pathname === '/api/tickets' || pathname.startsWith('/api/tickets/') || route === 'GET /api/search'
    || route === 'PATCH /api/auth/profile' || route === 'POST /api/auth/cli/approve'
    || (req.method === 'DELETE' && /^\/api\/auth\/cli\/sessions\/[^/]+$/.test(pathname))) {
    const gate = requireSignedInSession(req);
    if (!gate.ok) response = gate.response;
    else if (needsFirstProject(getDb(), gate.person.id)) response = jsonError('Create the first project to continue.', 403);
    else response = NextResponse.next();
  } else {
    const gate = requireFullSession(req);
    const ownerOnly = pathname === '/api/people' || pathname.startsWith('/api/people/')
      || pathname === '/api/vault' || (pathname.startsWith('/api/machines/') && req.method !== 'GET');
    if (!gate.ok) response = gate.response;
    else if (ownerOnly && !ownsAProject(getDb(), gate.person.id)) response = jsonError('Project ownership is required.', 403);
    else response = NextResponse.next();
  }
  response.headers.set('Cache-Control', 'private, no-store, no-transform');
  return response;
}

export const config = {
  matcher: [
    '/api/:path*', '/overview', '/dashboard', '/projects', '/ideas', '/people',
    '/machines', '/auto', '/install', '/threads/:path*',
  ],
  runtime: 'nodejs',
};
