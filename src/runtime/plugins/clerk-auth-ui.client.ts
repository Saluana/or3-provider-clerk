import { defineNuxtPlugin, useNuxtApp, useRuntimeConfig } from '#imports';
import { useClerk } from '@clerk/vue';
import { finishAppSignIn } from '../lib/finish-app-sign-in.client';

type AuthUiRegistryInput = {
    id: string;
    component: unknown;
    openSignIn?: () => void;
    finishAppSignIn?: (ticket: string) => Promise<void>;
};

type AuthUiRegistryBridge = {
    $registerAuthUiAdapter?: (input: AuthUiRegistryInput) => void;
    $registerLockPageAdapter?: (input: AuthUiRegistryInput) => void;
};

type AuthUiRegistryGlobalState = typeof globalThis & {
    __or3AuthUiAdapterQueue__?: AuthUiRegistryInput[];
    __or3LockPageAdapterQueue__?: AuthUiRegistryInput[];
};

const CLERK_PROVIDER_ID = 'clerk';

function tryRegisterAuthUiAdapter(input: AuthUiRegistryInput): boolean {
    const nuxtApp = useNuxtApp() as AuthUiRegistryBridge;
    if (typeof nuxtApp.$registerAuthUiAdapter !== 'function') {
        return false;
    }

    nuxtApp.$registerAuthUiAdapter(input);
    return true;
}

function enqueueAuthUiAdapter(payload: AuthUiRegistryInput): void {
    const globalState = globalThis as AuthUiRegistryGlobalState;
    if (!Array.isArray(globalState.__or3AuthUiAdapterQueue__)) {
        globalState.__or3AuthUiAdapterQueue__ = [];
    }
    globalState.__or3AuthUiAdapterQueue__.push(payload);
    if (typeof window !== 'undefined') {
        window.dispatchEvent(
            new CustomEvent<AuthUiRegistryInput>('or3:auth-ui-adapter-register', {
                detail: payload,
            })
        );
    }
}

function tryRegisterLockPageAdapter(component: unknown): boolean {
    const nuxtApp = useNuxtApp() as AuthUiRegistryBridge;
    if (typeof nuxtApp.$registerLockPageAdapter !== 'function') {
        return false;
    }

    nuxtApp.$registerLockPageAdapter({
        id: CLERK_PROVIDER_ID,
        component,
    });
    return true;
}

function enqueueLockPageAdapter(component: unknown): void {
    const payload: AuthUiRegistryInput = {
        id: CLERK_PROVIDER_ID,
        component,
    };
    const globalState = globalThis as AuthUiRegistryGlobalState;
    if (!Array.isArray(globalState.__or3LockPageAdapterQueue__)) {
        globalState.__or3LockPageAdapterQueue__ = [];
    }
    globalState.__or3LockPageAdapterQueue__.push(payload);
    if (typeof window !== 'undefined') {
        window.dispatchEvent(
            new CustomEvent<AuthUiRegistryInput>('or3:lock-page-adapter-register', {
                detail: payload,
            })
        );
    }
}

export default defineNuxtPlugin(async () => {
    if (import.meta.server) return;

    const runtimeConfig = useRuntimeConfig();
    if (!runtimeConfig.public?.ssrAuthEnabled) return;

    const publicProviderId = runtimeConfig.public?.authProvider;
    if (publicProviderId && publicProviderId !== CLERK_PROVIDER_ID) {
        return;
    }

    const clerk = useClerk();
    const componentModule = (await import('../components/SidebarAuthButtonClerk.client.vue')) as {
        default?: unknown;
    };

    if (!componentModule.default) {
        return;
    }

    const openSignIn = () => { clerk.value?.openSignIn(); };
    const adapter: AuthUiRegistryInput = {
        id: CLERK_PROVIDER_ID,
        component: componentModule.default,
        openSignIn,
        finishAppSignIn,
    };
    if (!tryRegisterAuthUiAdapter(adapter)) enqueueAuthUiAdapter(adapter);

    const lockPageModule = (await import('../components/ClerkLockPage.client.vue')) as {
        default?: unknown;
    };

    if (!lockPageModule.default) {
        return;
    }

    if (!tryRegisterLockPageAdapter(lockPageModule.default)) {
        enqueueLockPageAdapter(lockPageModule.default);
    }
});
