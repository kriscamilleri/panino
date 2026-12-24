<template>
    <AccountLayout title="Account Settings">
        <div class="mb-6 border-b border-gray-200 pb-6">
            <h2 class="pn-title-modal mb-4">Profile Information</h2>
            <div v-if="loadingProfile">Loading...</div>
            <div v-else-if="user" class="space-y-4 text-sm">
                <div>
                    <strong class="block text-gray-800">Name</strong>
                    <span class="text-gray-600">{{ user.name }}</span>
                </div>
                <div>
                    <strong class="block text-gray-800">Email</strong>
                    <span class="text-gray-600">{{ user.email }}</span>
                </div>
                <div>
                    <strong class="block text-gray-800">User ID</strong>
                    <code class="rounded-md bg-gray-100 p-1 text-xs text-gray-700">{{ user.id }}</code>
                </div>
                <div>
                    <strong class="block text-gray-800">Member since</strong>
                    <span class="text-gray-600">{{ new Date(user.created_at).toLocaleDateString() }}</span>
                </div>
                <div>
                    <strong class="block text-gray-800">Database size</strong>
                    <span class="text-gray-600">{{ formatBytes(user.database_size_bytes) }}</span>
                </div>
            </div>
            <div v-else class="text-gray-500">
                Could not load profile information.
            </div>
        </div>

        <div>
            <h2 class="pn-title-modal">Change Password</h2>
            <ChangePasswordForm />
        </div>

        <div class="mt-8 border-t border-gray-200 pt-6">
            <h2 class="pn-title-modal mb-2">Sessions</h2>
            <p class="text-sm text-gray-600 mb-3">
                Sign out of Panino on every other browser and device while staying signed in here.
            </p>
            <BaseButton
                variant="secondary"
                size="md"
                :disabled="signingOutOthers || !syncStore.isOnline"
                data-testid="settings-sign-out-others-button"
                @click="signOutOtherDevices"
            >
                <LogOut class="w-4 h-4" />
                <span>{{ signingOutOthers ? 'Signing out...' : 'Sign out other devices' }}</span>
            </BaseButton>
        </div>

        <div class="mt-8 border-t border-gray-200 pt-6">
            <h2 class="pn-title-modal mb-3">Tools</h2>
            <div class="flex flex-wrap items-center gap-3">
                <BaseButton variant="secondary" size="md" @click="goToImages" data-testid="settings-images-button">
                    <Image class="w-4 h-4" />
                    <span>Manage Images</span>
                </BaseButton>
                <BaseButton variant="secondary" size="md" @click="goToTemplates" data-testid="settings-templates-button">
                    <FileText class="w-4 h-4" />
                    <span>Manage Templates</span>
                </BaseButton>
                <BaseButton
                    v-if="syncStore.sharedSpacesAvailable"
                    variant="secondary"
                    size="md"
                    @click="goToSpaces"
                    data-testid="settings-spaces-button"
                >
                    <Users class="w-4 h-4" />
                    <span>Manage Spaces</span>
                </BaseButton>
            </div>
        </div>

        <AddonsSection />
    </AccountLayout>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { storeToRefs } from 'pinia';
import { useAuthStore } from '@/store/authStore';
import { useSyncStore } from '@/store/syncStore';
import { useUiStore } from '@/store/uiStore';
import AccountLayout from '@/components/AccountLayout.vue';
import ChangePasswordForm from '@/components/ChangePasswordForm.vue';
import BaseButton from '@/components/BaseButton.vue';
import AddonsSection from '@/components/AddonsSection.vue';
import { useAddonReturn } from '@/composables/useAddonReturn';
import { useAddonsStore } from '@/store/addonsStore';
import { Image, FileText, Users, LogOut } from 'lucide-vue-next';

const authStore = useAuthStore();
const syncStore = useSyncStore();
const uiStore = useUiStore();
const addonsStore = useAddonsStore();
const router = useRouter();
useAddonReturn();
const { user } = storeToRefs(authStore);
const loadingProfile = ref(true);
const signingOutOthers = ref(false);

async function signOutOtherDevices() {
    if (signingOutOthers.value) return;
    signingOutOthers.value = true;
    try {
        const result = await authStore.logoutOtherDevices();
        const count = Number(result?.revokedCount || 0);
        if (count > 0) {
            uiStore.addToast(
                `Signed out of ${count} other ${count === 1 ? 'device' : 'devices'}.`,
                'success',
                4000,
            );
        } else {
            uiStore.addToast('No other active devices to sign out.', 'info', 4000);
        }
    } catch (error) {
        uiStore.addToast(error.message || 'Could not sign out other devices.', 'error', 5000);
    } finally {
        signingOutOthers.value = false;
    }
}

function goToImages() {
    router.push('/images');
}

function goToTemplates() {
    router.push('/templates');
}

function goToSpaces() {
    router.push('/spaces');
}

function formatBytes(value) {
    const bytes = Number(value);
    if (!Number.isFinite(bytes) || bytes < 0) {
        return 'Unknown';
    }
    if (bytes < 1024) {
        return `${bytes} B`;
    }

    const units = ['KB', 'MB', 'GB', 'TB'];
    let unitIndex = -1;
    let formattedValue = bytes;

    do {
        formattedValue /= 1024;
        unitIndex += 1;
    } while (formattedValue >= 1024 && unitIndex < units.length - 1);

    return `${formattedValue.toFixed(formattedValue >= 10 || unitIndex === 0 ? 1 : 2)} ${units[unitIndex]}`;
}

onMounted(async () => {
    void addonsStore.fetchAddons({ force: true });
    try {
        // fetchMe might not be called before, so ensure it is.
        if (!user.value || !user.value.created_at) {
            await authStore.fetchMe();
        }
    } catch (error) {
        console.error('Failed to fetch profile', error);
    } finally {
        loadingProfile.value = false;
    }
});
</script>
