<template>
    <div
        class="inline-qc"
        data-testid="inline-quick-capture"
    >
        <!-- Collapsed Google Keep bar -->
        <div
            v-if="!expanded"
            class="inline-qc-collapsed"
            data-testid="inline-capture-collapsed"
        >
            <button
                type="button"
                class="inline-qc-trigger"
                data-testid="inline-capture-open"
                @click="openCapture('note')"
            >
                Take a note…
            </button>
            <button
                type="button"
                class="inline-qc-icon-btn"
                title="New checklist"
                aria-label="New checklist"
                data-testid="inline-capture-checklist"
                @click="openCapture('checklist')"
            >
                <ListChecks
                    class="h-4 w-4"
                    aria-hidden="true"
                />
            </button>
        </div>

        <!-- Expanded Keep composer: body auto-focused, optional Title overrides auto filename -->
        <div
            v-else
            class="inline-qc-expanded"
            data-testid="inline-capture-expanded"
        >
            <label
                class="sr-only"
                for="inline-capture-title"
            >Document title</label>
            <input
                id="inline-capture-title"
                v-model="title"
                type="text"
                class="inline-qc-title"
                :placeholder="titlePlaceholder"
                autocomplete="off"
                maxlength="200"
                data-testid="inline-capture-title"
                @keydown.enter.prevent="focusBody"
                @keydown.esc.stop.prevent="finish"
            />

            <label
                class="sr-only"
                for="inline-capture-body"
            >Note</label>
            <textarea
                id="inline-capture-body"
                ref="bodyRef"
                v-model="body"
                rows="3"
                class="inline-qc-body"
                :placeholder="kind === 'checklist' ? 'List item' : 'Take a note…'"
                data-testid="inline-capture-body"
                @keydown.enter.exact="handleEnter"
                @keydown.ctrl.enter.prevent="finish"
                @keydown.meta.enter.prevent="finish"
                @keydown.esc.stop.prevent="finish"
            ></textarea>

            <div class="inline-qc-footer">
                <span
                    class="inline-qc-status"
                    aria-live="polite"
                    data-testid="inline-capture-status"
                >{{ statusText }}</span>

                <div class="inline-qc-actions">
                    <button
                        type="button"
                        class="inline-qc-ghost-btn"
                        data-testid="inline-capture-discard"
                        @click="discard"
                    >
                        Discard
                    </button>
                    <button
                        v-if="hasDraft"
                        type="button"
                        class="inline-qc-icon-btn"
                        title="Open in full editor"
                        aria-label="Open in full editor"
                        data-testid="inline-capture-open-editor"
                        @click="openInEditor"
                    >
                        <ExternalLink
                            class="h-3.5 w-3.5"
                            aria-hidden="true"
                        />
                    </button>
                    <BaseButton
                        variant="primary"
                        size="sm"
                        :disabled="finishing"
                        data-testid="inline-capture-done"
                        @click="finish"
                    >
                        Done
                    </BaseButton>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ExternalLink, ListChecks } from 'lucide-vue-next'
import BaseButton from '@/components/BaseButton.vue'
import { useDocStore } from '@/store/docStore'
import { useSyncStore } from '@/store/syncStore'
import { useUiStore } from '@/store/uiStore'
import { buildCaptureDocument } from '@/utils/markdownSnippet'
import { continueList } from '@/utils/markdownKeys'

const CHECKLIST_START = '- [ ] '
const SAVE_DELAY_MS = 450
const STATUS_LABELS = { idle: '', saving: 'Saving…', saved: 'Saved', error: 'Not saved' }

const props = defineProps({
    databaseKey: { type: String, required: true },
    folderId: { type: String, default: null },
})

const emit = defineEmits(['saved', 'open-doc'])

const docStore = useDocStore()
const syncStore = useSyncStore()
const ui = useUiStore()

const expanded = ref(false)
const kind = ref('note')
const title = ref('')
const body = ref('')
const bodyRef = ref(null)
const saveState = ref('idle')
const finishing = ref(false)

