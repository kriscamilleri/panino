<template>
    <PhoneShell>
        <div
            class="ph-settings"
            data-testid="phone-settings"
        >
            <header class="ph-settings-top">
                <button
                    type="button"
                    class="ph-icon-btn"
                    aria-label="Back"
                    data-testid="phone-settings-back"
                    @click="goBack"
                >
                    <ArrowLeft
                        class="h-6 w-6"
                        aria-hidden="true"
                    />
                </button>
                <h1 class="ph-display">Settings</h1>
            </header>

            <main class="ph-settings-scroll">
                <section
                    class="ph-settings-group"
                    aria-labelledby="ph-settings-account"
                >
                    <h2
                        id="ph-settings-account"
                        class="ph-section-label"
                    >Account</h2>
                    <div class="ph-card">
                        <div class="ph-settings-account">
                            <UserAvatar
                                :user="authStore.user || {}"
                                size="md"
                            />
                            <div class="ph-settings-account-text">
                                <p class="ph-settings-strong">{{ authStore.user?.name || 'Signed in' }}</p>
                                <p class="ph-muted">{{ authStore.user?.email }}</p>
                            </div>
                        </div>
                        <button
                            type="button"
                            class="ph-row"
                            data-testid="phone-settings-account-details"
                            @click="router.push({ name: 'settings-account' })"
                        >
                            <UserCog
                                class="h-5 w-5"
                                aria-hidden="true"
                            />
                            <span class="ph-settings-grow">Account details and password</span>
                            <ChevronRight
                                class="h-5 w-5"
                                aria-hidden="true"
                            />
                        </button>
                        <button
                            type="button"
                            class="ph-row"
                            :disabled="signingOutOthers || !syncStore.isOnline"
                            data-testid="phone-settings-sign-out-others"
                            @click="signOutOtherDevices"
                        >
                            <MonitorSmartphone
                                class="h-5 w-5"
                                aria-hidden="true"
                            />
                            <span class="ph-settings-grow">{{ signingOutOthers ? 'Signing out other devices…' : 'Sign out other devices' }}</span>
                        </button>
                        <button
                            type="button"
                            class="ph-row ph-row-danger"
                            data-testid="phone-settings-sign-out"
                            @click="signOut"
                        >
                            <LogOut
                                class="h-5 w-5"
                                aria-hidden="true"
                            />
                            Sign out
                        </button>
                    </div>
                </section>

                <section
                    class="ph-settings-group"
                    aria-labelledby="ph-settings-sync"
                >
                    <h2
                        id="ph-settings-sync"
                        class="ph-section-label"
                    >Sync</h2>
                    <div class="ph-card">
                        <div class="ph-settings-line">
                            <span
                                class="ph-sync-dot"
                                :data-state="sync.state"
                                aria-hidden="true"
                            ></span>
                            <div class="ph-settings-grow">
                                <p data-testid="phone-settings-sync-state">{{ sync.label }}</p>
                                <p
                                    v-if="sync.error"
                                    class="ph-muted"
                                >{{ sync.error }}</p>
                            </div>
                            <button
                                type="button"
                                class="ph-btn"
                                :disabled="!syncStore.isOnline || !syncStore.syncEnabled || syncStore.isSyncing"
                                data-testid="phone-settings-sync-now"
                                @click="syncNow"
                            >Sync now</button>
                        </div>
                        <div class="ph-settings-line">
                            <p
                                id="ph-settings-sync-switch"
                                class="ph-settings-grow"
                            >Sync this device</p>
                            <button
                                type="button"
                                role="switch"
                                class="ph-switch"
                                :aria-checked="syncStore.syncEnabled"
                                aria-labelledby="ph-settings-sync-switch"
                                data-testid="phone-settings-sync-switch"
                                @click="toggleSync"
                            ><span aria-hidden="true"></span></button>
                        </div>
                    </div>
                </section>

                <section
                    class="ph-settings-group"
                    aria-labelledby="ph-settings-notes"
                >
                    <h2
                        id="ph-settings-notes"
                        class="ph-section-label"
                    >Notes</h2>
                    <div class="ph-card ph-settings-choices">
                        <p class="ph-settings-strong">Home layout</p>
                        <SegmentedControl
                            :model-value="ui.homeLayout"
                            label="Home layout"
                            testid-prefix="phone-settings-layout"
                            :options="LAYOUT_OPTIONS"
                            @update:model-value="ui.setHomeLayout"
                        />
                        <p class="ph-settings-strong">Open notes in</p>
                        <SegmentedControl
                            :model-value="ui.openNotesIn"
                            label="Open notes in"
                            testid-prefix="phone-settings-open"
                            :options="OPEN_OPTIONS"
                            @update:model-value="ui.setOpenNotesIn"
                        />
                        <SortControls />
                    </div>
                </section>

                <section
                    class="ph-settings-group"
                    aria-labelledby="ph-settings-writing"
                >
                    <h2
                        id="ph-settings-writing"
                        class="ph-section-label"
                    >Writing</h2>
                    <PhoneTypewriterSettings />
                </section>

                <section
                    class="ph-settings-group"
                    aria-labelledby="ph-settings-appearance"
                >
                    <h2
                        id="ph-settings-appearance"
                        class="ph-section-label"
                    >Appearance</h2>
                    <div class="ph-card ph-settings-choices">
                        <SegmentedControl
                            :model-value="themeStore.preference"
                            label="Appearance"
                            testid-prefix="phone-settings-appearance"
                            :options="APPEARANCE_OPTIONS"
                            @update:model-value="themeStore.setPreference"
                        />
                    </div>
                </section>

                <section
                    class="ph-settings-group"
                    aria-labelledby="ph-settings-tools"
                >
                    <h2
                        id="ph-settings-tools"
                        class="ph-section-label"
                    >Tools</h2>
                    <div class="ph-card">
                        <button
                            v-for="tool in tools"
                            :key="tool.key"
                            type="button"
                            class="ph-row"
                            :disabled="tool.disabled"
                            :data-testid="`phone-settings-tool-${tool.key}`"
                            @click="tool.run"
                        >
                            <component
                                :is="tool.icon"
                                class="h-5 w-5"
                                aria-hidden="true"
                            />
                            <span class="ph-settings-grow">{{ tool.label }}</span>
                        </button>
                    </div>
                </section>

                <section
                    v-if="addonsStore.addons.length"
                    class="ph-settings-group"
                    aria-labelledby="ph-settings-addons"
                    data-testid="phone-settings-addons"
                >
                    <h2
                        id="ph-settings-addons"
                        class="ph-section-label"
                    >Add-ons</h2>
                    <div class="ph-card">
                        <template
                            v-for="addon in addonsStore.addons"
                            :key="addon.id"
                        >
                            <div class="ph-settings-line">
                                <div class="ph-settings-grow">
                                    <p
                                        :id="`ph-settings-addon-${addon.id}`"
                                        class="ph-settings-strong"
                                    >{{ addon.name }}</p>
                                    <p class="ph-muted">{{ addon.description }}</p>
                                </div>
                                <button
                                    type="button"
                                    role="switch"
                                    class="ph-switch"
                                    :aria-checked="addon.enabled"
                                    :aria-labelledby="`ph-settings-addon-${addon.id}`"
                                    :disabled="addonsStore.isSwitching(addon.id)"
                                    :data-testid="`phone-settings-addon-${addon.id}`"
                                    @click="toggleAddon(addon)"
                                ><span aria-hidden="true"></span></button>
                            </div>
                            <div
                                v-if="confirmingAddon === addon.id"
                                class="ph-settings-confirm"
                                :data-testid="`phone-settings-addon-${addon.id}-confirm`"
                            >
                                <p class="ph-muted">Turn off {{ addon.name }}? Your connection and what you sent are kept. Syncs pause until you turn it back on.</p>
                                <div class="ph-settings-confirm-actions">
                                    <button
                                        type="button"
                                        class="ph-btn ph-btn-danger"
                                        :data-testid="`phone-settings-addon-${addon.id}-turn-off`"
                                        @click="turnOffAddon(addon)"
                                    >Turn off</button>
                                    <button
                                        type="button"
                                        class="ph-btn"
                                        @click="confirmingAddon = null"
                                    >Keep on</button>
                                </div>
                            </div>
                            <AddonCard
                                v-else-if="addon.enabled"
                                :addon-id="addon.id"
                                point="settingsCard"
                                layout="phone"
                            />
                        </template>
                        <p
                            v-if="addonsStore.error"
                            class="ph-muted ph-settings-hint"
                            role="alert"
                            data-testid="phone-settings-addons-error"
                        >{{ addonsStore.error }}</p>
                    </div>
                </section>

                <section
                    class="ph-settings-group"
                    aria-labelledby="ph-settings-app"
                >
                    <h2
                        id="ph-settings-app"
                        class="ph-section-label"
                    >App</h2>
                    <div class="ph-card">
                        <button
                            v-if="!installed"
                            type="button"
                            class="ph-row"
                            :disabled="!canPrompt && !manualOnly"
                            data-testid="phone-settings-install"
                            @click="installApp"
                        >
                            <MonitorSmartphone
                                class="h-5 w-5"
                                aria-hidden="true"
                            />
                            <span class="ph-settings-grow">Add Panino to Home Screen</span>
                        </button>
                        <p
                            v-if="showManualInstall"
                            class="ph-muted ph-settings-hint"
                            data-testid="phone-settings-install-hint"
                        >In Safari, tap Share, then “Add to Home Screen”.</p>
                        <p
                            v-else-if="!installed && !canPrompt && !manualOnly"
                            class="ph-muted ph-settings-hint"
                        >Use your browser's menu to install Panino.</p>
                        <p
                            v-if="installed"
                            class="ph-settings-line"
                        >Installed on this device</p>
                        <a
                            class="ph-row"
                            href="https://github.com/kriscamilleri/pn-markdown-notes"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            <Info
                                class="h-5 w-5"
                                aria-hidden="true"
                            />
                            <span class="ph-settings-grow">About Panino</span>
                            <span class="ph-muted">{{ appVersion }}</span>
                        </a>
                    </div>
                </section>
            </main>

            <ImportModal
                :show="ui.showImportModal"
                @close="ui.closeImportModal()"
                @import-success="handleImportSuccess"
            />
            <ExportModal
                :show="ui.showExportModal"
                @close="ui.closeExportModal()"
            />
            <VariablesModal
                :show="ui.showVariablesModal"
                @close="ui.closeVariablesModal()"
            />
            <TagManagerModal />
        </div>
    </PhoneShell>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
    ArrowLeft, ChevronRight, LogOut, UserCog, Image, FileText, Users, Upload, Download,
    Braces, MonitorSmartphone, Info, Monitor, Sun, Moon,
} from 'lucide-vue-next'
import PhoneShell from '@/components/phone/PhoneShell.vue'
import SegmentedControl from '@/components/phone/SegmentedControl.vue'
import SortControls from '@/components/phone/SortControls.vue'
import PhoneTypewriterSettings from '@/components/phone/PhoneTypewriterSettings.vue'
import UserAvatar from '@/components/UserAvatar.vue'
import ImportModal from '@/components/ImportModal.vue'
import ExportModal from '@/components/ExportModal.vue'
import VariablesModal from '@/components/VariablesModal.vue'
import TagManagerModal from '@/components/tags/TagManagerModal.vue'
import { useTagStore } from '@/store/tagStore'
import { Tags } from 'lucide-vue-next'
import AddonCard from '@/components/addons/AddonCard.vue'
import { useAddonReturn } from '@/composables/useAddonReturn'
import { useAuthStore } from '@/store/authStore'
import { useDocStore } from '@/store/docStore'
import { useAddonsStore } from '@/store/addonsStore'
import { useSyncStore } from '@/store/syncStore'
import { useThemeStore } from '@/store/themeStore'
import { useUiStore } from '@/store/uiStore'
import { usePhoneStatus } from '@/composables/usePhoneStatus'
import { usePwaInstall } from '@/composables/usePwaInstall'
import { useSyncToggle } from '@/composables/useSyncToggle'

