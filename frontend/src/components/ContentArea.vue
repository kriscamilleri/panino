<template>
    <div
        ref="containerRef"
        class="flex flex-1 min-w-0 overflow-hidden flex-row"
        data-testid="content-area-container"
    >
        <template v-if="docStore.selectedFolderId && !docStore.selectedFileId">
            <div
                class="flex-1 min-w-0 overflow-hidden"
                data-testid="content-area-folder-preview"
            >
                <FolderPreview
                    :folderId="docStore.selectedFolderId"
                    class="h-full overflow-y-auto"
                />
            </div>
        </template>

        <template v-else-if="!docStore.selectedFolderId && !docStore.selectedFileId">
            <div
                class="flex-1 min-w-0 overflow-hidden"
                data-testid="content-area-recent-docs"
            >
                <FolderPreview
                    folderId="__recent__"
                    class="h-full overflow-y-auto"
                />
            </div>
        </template>

        <template v-else>
            <!-- Desktop only: phones open a Document in PhoneEditor instead. -->
            <div class="flex flex-1 min-w-0 h-full overflow-hidden flex-row">
                <div class="flex flex-row flex-1 min-w-0 overflow-hidden">
                    <template v-if="ui.showEditor">
                        <div
                            ref="editorPaneRef"
                            :style="editorPaneStyle"
                            class="min-w-0 overflow-hidden order-1"
                            data-testid="content-area-editor-pane"
                        >
                            <div class="h-full overflow-y-auto p-0">
                                <Editor ref="editorRef" />
                            </div>
                        </div>

                        <div
                            v-if="ui.showPreview"
                            role="separator"
                            aria-orientation="vertical"
                            tabindex="0"
                            aria-label="Resize Editor and Preview panes"
                            :aria-valuenow="editorSharePct"
                            aria-valuemin="10"
                            aria-valuemax="90"
                            class="w-1 shrink-0 cursor-col-resize bg-gray-200 hover:bg-gray-400 active:bg-gray-500 focus-visible:outline-none focus-visible:bg-gray-500 order-1"
                            @mousedown="startEditorResize($event)"
                            @keydown="onResizerKeydown"
                            data-testid="content-area-editor-resizer"
                        ></div>
                    </template>

                    <div
                        v-if="ui.showPreview"
                        ref="previewPaneRef"
                        :style="previewPaneStyle"
                        class="min-w-0 overflow-hidden order-2"
                        data-testid="content-area-preview-pane"
                    >
                        <div class="h-full overflow-y-auto p-4">
                            <Preview ref="previewRef" />
                        </div>
                    </div>
                </div>
            </div>
        </template>
    </div>
</template>

<script setup>
import { computed, ref, onUnmounted, watch, nextTick, provide } from 'vue'
import { useRoute } from 'vue-router'
import { useDocStore } from '@/store/docStore'
import { useUiStore } from '@/store/uiStore'
import { useLayoutStore } from '@/store/layoutStore'
import { useEditorStore } from '@/store/editorStore'
import { useDraftStore } from '@/store/draftStore'
import { useGlobalVariablesStore } from '@/store/globalVariablesStore'
import { headingOffset } from '@/utils/editorLinks'
import { RESIZER_WIDTH_PX } from '@/utils/workspaceLayouts'
import FolderPreview from '@/components/FolderPreview.vue'
import Editor from '@/components/Editor.vue'
import Preview from '@/components/Preview.vue'

const docStore = useDocStore()
const ui = useUiStore()
const layoutStore = useLayoutStore()
const route = useRoute()
const editorStore = useEditorStore()
const draftStore = useDraftStore()
const globalVariablesStore = useGlobalVariablesStore()

const editorPaneStyle = computed(() => {
    if (!ui.showEditor) return {}
    if (!ui.showPreview) return { flex: '1 1 0%', minWidth: '0px' }
    return { flex: `${layoutStore.panes.editor.width} 1 0%`, minWidth: '0px' }
})

const previewPaneStyle = computed(() => {
    if (!ui.showPreview) return {}
    if (!ui.showEditor) return { flex: '1 1 0%', minWidth: '0px' }
    return { flex: `${layoutStore.panes.preview.width} 1 0%`, minWidth: '0px' }
})

const editorSharePct = computed(() => {
    const sum = layoutStore.panes.editor.width + layoutStore.panes.preview.width
    if (sum <= 0) return 50
    return Math.round((layoutStore.panes.editor.width / sum) * 100)
})

// Arriving at a heading with the Preview hidden: put the editor's caret on the
// heading's line instead (the Preview scrolls itself when it shows).
let arrivalHandled = ''
watch(
    () => [route.query.heading, docStore.selectedFileId, ui.showPreview, ui.showEditor],
    ([heading, fileId]) => {
        if (typeof heading !== 'string' || !heading || ui.showPreview || !ui.showEditor) return
        if (!fileId || fileId !== route.params.fileId) return
        const key = `${fileId}|${heading}`
        if (arrivalHandled === key) return
        arrivalHandled = key
        nextTick(() => {
            const text = draftStore.getDraft(fileId) ?? docStore.selectedFile?.content ?? ''
            const offset = headingOffset(text, heading, { globals: globalVariablesStore.globalsMap })
            if (offset === null) {
                ui.addToast('Heading not found', 'info')
                return
            }
            editorStore.transformText((state) => ({ value: state.value, selectionStart: offset, selectionEnd: offset }))
        })
    },
    { immediate: true },
)

