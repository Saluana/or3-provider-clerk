import { beforeEach, describe, expect, it, vi } from 'vitest';

const transitionOrder: string[] = [];
const logoutCleanup = vi.fn(async () => {
    transitionOrder.push('cleanup');
});
vi.mock('~/utils/logout-cleanup', () => ({
    logoutCleanup,
}));

const confirmClientSignedOut = vi.fn(async () => false);
vi.mock('~/composables/auth/confirmClientSignedOut', () => ({
    confirmClientSignedOut,
}));

const sessionState = { value: { session: { authenticated: true } as any } };
const refresh = vi.fn(async (options?: { shouldCommit?: (payload: typeof sessionState.value) => Promise<boolean> }) => {
    const user = (clerkClient.session as { user?: { id: string } } | null)?.user;
    const payload = { session: user ? { authenticated: true, providerUserId: user.id } : null };
    if (options?.shouldCommit && !await options.shouldCommit(payload)) return;
    transitionOrder.push('commit');
    sessionState.value.session = payload.session;
    return sessionState.value;
});
vi.mock('~/composables/auth/useSessionContext', () => ({
    useSessionContext: () => ({
        data: sessionState,
        refresh,
    }),
}));

let clerkListener: (() => void) | null = null;
const clerkClient = {
    loaded: true,
    session: null as unknown,
    addListener: (cb: () => void) => {
        clerkListener = cb;
        return () => {
            clerkListener = null;
        };
    },
};

vi.mock('../../lib/wait-for-clerk.client', () => ({
    waitForClerk: vi.fn(async () => clerkClient),
}));

