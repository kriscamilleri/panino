<template>
    <span ref="wrapperRef" class="inline-flex">
        <BaseButton
            type="button"
            :title="buttonTitle"
            :aria-label="buttonTitle"
            aria-haspopup="menu"
            :aria-expanded="open"
            data-testid="submenu-view-layout"
            @click="toggle"
        >
            <LayoutPanelLeft class="w-4 h-4 shrink-0" />
            <span class="button-text max-w-[10rem] truncate">{{ layoutStore.activeLayoutName }}</span>
            <ChevronDown
                v-if="!ui.viewMenuCollapsed"
                class="w-3.5 h-3.5 shrink-0"
            />
        </BaseButton>
    </span>

    <Teleport to="body">
        <div
            v-if="open"
            ref="menuRef"
            class="pn-layout-menu"
            role="menu"
            aria-label="Workspace layouts"
            :style="menuStyle"
            data-testid="layout-menu"
            @keydown="onMenuKeydown"
        >
            <div class="pn-layout-section-label">Built-in</div>
            <button
                v-for="layout in BUILTIN_LAYOUTS"
                :key="layout.id"
                type="button"
                role="menuitemradio"
                :aria-checked="layoutStore.activeLayoutId === layout.id"
                :aria-label="formatLayoutAriaLabel(layout.name, layout.panes)"
                :data-testid="`layout-menu-item-${layout.id}`"
                class="pn-layout-menu-item"
                @click="selectLayout(layout.id)"
            >
                <span class="pn-layout-check" aria-hidden="true">
                    <Check
                        v-if="layoutStore.activeLayoutId === layout.id"
                        class="w-4 h-4"
                    />
                </span>
                <span class="pn-layout-name">{{ layout.name }}</span>
                <span class="pn-layout-dims pn-meta tabular-nums">{{ formatLayoutDimensions(layout.panes) }}</span>
            </button>

            <template v-if="savedLayouts.length > 0">
                <div class="pn-layout-divider" role="separator" />
                <div class="pn-layout-section-label">Saved</div>
                <div
                    v-for="layout in savedLayouts"
                    :key="layout.id"
                    class="pn-layout-saved-row"
                >
                    <button
                        type="button"
                        role="menuitemradio"
                        :aria-checked="layoutStore.activeLayoutId === layout.id"
                        :aria-label="formatLayoutAriaLabel(layout.name, layout.panes)"
                        :data-testid="`layout-menu-item-${layout.id}`"
                        class="pn-layout-menu-item pn-layout-saved-trigger"
                        @click="selectLayout(layout.id)"
                    >
                        <span class="pn-layout-check" aria-hidden="true">
                            <Check
                                v-if="layoutStore.activeLayoutId === layout.id"
                                class="w-4 h-4"
                            />
                        </span>
                        <span class="pn-layout-name">{{ layout.name }}</span>
                        <span class="pn-layout-dims pn-meta tabular-nums">{{ formatLayoutDimensions(layout.panes) }}</span>
                    </button>
                    <button
                        type="button"
                        class="pn-layout-delete-btn"
                        :title="`Delete layout ${layout.name}`"
                        :aria-label="`Delete layout ${layout.name}`"
                        :data-testid="`layout-menu-delete-${layout.id}`"
                        @click.stop="confirmDelete(layout)"
                    >
                        <Trash2 class="w-3.5 h-3.5" />
                    </button>
                </div>
            </template>

            <div class="pn-layout-divider" role="separator" />
            <button
                type="button"
                role="menuitem"
                class="pn-layout-menu-item pn-layout-save-item"
                :disabled="!layoutStore.canSaveLayout"
                :title="saveDisabledReason"
                data-testid="layout-menu-save-current"
                @click="openSaveModal"
            >
                <span class="pn-layout-check" aria-hidden="true">
                    <Plus class="w-4 h-4" />
                </span>
                <span class="pn-layout-name">Save current layout…</span>
            </button>
        </div>
    </Teleport>

    <PromptModal
        :show="showSaveModal"
        title="Save layout"
        label="Layout name"
        placeholder="e.g. Review"
        confirm-label="Save"
        v-model="saveName"
        input-id="workspace-layout-name-input"
        input-testid="layout-save-modal-input"
        confirm-testid="layout-save-modal-confirm"
        cancel-testid="layout-save-modal-cancel"
        @confirm="handleSaveConfirm"
        @cancel="closeSaveModal"
    />
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Check, ChevronDown, LayoutPanelLeft, Plus, Trash2 } from 'lucide-vue-next'
import BaseButton from '@/components/BaseButton.vue'
import PromptModal from '@/components/PromptModal.vue'
import { useLayoutStore } from '@/store/layoutStore'
import { useUiStore } from '@/store/uiStore'
import {
    BUILTIN_LAYOUTS,
    MAX_CUSTOM_LAYOUTS,
    formatLayoutAriaLabel,
    formatLayoutDimensions,
    sortCustomLayouts,
} from '@/utils/workspaceLayouts'

