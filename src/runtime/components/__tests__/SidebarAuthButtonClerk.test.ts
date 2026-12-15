import { afterEach, expect, it, vi } from 'vitest';
import { createApp, nextTick } from 'vue';
import SidebarAuthButton from '../SidebarAuthButtonClerk.client.vue';

const clerk = vi.hoisted(() => ({
    signedIn: true,
    session: { id: 'session-test' },
    signOut: vi.fn(),
    openUserProfile: vi.fn(),
}));
vi.mock('@clerk/vue', () => ({
    useClerk: () => ({ value: clerk }),
    Show: {
        props: ['when'],
        setup: () => ({ state: clerk.signedIn ? 'signed-in' : 'signed-out' }),
        template: '<slot v-if="when === state" />',
    },
    UserButton: { template: '<button>Avatar</button>' },
    SignInButton: { template: '<slot />' },
}));

let app: ReturnType<typeof createApp>;
function mount(layout: string) {
    const root = document.createElement('div');
    app = createApp(SidebarAuthButton);
    app.provide('or3:auth-ui-layout', layout);
    app.component('UIcon', { template: '<i />' });
    app.mount(root);
    return root;
}

afterEach(() => {
    app.unmount();
    clerk.signedIn = true;
    vi.clearAllMocks();
});

it('separates profile and sign-out in More and supports retry', async () => {
    const root = mount('more-sheet');
    const [account, logout] = root.querySelectorAll('button');
    expect(logout.textContent).toBe('Sign out');
    account.click();
    expect(clerk.openUserProfile).toHaveBeenCalledOnce();
    expect(clerk.signOut).not.toHaveBeenCalled();
    clerk.signOut.mockRejectedValueOnce(new Error('offline'));
    logout.click();
    logout.click();
    await vi.waitFor(() => expect(root.querySelector('[role=alert]')).toBeTruthy());
    expect(clerk.signOut).toHaveBeenCalledOnce();
    expect(clerk.signOut).toHaveBeenCalledWith({ sessionId: 'session-test' });
    logout.click();
    await nextTick();
    expect(clerk.signOut).toHaveBeenCalledTimes(2);
    expect(root.querySelector('[role=alert]')).toBeNull();
});

it('keeps the desktop account menu', () => {
    expect(mount('rail').textContent).toBe('Avatar');
});

it('only offers sign-in when signed out of the mobile app', () => {
    clerk.signedIn = false;
    const root = mount('more-sheet');
    expect(root.querySelectorAll('button')).toHaveLength(1);
    expect(root.querySelector('button')?.getAttribute('aria-label')).toBe('Sign In');
});
