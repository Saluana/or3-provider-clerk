<template>
    <div class="space-y-3">
        <Show when="signed-out">
            <SignInButton mode="modal">
                <UButton
                    block
                    size="xl"
                    color="primary"
                    :icon="loginIcon"
                    class="theme-shadow"
                >
                    Sign in
                </UButton>
            </SignInButton>
        </Show>

        <Show when="signed-in">
            <UButton
                block
                size="xl"
                color="neutral"
                variant="outline"
                :to="'/'"
            >
                Continue
            </UButton>
        </Show>

        <p class="text-sm text-[var(--md-on-surface-variant)] text-center">
            Sign in with your configured identity provider to continue.
        </p>
    </div>
</template>

<script setup lang="ts">
import { SignInButton, Show } from '@clerk/vue';

const loginIcon = 'i-lucide-log-in';
</script>