const LAYOUT_OPTIONS = [
    { value: 'grid', label: 'Grid' },
    { value: 'list', label: 'List' },
]
const OPEN_OPTIONS = [
    { value: 'auto', label: 'Automatic' },
    { value: 'preview', label: 'Preview' },
    { value: 'write', label: 'Edit' },
]
const APPEARANCE_OPTIONS = [
    { value: 'system', label: 'System', icon: Monitor },
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'dark', label: 'Dark', icon: Moon },
]

const router = useRouter()
useAddonReturn()
const authStore = useAuthStore()
const docStore = useDocStore()
const syncStore = useSyncStore()
const themeStore = useThemeStore()
const ui = useUiStore()
const { sync, syncNow } = usePhoneStatus()
const { toggleSync } = useSyncToggle()
const { canPrompt, installed, manualOnly, install } = usePwaInstall()

const appVersion = import.meta.env.VITE_APP_VERSION || 'dev'
const showManualInstall = ref(false)
const signingOutOthers = ref(false)
const addonsStore = useAddonsStore()
const confirmingAddon = ref(null)

const tools = computed(() => [
    { key: 'images', label: 'Images', icon: Image, disabled: !syncStore.isOnline, run: () => router.push('/images') },
    { key: 'templates', label: 'Templates', icon: FileText, run: () => router.push('/templates') },
    ...(syncStore.sharedSpacesAvailable
        ? [{ key: 'spaces', label: 'Shared spaces', icon: Users, run: () => router.push('/spaces') }]
        : []),
    { key: 'variables', label: 'Variables', icon: Braces, run: () => ui.openVariablesModal() },
    { key: 'tags', label: 'Tags', icon: Tags, run: () => useTagStore().openManager() },
    { key: 'import', label: 'Import', icon: Upload, run: () => ui.openImportModal() },
    { key: 'export', label: 'Export all', icon: Download, run: () => ui.openExportModal() },
])