const draft = computed(() => buildCaptureDocument({ title: title.value, body: body.value }))
const hasDraft = computed(() => Boolean(draft.value))

const titlePlaceholder = computed(() => {
    const auto = buildCaptureDocument({ body: body.value })
    if (auto?.title) return `Title (auto: ${auto.title})`
    return 'Title (optional)'
})

const statusText = computed(() => {
    if (STATUS_LABELS[saveState.value]) return STATUS_LABELS[saveState.value]
    if (draft.value?.title) return draft.value.title
    return 'Auto-saves as you type'
})

function newSession() {
    return { saved: null, queue: Promise.resolve() }
}

let session = newSession()
let saveTimer = null

function openCapture(initialKind = 'note') {
    expanded.value = true
    kind.value = initialKind
    title.value = ''
    body.value = initialKind === 'checklist' ? CHECKLIST_START : ''
    saveState.value = 'idle'
    finishing.value = false
    session = newSession()
    nextTick(() => {
        const el = bodyRef.value
        if (!el) return
        el.focus()
        const pos = el.value.length
        el.setSelectionRange?.(pos, pos)
    })
}

function focusBody() {
    bodyRef.value?.focus()
}

function handleEnter(event) {
    const area = bodyRef.value
    if (!area) return
    const next = continueList(body.value, area.selectionStart, area.selectionEnd)
    if (!next) return
    event.preventDefault()
    body.value = next.value
    nextTick(() => {
        area.setSelectionRange?.(next.selectionStart, next.selectionEnd)
    })
}

function queueWrite() {
    clearTimeout(saveTimer)
    saveTimer = null
    const current = session
    const snapshot = {
        doc: draft.value,
        dbKey: props.databaseKey,
        folderId: props.folderId === props.databaseKey ? null : (props.folderId || null),
    }
    current.queue = current.queue.then(() => writeDraft(current, snapshot))
    return current.queue
}

async function writeDraft(current, { doc, dbKey, folderId }) {
    const live = current === session
    if (!doc) {
        if (live && !current.saved) saveState.value = 'idle'
        return
    }
    if (live) saveState.value = 'saving'
    try {
        if (!current.saved) {
            const created = await docStore.createFile(dbKey, doc.title, folderId)
            if (!created?.id) throw new Error('Failed to create quick note')
            const repo = syncStore.repository(dbKey)
            await repo.exec(
                'UPDATE notes SET content = ?, updated_at = ? WHERE id = ?',
                [doc.content, new Date().toISOString(), created.id],
            )
            current.saved = {
                id: created.id,
                dbKey: created.dbKey || dbKey,
                title: doc.title,
                content: doc.content,
            }
            if (typeof docStore.loadRootItems === 'function') {
                await docStore.loadRootItems()
            }
            emit('saved', current.saved)
        } else {
            const repo = syncStore.repository(current.saved.dbKey)
            const changedTitle = current.saved.title !== doc.title
            const changedContent = current.saved.content !== doc.content
            if (changedTitle || changedContent) {
                await repo.exec(
                    'UPDATE notes SET title = ?, content = ?, updated_at = ? WHERE id = ?',
                    [doc.title, doc.content, new Date().toISOString(), current.saved.id],
                )
                current.saved = { ...current.saved, title: doc.title, content: doc.content }
                if (typeof docStore.loadRootItems === 'function') {
                    await docStore.loadRootItems()
                }
                emit('saved', current.saved)
            }
        }
        if (live) saveState.value = 'saved'
    } catch (err) {
        console.error('[InlineQuickCapture] Save failed:', err)
        if (live) saveState.value = 'error'
    }
}

watch([title, body], () => {
    if (!expanded.value || finishing.value) return
    clearTimeout(saveTimer)
    if (!draft.value && !session.saved) {
        saveState.value = 'idle'
        return
    }
    saveState.value = 'saving'
    saveTimer = setTimeout(() => { void queueWrite() }, SAVE_DELAY_MS)
})

async function finish() {
    if (!expanded.value || finishing.value) return
    finishing.value = true
    try {
        await queueWrite()
        const saved = session.saved
        resetAndCollapse()
        if (saved) {
            ui.addToast(`Captured "${saved.title}"`, 'success')
        }
    } finally {
        finishing.value = false
    }
}