const ui = useUiStore()
const layoutStore = useLayoutStore()

const open = ref(false)
const wrapperRef = ref(null)
const menuRef = ref(null)
const menuStyle = ref({})
const showSaveModal = ref(false)
const saveName = ref('')

const savedLayouts = computed(() => sortCustomLayouts(layoutStore.customLayouts))
const buttonTitle = computed(() => `Layout: ${layoutStore.activeLayoutName}`)
const saveDisabledReason = computed(() => {
    if (layoutStore.isEmptyWorkspace) return 'Show at least one pane to save a layout'
    if (layoutStore.customLayouts.length >= MAX_CUSTOM_LAYOUTS) {
        return `Maximum of ${MAX_CUSTOM_LAYOUTS} saved layouts reached`
    }
    return ''
})

function getTriggerEl() {
    return wrapperRef.value?.querySelector('button') ?? wrapperRef.value ?? null
}

function place() {
    const rect = getTriggerEl()?.getBoundingClientRect?.()
    if (!rect) return
    const menuWidth = 280
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth - 8))
    menuStyle.value = { top: `${rect.bottom + 4}px`, left: `${left}px` }
}

function focusableMenuItems() {
    return [...(menuRef.value?.querySelectorAll('[role="menuitemradio"], [role="menuitem"]:not(:disabled)') ?? [])]
}

function toggle() {
    if (open.value) {
        open.value = false
        return
    }
    place()
    open.value = true
    nextTick(() => focusableMenuItems()[0]?.focus())
}

function selectLayout(id) {
    layoutStore.applyLayout(id)
    open.value = false
    getTriggerEl()?.focus?.()
}

function openSaveModal() {
    if (!layoutStore.canSaveLayout) return
    open.value = false
    saveName.value = ''
    showSaveModal.value = true
}

function closeSaveModal() {
    showSaveModal.value = false
    saveName.value = ''
}

async function handleSaveConfirm() {
    const result = await layoutStore.saveCurrentLayout(saveName.value)
    if (!result.ok) {
        ui.addToast(result.error || 'Could not save layout.', 'warning')
        return
    }
    ui.addToast(`Saved layout "${result.layout.name}".`, 'success')
    closeSaveModal()
}

async function confirmDelete(layout) {
    if (!window.confirm(`Delete layout "${layout.name}"?`)) return
    const result = await layoutStore.deleteCustomLayout(layout.id)
    if (result.ok) {
        ui.addToast(`Deleted layout "${layout.name}".`, 'info')
    }
}

function onMenuKeydown(event) {
    const items = focusableMenuItems()
    if (items.length === 0) return
    const index = items.indexOf(document.activeElement)

    if (event.key === 'Escape') {
        event.preventDefault()
        open.value = false
        getTriggerEl()?.focus?.()
    } else if (event.key === 'ArrowDown') {
        event.preventDefault()
        items[(index + 1) % items.length]?.focus()
    } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        items[(index - 1 + items.length) % items.length]?.focus()
    } else if (event.key === 'Home') {
        event.preventDefault()
        items[0]?.focus()
    } else if (event.key === 'End') {
        event.preventDefault()
        items[items.length - 1]?.focus()
    }
}