onMounted(() => { void addonsStore.fetchAddons({ force: true }) })

function toggleAddon(addon) {
    if (addon.enabled) {
        confirmingAddon.value = confirmingAddon.value === addon.id ? null : addon.id
        return
    }
    void addonsStore.setEnabled(addon.id, true).then((ok) => {
        if (ok) ui.addToast(`${addon.name} is on.`, 'success')
    })
}

async function turnOffAddon(addon) {
    confirmingAddon.value = null
    if (await addonsStore.setEnabled(addon.id, false)) ui.addToast(`${addon.name} is off. Your connection is kept.`, 'info')
}

function goBack() {
    if (window.history.state?.back) router.back()
    else router.replace({ name: 'home' })
}

async function signOutOtherDevices() {
    if (signingOutOthers.value) return
    signingOutOthers.value = true
    try {
        const result = await authStore.logoutOtherDevices()
        const count = Number(result?.revokedCount || 0)
        if (count > 0) {
            ui.addToast(`Signed out of ${count} other ${count === 1 ? 'device' : 'devices'}.`, 'success', 4000)
        } else {
            ui.addToast('No other active devices to sign out.', 'info', 4000)
        }
    } catch (error) {
        ui.addToast(error.message || 'Could not sign out other devices.', 'error', 5000)
    } finally {
        signingOutOthers.value = false
    }
}

