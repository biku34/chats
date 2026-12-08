import { NextResponse, type NextRequest } from 'next/server';

/**
 * Sends signed-out visitors straight to the login page, so the first screen is never an app frame
 * that has to discover there is no session. `signed_in` is a harmless hint set alongside the real
 * session cookies; the API still checks the session on every request.
 */
export function proxy(request: NextRequest) {
  if (request.cookies.has('signed_in') || request.cookies.has('access')) return NextResponse.next();
  const { pathname, search } = request.nextUrl;
  const login = new URL('/login', request.url);
  if (pathname !== '/') login.searchParams.set('next', pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ['/', '/w/:path*', '/p/:path*', '/t/:path*'],
};
