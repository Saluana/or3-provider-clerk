<template>
    <Show when="signed-in">
        <template v-if="isMoreSheetLayout">
            <button
                type="button"
                class="more-row"
                aria-label="Account"
                @click="openAccount"
            >
                <span
                    class="more-row-icon more-row-icon--admin"
                    aria-hidden="true"
                >
                    <UIcon name="lucide:user" />
                </span>
                <span class="more-row-copy">
                    <span class="more-row-label">Account</span>
                    <span class="more-row-desc">Manage your profile & settings</span>
                </span>
                <UIcon
                    name="lucide:chevron-right"
                    class="more-row-chevron"
                    aria-hidden="true"
                />
            </button>
            <button
                type="button"
                class="more-row"
                :disabled="signingOut"
                @click="signOut"
            >
                <span class="more-row-icon more-row-icon--admin" aria-hidden="true">
                    <UIcon name="lucide:log-out" />
                </span>
                <span class="more-row-copy">
                    <span class="more-row-label">{{ signingOut ? 'Signing out…' : 'Sign out' }}</span>
                    <span v-if="signOutFailed" role="alert" class="more-row-desc">
                        Couldn’t sign out. Please try again.
                    </span>
                </span>
            </button>
        </template>
        <div
            v-else
            class="h-[54px] w-[54px] flex items-center justify-center cursor-pointer rounded-[var(--md-border-radius)] hover:bg-[var(--md-surface-hover)]! transition-colors"
        >
            <UserButton
                :appearance="{
                    elements: {
                        avatarBox: 'w-[32px] h-[32px]',
                        userButtonTrigger: 'p-0 focus:shadow-none',
                    },
                }"
            />
        </div>
    </Show>

    <Show when="signed-out">
        <SignInButton mode="modal">
            <button
                v-if="isMoreSheetLayout"
                type="button"
                class="more-row"
                aria-label="Sign In"
            >
                <span
                    class="more-row-icon more-row-icon--admin"
                    aria-hidden="true"
                >
                    <UIcon name="lucide:log-in" />
                </span>
                <span class="more-row-copy">
                    <span class="more-row-label">Login</span>
                    <span class="more-row-desc">Manage your account</span>
                </span>
                <UIcon
                    name="lucide:chevron-right"
                    class="more-row-chevron"
                    aria-hidden="true"
                />
            </button>
            <UButton
                v-else
                type="button"
                block
                variant="ghost"
                color="neutral"
                aria-label="Sign In"
                class="theme-btn h-[48px] w-[48px] p-0! flex flex-col items-center justify-center gap-1 py-1.5 bg-transparent border-[length:var(--md-border-width)] border-[color:var(--md-primary)]/30 rounded-[var(--md-border-radius)] text-[var(--md-primary)] hover:bg-[var(--md-primary)]/15 active:bg-[var(--md-primary)]/25 transition-colors duration-150 shadow-none"
                :ui="{ base: 'justify-center shadow-none' }"
            >
                <template #default>
                    <span class="flex flex-col items-center gap-1 w-full">
                        <UIcon name="i-lucide-log-in" class="h-[18px] w-[18px]" />
                        <span class="text-[7px] uppercase tracking-wider whitespace-nowrap">
                            Login
                        </span>
                    </span>
                </template>
            </UButton>
        </SignInButton>
    </Show>
</template>

<script setup lang="ts">
import {
    SignInButton,
    Show,
    UserButton,
    useClerk,
} from '@clerk/vue';
import { computed, inject, ref, unref } from 'vue';

type AuthUiLayout = 'rail' | 'more-sheet';

const props = defineProps<{
    layout?: AuthUiLayout;
}>();

const injectedLayout = inject<AuthUiLayout | null>(
    'or3:auth-ui-layout',
    null
);
const isMoreSheetLayout = computed(
    () =>
        props.layout === 'more-sheet' ||
        (injectedLayout ? unref(injectedLayout) : 'rail') === 'more-sheet'
);

const clerk = useClerk();
const signingOut = ref(false);
const signOutFailed = ref(false);

async function signOut(): Promise<void> {
    if (signingOut.value) return;
    const client = clerk.value;
    const sessionId = client?.session?.id;
    if (!client || !sessionId) {
        signOutFailed.value = true;
        return;
    }
    signingOut.value = true;
    signOutFailed.value = false;
    try {
        // The existing session bridge handles confirmed sign-out and cleanup.
        await client.signOut({ sessionId });
    } catch {
        signOutFailed.value = true;
    } finally {
        signingOut.value = false;
    }
}

function openAccount(): void {
    clerk.value?.openUserProfile();
}
</script>