async function signOut() {
    try {
        await authStore.logout()
        router.push('/login')
    } catch (error) {
        console.error('[PhoneSettings] Sign out failed:', error)
        ui.addToast('Signing out failed. Try again.', 'error')
    }
}

async function installApp() {
    if (manualOnly.value) {
        showManualInstall.value = true
        return
    }
    await install()
}

function handleImportSuccess() {
    ui.addToast('Data imported successfully!', 'success')
    docStore.loadInitialData()
}
</script>

<style scoped>
.ph-settings {
    display: flex;
    flex-direction: column;
    height: 100%;
    background: var(--ph-canvas);
}

.ph-settings-top {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: calc(8px + env(safe-area-inset-top)) 8px 4px;
    flex-shrink: 0;
}

.ph-settings-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 4px 16px 40px;
}

.ph-settings-group {
    margin-top: 18px;
}

.ph-settings-group .ph-section-label {
    padding: 0 4px 8px;
}

.ph-settings-group .ph-card {
    overflow: hidden;
}

.ph-settings-group .ph-card > * + * {
    border-top: 1px solid var(--ph-line);
}

.ph-settings-account,
.ph-settings-line {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 20px;
    font-size: 15px;
}

.ph-settings-account-text {
    min-width: 0;
}

.ph-settings-account-text .ph-muted,
.ph-settings-line .ph-muted {
    font-size: 13px;
    overflow-wrap: anywhere;
}

.ph-settings-strong {
    font-weight: 600;
}

.ph-settings-confirm {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 20px;
    font-size: 15px;
}

.ph-settings-confirm-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}

.ph-settings-grow {
    flex: 1;
    min-width: 0;
}

.ph-settings-choices {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 16px;
}

.ph-settings-group .ph-settings-choices > * + * {
    border-top: 0;
}

.ph-settings-hint {
    padding: 8px 20px 12px;
    font-size: 13px;
}

a.ph-row {
    text-decoration: none;
}

</style>
