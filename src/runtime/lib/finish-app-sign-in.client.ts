/** Finishes signing in to OR3's Mac app with the one-time ticket from `startAppSession`. */
import { waitForClerk, type ClerkClient } from './wait-for-clerk.client';

type SignInClerk = ClerkClient & {
  client?: {
    signIn: {
      create(input: { strategy: 'ticket'; ticket: string }): Promise<{
        status: string | null;
        createdSessionId: string | null;
      }>;
    };
  };
  setActive?(input: { session: string }): Promise<void>;
  signOut?(callback: () => void): Promise<unknown>;
};

export async function finishAppSignIn(ticket: string): Promise<void> {
  const clerk = (await waitForClerk(10_000)) as SignInClerk | null;
  if (!clerk?.client || !clerk.setActive) throw new Error('Clerk did not load.');
  // Clerk refuses a ticket while somebody is signed in. The person just chose who this window is for.
  // Without a callback Clerk leaves for its after-sign-out page, and the ticket is never used.
  if (clerk.session) await clerk.signOut?.(() => {});
  const attempt = await clerk.client.signIn.create({ strategy: 'ticket', ticket });
  if (attempt.status !== 'complete' || !attempt.createdSessionId) throw new Error('Clerk needs another step.');
  await clerk.setActive({ session: attempt.createdSessionId });
}