// Editor/Preview resizing
const containerRef = ref(null)
const isResizing = ref(false)
let startX = 0
let startEditorPx = 0
let didCollapseDuringDrag = false
const editorRef = ref(null)

// Scroll sync
const editorPaneRef = ref(null)
const previewPaneRef = ref(null)
let isSyncingScroll = false

function getEditorScrollEl() {
    return editorPaneRef.value?.querySelector('.overflow-y-auto')
}

// Typewriter mode scrolls this element (Editor.vue, composables/useTypewriter.js).
provide('editorScrollContainer', getEditorScrollEl)

function getPreviewScrollEl() {
    return previewPaneRef.value?.querySelector('.overflow-y-auto')
}

function onEditorScroll() {
    if (!ui.scrollSync || isSyncingScroll) return
    const src = getEditorScrollEl()
    const dst = getPreviewScrollEl()
    if (!src || !dst) return
    const maxScroll = src.scrollHeight - src.clientHeight
    if (maxScroll <= 0) return
    const ratio = src.scrollTop / maxScroll
    isSyncingScroll = true
    dst.scrollTop = ratio * (dst.scrollHeight - dst.clientHeight)
    requestAnimationFrame(() => { isSyncingScroll = false })
}

function onPreviewScroll() {
    if (!ui.scrollSync || isSyncingScroll) return
    const src = getPreviewScrollEl()
    const dst = getEditorScrollEl()
    if (!src || !dst) return
    const maxScroll = src.scrollHeight - src.clientHeight
    if (maxScroll <= 0) return
    const ratio = src.scrollTop / maxScroll
    isSyncingScroll = true
    dst.scrollTop = ratio * (dst.scrollHeight - dst.clientHeight)
    requestAnimationFrame(() => { isSyncingScroll = false })
}

function attachScrollListeners() {
    detachScrollListeners()
    const editorEl = getEditorScrollEl()
    const previewEl = getPreviewScrollEl()
    if (editorEl) editorEl.addEventListener('scroll', onEditorScroll, { passive: true })
    if (previewEl) previewEl.addEventListener('scroll', onPreviewScroll, { passive: true })
}

function detachScrollListeners() {
    const editorEl = getEditorScrollEl()
    const previewEl = getPreviewScrollEl()
    if (editorEl) editorEl.removeEventListener('scroll', onEditorScroll)
    if (previewEl) previewEl.removeEventListener('scroll', onPreviewScroll)
}

// Re-attach listeners whenever scroll sync or pane visibility changes
watch(
    () => [ui.scrollSync, ui.showEditor, ui.showPreview],
    () => {
        nextTick(() => {
            if (ui.scrollSync && ui.showEditor && ui.showPreview) {
                attachScrollListeners()
            } else {
                detachScrollListeners()
            }
        })
    },
    { immediate: true }
)

function measureContentAreaWidthPx() {
    const el = containerRef.value || document.querySelector('[data-testid="content-area-container"]')
    if (!el) return 900
    return Math.max(1, el.clientWidth - RESIZER_WIDTH_PX)
}

function startEditorResize(event) {
    isResizing.value = true
    didCollapseDuringDrag = false
    startX = event.pageX
    startEditorPx = editorPaneRef.value?.getBoundingClientRect?.().width ?? 450

    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', stopResize)
    document.body.style.userSelect = 'none'
}

function handleMouseMove(event) {
    if (!isResizing.value) return
    const diff = event.pageX - startX
    const pointerEditorPx = startEditorPx + diff
    const contentAreaWidthPx = measureContentAreaWidthPx()

    const res = layoutStore.dragEditorPreview(contentAreaWidthPx, pointerEditorPx, { commit: false })
    if (res.collapsedPane) {
        didCollapseDuringDrag = true
        stopResize()
    }
}

function stopResize() {
    if (!isResizing.value) return
    isResizing.value = false
    document.removeEventListener('mousemove', handleMouseMove)
    document.removeEventListener('mouseup', stopResize)
    document.body.style.userSelect = ''
    if (!didCollapseDuringDrag) {
        layoutStore.persistLocal()
    }
}

function onResizerKeydown(event) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const step = event.shiftKey ? 5 : 2
    const delta = event.key === 'ArrowLeft' ? -step : step
    layoutStore.nudgeEditorPreview(delta, measureContentAreaWidthPx())
}

onUnmounted(() => {
    document.removeEventListener('mousemove', handleMouseMove)
    document.removeEventListener('mouseup', stopResize)
    detachScrollListeners()
})
</script>
