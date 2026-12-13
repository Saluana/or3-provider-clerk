import type { clerkMiddleware } from '@clerk/nuxt/server';
import type { H3Event } from 'h3';

// Clerk Nuxt bundles a private copy of h3 1.15.11's declarations. Its recursive
// route handler types diverge from the host's augmented types. Keep the original
// event so Clerk writes to the same context read by the host.
type ClerkEvent = Parameters<ReturnType<typeof clerkMiddleware>>[0];
export function asClerkEvent(event: H3Event): ClerkEvent {
    return event as ClerkEvent;
}
