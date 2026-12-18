import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

/** Paths that need a signed-in user. Everything else (home, /ship, /ask, legal pages) is public. */
const PROTECTED = ["/orders", "/profile", "/cart", "/checkout", "/admin"];

export async function proxy(request: NextRequest) {
  const { response, userId } = await updateSession(request);
  const { pathname, search } = request.nextUrl;

  if (!userId && PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: [
    // Skip static assets, the service worker and webhooks (they authenticate by signature).
    "/((?!_next/static|_next/image|serwist|brand|icons|favicon.ico|manifest.webmanifest|api/webhooks|api/inngest|api/img|api/auth/send-sms-hook|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)",
  ],
};