async function openInEditor() {
    if (!expanded.value || finishing.value) return
    finishing.value = true
    try {
        await queueWrite()
        const saved = session.saved
        resetAndCollapse()
        if (saved) {
            emit('open-doc', saved)
        }
    } finally {
        finishing.value = false
    }
}

async function discard() {
    clearTimeout(saveTimer)
    saveTimer = null
    const current = session
    resetAndCollapse()
    await current.queue
    if (current.saved) {
        try {
            const repo = syncStore.repository(current.saved.dbKey)
            await repo.exec('DELETE FROM notes WHERE id = ?', [current.saved.id])
            if (typeof docStore.loadRootItems === 'function') {
                await docStore.loadRootItems()
            }
            emit('saved', null)
        } catch (err) {
            console.error('[InlineQuickCapture] Failed to discard draft:', err)
        }
    }
}

function resetAndCollapse() {
    clearTimeout(saveTimer)
    saveTimer = null
    expanded.value = false
    title.value = ''
    body.value = ''
    saveState.value = 'idle'
    session = newSession()
}

onBeforeUnmount(() => {
    clearTimeout(saveTimer)
})
</script>

<style scoped>
.inline-qc {
    margin-bottom: 10px;
}

.inline-qc-collapsed {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px 6px 4px 12px;
    border-radius: 8px;
    border: 1px solid theme('colors.gray.200');
    background: theme('colors.white');
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
}

:global(html[data-theme='dark']) .inline-qc-collapsed,
:global(html[data-theme='dark']) .inline-qc-expanded {
    background: var(--pn-surface-elevated);
    border-color: var(--pn-border);
}

.inline-qc-trigger {
    flex: 1;
    min-width: 0;
    padding: 5px 0;
    text-align: left;
    font-size: 13px;
    color: theme('colors.gray.500');
    background: transparent;
    border: 0;
    cursor: text;
}

.inline-qc-trigger:hover {
    color: theme('colors.gray.700');
}

:global(html[data-theme='dark']) .inline-qc-trigger {
    color: var(--pn-text-muted);
}

.inline-qc-expanded {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px;
    border-radius: 8px;
    border: 1px solid theme('colors.gray.300');
    background: theme('colors.white');
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.07);
}

.inline-qc-title {
    width: 100%;
    padding: 4px 6px;
    font-size: 13px;
    font-weight: 600;
    color: theme('colors.gray.900');
    background: transparent;
    border: 0;
    border-bottom: 1px solid theme('colors.gray.100');
    outline: none;
}

.inline-qc-title::placeholder,
.inline-qc-body::placeholder {
    color: theme('colors.gray.400');
    font-weight: 400;
}

.inline-qc-body {
    width: 100%;
    padding: 4px 6px;
    font-size: 13px;
    line-height: 1.45;
    color: theme('colors.gray.800');
    background: transparent;
    border: 0;
    outline: none;
    resize: vertical;
    min-height: 72px;
}

:global(html[data-theme='dark']) .inline-qc-title {
    color: var(--pn-text);
    border-bottom-color: var(--pn-border);
}

:global(html[data-theme='dark']) .inline-qc-body {
    color: var(--pn-text);
}

.inline-qc-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding-top: 4px;
}

.inline-qc-status {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    color: theme('colors.gray.500');
}

.inline-qc-actions {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
}

.inline-qc-icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 5px;
    border-radius: 6px;
    color: theme('colors.gray.500');
    background: transparent;
    border: 0;
    cursor: pointer;
}

.inline-qc-icon-btn:hover {
    background: theme('colors.gray.100');
    color: theme('colors.gray.800');
}

.inline-qc-ghost-btn {
    padding: 4px 8px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 500;
    color: theme('colors.gray.600');
    background: transparent;
    border: 0;
    cursor: pointer;
}

.inline-qc-ghost-btn:hover {
    background: theme('colors.gray.100');
    color: theme('colors.gray.900');
}
</style>
