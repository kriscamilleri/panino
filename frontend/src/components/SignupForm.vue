<template>
    <AuthForm :config="signupConfig" />
</template>

<script setup>
import AuthForm from './AuthForm.vue';
import { useAuthStore } from '@/store/authStore';
import { fetchWithAuth } from '@/utils/authFetch';
import { useRoute, useRouter } from 'vue-router';

const API_SERVICE_URL = import.meta.env.PROD
    ? '/api'
    : (import.meta.env.VITE_API_SERVICE_URL || 'http://localhost:8000');

const DESKTOP_PORT_PATTERN = /^\d+$/;
const PKCE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43,128}$/;

function parseDesktopHandoffParams(query) {
    if (!query || typeof query !== 'object') return null;
    const rawPort = typeof query.desktopPort === 'string' ? query.desktopPort.trim() : '';
    const rawChallenge = typeof query.challenge === 'string' ? query.challenge.trim() : '';
    const rawState = typeof query.state === 'string' ? query.state : '';

    if (!DESKTOP_PORT_PATTERN.test(rawPort)) return null;
    const port = Number.parseInt(rawPort, 10);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
    if (!PKCE_CHALLENGE_PATTERN.test(rawChallenge)) return null;
    if (rawState.trim().length < 1 || rawState.length > 256) return null;

    return { port, challenge: rawChallenge, state: rawState };
}

const authStore = useAuthStore();
const route = useRoute();
const router = useRouter();

const signupConfig = {
    type: 'signup',
    title: 'Sign Up',
    fields: [
        { name: 'name', label: 'Full Name', type: 'text', required: true },
        { name: 'email', label: 'Email Address', type: 'email', required: true },
        { name: 'password', label: 'Password', type: 'password', required: true, minLength: 6 },
        { name: 'confirmPassword', label: 'Confirm Password', type: 'password', required: true, matches: 'password' }
    ],
    submitText: 'Create account',
    loadingText: 'Creating account...',
    submitAction: async (formData, turnstileToken) => {
        // Signup directly establishes the persistent session.
        await authStore.signup(formData.name, formData.email, formData.password, turnstileToken || '');

        const desktopParams = parseDesktopHandoffParams(route.query);
        if (desktopParams) {
            const response = await fetchWithAuth(authStore, `${API_SERVICE_URL}/auth/desktop-handoff`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    codeChallenge: desktopParams.challenge,
                    state: desktopParams.state,
                }),
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok || !data?.handle) {
                throw new Error(data?.error || 'Could not hand off sign-up to Panino Desktop.');
            }
            const callbackUrl = `http://127.0.0.1:${desktopParams.port}/auth/callback?handle=${encodeURIComponent(data.handle)}&state=${encodeURIComponent(desktopParams.state)}`;
            window.location.assign(callbackUrl);
            return;
        }

        router.push({ name: 'loading', params: { timestamp: Date.now() } });
    },
    showPasswordRequirements: true,
    showTurnstile: !!import.meta.env.VITE_TURNSTILE_SITE_KEY,
    link: { to: '/login', text: 'Already have an account? Sign in' }
};
</script>
