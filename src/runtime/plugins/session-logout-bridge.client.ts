import { defineNuxtPlugin, useNuxtApp, useRuntimeConfig } from '#imports';
import { logoutCleanup } from '~/utils/logout-cleanup';
import { useSessionContext } from '~/composables/auth/useSessionContext';
import { confirmClientSignedOut } from '~/composables/auth/confirmClientSignedOut';
import { waitForClerk } from '../lib/wait-for-clerk.client';

export default defineNuxtPlugin(async () => {
    if (import.meta.server) return;
    const runtimeConfig = useRuntimeConfig();
    if (!runtimeConfig.public.ssrAuthEnabled) return;
    if (runtimeConfig.public.authProvider && runtimeConfig.public.authProvider !== 'clerk') return;

    const { refresh, data } = useSessionContext({ autoLoad: false });
    const nuxtApp = useNuxtApp();
    const clerk = await waitForClerk();
    if (!clerk?.addListener) return;

    let observedSessionId: string | null | undefined;
    let observedProviderUserId: string | null | undefined;
    let retainedProviderUserId: string | undefined;
    let retainedAccountId: string | undefined;
    let cleanup: Promise<void> | undefined;
    let generation = 0;
    const unsubscribe = clerk.addListener(async () => {
        // Clerk also notifies for resource and token updates. A stable session
        // is not an auth transition and must not consume the host's IP budget.
        const currentSession = clerk.session;
        const sessionId = currentSession?.id ?? null;
        const providerUserId = currentSession?.user?.id ?? null;
        const firstObservation = observedSessionId === undefined;
        if (sessionId === observedSessionId && providerUserId === observedProviderUserId) return;
        const hostSession = data.value?.session;
        if (hostSession?.authenticated) {
            retainedProviderUserId = hostSession.providerUserId;
            retainedAccountId = hostSession.user?.id;
        }
        observedSessionId = sessionId;
        observedProviderUserId = providerUserId;
        const observedGeneration = ++generation;
        const current = () => observedGeneration === generation
            && (clerk.session?.id ?? null) === sessionId
            && (clerk.session?.user?.id ?? null) === providerUserId;

        // A partially loaded SDK session is not evidence of an account change.
        if (currentSession && !providerUserId) return;
        if (firstObservation && (
            (!currentSession && !hostSession?.authenticated)
            || (providerUserId && hostSession?.authenticated &&
                hostSession.providerUserId === providerUserId)
        )) return;

        // Validate first. Only tear down the previous account when the host
        // is about to publish the same identity that Clerk reported.
        const validate = () => refresh({
            async shouldCommit({ session }) {
                if (!current()) return false;
                if (!currentSession) return !session?.authenticated;
                if (!session?.authenticated || session.providerUserId !== providerUserId) return false;
                const sameOwner = retainedAccountId && session.user?.id
                    ? retainedAccountId === session.user.id
                    : retainedProviderUserId === providerUserId;
                if (!sameOwner && (retainedProviderUserId || retainedAccountId || hostSession?.authenticated)) {
                    cleanup ??= logoutCleanup(nuxtApp as unknown as Parameters<typeof logoutCleanup>[0], {
                        workspaceAccountId: retainedAccountId,
                    }).finally(() => { cleanup = undefined; });
                }
                if (cleanup) await cleanup;
                return current();
            },
        });
        try {
            await validate();
        } catch (error) {
            const status = (error as { statusCode?: number } | null)?.statusCode;
            // Retry a transient failure once, but never retry a client error
            // (especially 429) or resurrect a superseded identity.
            if (status && status < 500 && status !== 408) return;
            await new Promise((resolve) => setTimeout(resolve, 2_500));
            if (!current()) return;
            try {
                await validate();
            } catch (retryError) {
                console.warn('[clerk-session-bridge] Could not refresh workspace session', retryError);
                return;
            }
        }
        if (currentSession || clerk.session || generation !== observedGeneration) return;

        // Require sustained signed-out confirmation to ignore HMR flickers.
        if (!(await confirmClientSignedOut())) return;
        if (clerk.session || generation !== observedGeneration || data.value?.session?.authenticated) return;

        await logoutCleanup(nuxtApp as unknown as Parameters<typeof logoutCleanup>[0]);
        if (current()) {
            retainedProviderUserId = undefined;
            retainedAccountId = undefined;
        }
    });

    if (import.meta.hot) {
        import.meta.hot.dispose(() => {
            ++generation;
            unsubscribe();
        });
    }
});