function onPointerDown(event) {
    const triggerEl = getTriggerEl()
    if (menuRef.value?.contains(event.target) || triggerEl?.contains?.(event.target)) return
    open.value = false
}

function onViewportChange() {
    if (!open.value) return
    place()
}

watch(open, (isOpen) => {
    if (isOpen) {
        document.addEventListener('mousedown', onPointerDown, true)
        window.addEventListener('resize', onViewportChange)
        window.addEventListener('scroll', onViewportChange, true)
    } else {
        document.removeEventListener('mousedown', onPointerDown, true)
        window.removeEventListener('resize', onViewportChange)
        window.removeEventListener('scroll', onViewportChange, true)
    }
})

watch(() => ui.showViewMenu, (visible) => {
    if (!visible) open.value = false
})

onBeforeUnmount(() => {
    document.removeEventListener('mousedown', onPointerDown, true)
    window.removeEventListener('resize', onViewportChange)
    window.removeEventListener('scroll', onViewportChange, true)
})
</script>

<style>
.pn-layout-menu {
    position: fixed;
    z-index: 60;
    display: flex;
    flex-direction: column;
    min-width: 17.5rem;
    max-width: 22rem;
    padding: 0.35rem 0;
    border: 1px solid #e5e7eb;
    border-radius: 0.5rem;
    background: #ffffff;
    box-shadow: 0 10px 25px rgba(0, 0, 0, 0.15);
}

.pn-layout-section-label {
    padding: 0.25rem 0.75rem;
    font-size: 0.6875rem;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: #6b7280;
}

.pn-layout-divider {
    height: 1px;
    margin: 0.3rem 0;
    background: #e5e7eb;
}

.pn-layout-saved-row {
    display: flex;
    align-items: center;
}

.pn-layout-menu-item {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    width: 100%;
    padding: 0.45rem 0.75rem;
    border: 0;
    background: transparent;
    color: #111827;
    font-size: 0.875rem;
    text-align: left;
    cursor: pointer;
}

.pn-layout-saved-trigger {
    flex: 1;
    min-width: 0;
    padding-right: 0.25rem;
}

.pn-layout-menu-item:hover:not(:disabled),
.pn-layout-menu-item:focus:not(:disabled) {
    background: #f3f4f6;
    outline: none;
}

.pn-layout-menu-item:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}

.pn-layout-check {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1rem;
    height: 1rem;
    flex-shrink: 0;
    color: #1f2937;
}

.pn-layout-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.pn-layout-dims {
    flex-shrink: 0;
    margin-left: 0.75rem;
    font-size: 0.75rem;
    color: #6b7280;
}

.pn-layout-delete-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    margin-right: 0.4rem;
    padding: 0.3rem;
    border: 0;
    border-radius: 0.375rem;
    background: transparent;
    color: #6b7280;
    cursor: pointer;
}

.pn-layout-delete-btn:hover,
.pn-layout-delete-btn:focus {
    background: #fef2f2;
    color: #dc2626;
    outline: none;
}

html[data-theme='dark'] .pn-layout-menu {
    border-color: #343434;
    background: #2c2c2c;
}

html[data-theme='dark'] .pn-layout-section-label,
html[data-theme='dark'] .pn-layout-dims {
    color: #9ca3af;
}

html[data-theme='dark'] .pn-layout-divider {
    background: #343434;
}

html[data-theme='dark'] .pn-layout-menu-item {
    color: #e5e7eb;
}

html[data-theme='dark'] .pn-layout-check {
    color: #f3f4f6;
}

html[data-theme='dark'] .pn-layout-menu-item:hover:not(:disabled),
html[data-theme='dark'] .pn-layout-menu-item:focus:not(:disabled) {
    background: #373737;
}

html[data-theme='dark'] .pn-layout-delete-btn {
    color: #9ca3af;
}

html[data-theme='dark'] .pn-layout-delete-btn:hover,
html[data-theme='dark'] .pn-layout-delete-btn:focus {
    background: rgba(220, 38, 38, 0.16);
    color: #f87171;
}
</style>