describe('session logout bridge', () => {
    beforeEach(() => {
        vi.resetModules();
        logoutCleanup.mockClear();
        confirmClientSignedOut.mockReset().mockResolvedValue(false);
        refresh.mockClear();
        transitionOrder.length = 0;
        sessionState.value.session = { authenticated: true, providerUserId: 'user-1', user: { id: 'account-1' } };
        clerkClient.session = { id: 'sess-1', user: { id: 'user-1' } };
        clerkListener = null;
        (globalThis as typeof globalThis & { Clerk?: unknown }).Clerk = clerkClient;
        (globalThis as typeof globalThis & { defineNuxtPlugin?: unknown }).defineNuxtPlugin =
            (plugin: () => unknown) => plugin();
        (globalThis as typeof globalThis & { useRuntimeConfig?: unknown }).useRuntimeConfig =
            () => ({
                public: { ssrAuthEnabled: true, authProvider: 'clerk' },
            });
        (globalThis as typeof globalThis & { useNuxtApp?: unknown }).useNuxtApp = () => ({
            $syncEngine: { stop: vi.fn() },
        });
    });

    it('clears workspace DBs when Clerk reports sign-out and confirmation succeeds', async () => {
        clerkClient.session = null;
        confirmClientSignedOut.mockResolvedValue(true);
        await import('../../plugins/session-logout-bridge.client');
        expect(typeof clerkListener).toBe('function');
        await clerkListener?.();
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(confirmClientSignedOut).toHaveBeenCalledTimes(1);
        expect(logoutCleanup).toHaveBeenCalledTimes(1);
    });

    it('ignores SDK notifications for the same active provider session', async () => {
        await import('../../plugins/session-logout-bridge.client');
        await clerkListener?.();
        clerkClient.session = { id: 'sess-1', user: { id: 'user-1' } };
        await Promise.all([clerkListener?.(), clerkListener?.(), clerkListener?.()]);
        expect(refresh).not.toHaveBeenCalled();
        expect(logoutCleanup).not.toHaveBeenCalled();
    });

    it('refreshes a rotated session for the same provider user without tearing down local data', async () => {
        await import('../../plugins/session-logout-bridge.client');
        await clerkListener?.();
        clerkClient.session = { id: 'sess-2', user: { id: 'user-1' } };
        await Promise.all([clerkListener?.(), clerkListener?.(), clerkListener?.()]);
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(confirmClientSignedOut).not.toHaveBeenCalled();
        expect(logoutCleanup).not.toHaveBeenCalled();
    });

    it('waits for Clerk user details before deciding to clear local state', async () => {
        clerkClient.session = { id: 'sess-1' };
        await import('../../plugins/session-logout-bridge.client');
        await clerkListener?.();
        clerkClient.session = { id: 'sess-1', user: { id: 'user-1' } };
        await clerkListener?.();
        expect(logoutCleanup).not.toHaveBeenCalled();
    });

    it('does not erase data when the replacement session cannot be validated', async () => {
        await import('../../plugins/session-logout-bridge.client');
        await clerkListener?.();
        clerkClient.session = { id: 'sess-2', user: { id: 'user-2' } };
        refresh.mockRejectedValueOnce({ statusCode: 429 });
        await clerkListener?.();
        expect(logoutCleanup).not.toHaveBeenCalled();
    });

    it('clears local data before publishing a switched provider user', async () => {
        await import('../../plugins/session-logout-bridge.client');
        await clerkListener?.();
        clerkClient.session = { id: 'sess-2', user: { id: 'user-2' } };
        await Promise.all([clerkListener?.(), clerkListener?.(), clerkListener?.()]);
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(confirmClientSignedOut).not.toHaveBeenCalled();
        expect(logoutCleanup).toHaveBeenCalledTimes(1);
        expect(logoutCleanup).toHaveBeenCalledWith(expect.anything(), { workspaceAccountId: 'account-1' });
        expect(transitionOrder).toEqual(['cleanup', 'commit']);
    });

    it('preserves a matching OR3 account when the boot payload lacks the Clerk id', async () => {
        sessionState.value.session = { authenticated: true, user: { id: 'account-1' } };
        refresh.mockImplementationOnce(async (options) => {
            expect(await options?.shouldCommit?.({
                session: { authenticated: true, providerUserId: 'user-1', user: { id: 'account-1' } },
            })).toBe(true);
        });
        await import('../../plugins/session-logout-bridge.client');
        await clerkListener?.();
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(logoutCleanup).not.toHaveBeenCalled();
    });

    it('ignores a late validation after the original user returns', async () => {
        await import('../../plugins/session-logout-bridge.client');
        await clerkListener?.();
        const pending = Promise.withResolvers<void>();
        refresh.mockImplementationOnce(async (options) => {
            await pending.promise;
            expect(await options?.shouldCommit?.({
                session: { authenticated: true, providerUserId: 'user-2' },
            })).toBe(false);
        });
        clerkClient.session = { id: 'sess-2', user: { id: 'user-2' } };
        const late = clerkListener?.();
        clerkClient.session = { id: 'sess-3', user: { id: 'user-1' } };
        await clerkListener?.();
        pending.resolve();
        await late;
        expect(logoutCleanup).not.toHaveBeenCalled();
    });

    it('clears local data when the authenticated workspace owner is unknown', async () => {
        sessionState.value.session = { authenticated: true };
        clerkClient.session = { id: 'sess-2', user: { id: 'user-2' } };
        await import('../../plugins/session-logout-bridge.client');
        await clerkListener?.();
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(logoutCleanup).toHaveBeenCalledTimes(1);
        expect(transitionOrder).toEqual(['cleanup', 'commit']);
    });

    it('cannot bypass switched-user cleanup with a transient signed-out event', async () => {
        await import('../../plugins/session-logout-bridge.client');
        await clerkListener?.();
        clerkClient.session = null;
        const signedOut = clerkListener?.();
        clerkClient.session = { id: 'sess-2', user: { id: 'user-2' } };
        const switched = clerkListener?.();
        await Promise.all([signedOut, switched]);
        expect(refresh).toHaveBeenCalledTimes(2);
        expect(confirmClientSignedOut).not.toHaveBeenCalled();
        expect(logoutCleanup).toHaveBeenCalledTimes(1);
    });

    it('retries a rejected transition once without waiting for another Clerk event', async () => {
        vi.useFakeTimers();
        try {
            await import('../../plugins/session-logout-bridge.client');
            await clerkListener?.();
            clerkClient.session = { id: 'sess-2', user: { id: 'user-2' } };
            refresh.mockRejectedValueOnce(new Error('temporary transport failure'));
            const changed = clerkListener?.();
            await vi.advanceTimersByTimeAsync(3_000);
            await changed;
            expect(refresh).toHaveBeenCalledTimes(2);
            expect(logoutCleanup).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('does not clear workspace DBs when sign-out is not confirmed', async () => {
        clerkClient.session = null;
        confirmClientSignedOut.mockResolvedValue(false);
        await import('../../plugins/session-logout-bridge.client');
        await clerkListener?.();
        expect(confirmClientSignedOut).toHaveBeenCalledTimes(1);
        expect(logoutCleanup).toHaveBeenCalledTimes(0);
    });

    it.each([
        { ssrAuthEnabled: true, authProvider: 'basic-auth' },
        { ssrAuthEnabled: false, authProvider: 'clerk' },
    ])('does not subscribe to Clerk logout when inactive for %j', async (publicConfig) => {
        (globalThis as typeof globalThis & { useRuntimeConfig?: unknown }).useRuntimeConfig =
            () => ({ public: publicConfig });
        clerkClient.session = null;
        confirmClientSignedOut.mockResolvedValue(true);
        await import('../../plugins/session-logout-bridge.client');

        expect(clerkListener).toBeNull();
        expect(refresh).not.toHaveBeenCalled();
        expect(logoutCleanup).not.toHaveBeenCalled();
    });
});
