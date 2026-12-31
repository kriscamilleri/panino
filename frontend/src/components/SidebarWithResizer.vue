<template>
    <!-- Only render if the documents sidebar is toggled on -->
    <template v-if="ui.showDocuments">
        <div
            ref="sidebarRef"
            :style="{ flex: `${renderedWidth} 1 0%`, minWidth: '0px' }"
            class="min-w-0 workspace-chrome bg-gray-100 border-r overflow-hidden relative"
            data-testid="sidebar-container"
        >
            <div class="h-full overflow-y-auto p-4 pb-12">
                <Documents />
            </div>
            <!-- Collapse button sticky to bottom -->
            <div class="sticky bottom-0 left-0 right-0 bg-gray-100 p-2 flex justify-end">
                <button
                    @click="ui.toggleDocuments()"
                    class="px-3 py-2 hover:bg-gray-200 flex items-center gap-2 rounded"
                    title="Collapse Documents"
                    data-testid="collapse-documents-button"
                >
                    <PanelLeftClose class="w-4 h-4" />
                </button>
            </div>
        </div>

        <!-- Resizer handle -->
        <div
            v-if="showResizer"
            role="separator"
            aria-orientation="vertical"
            tabindex="0"
            aria-label="Resize Documents pane"
            :aria-valuenow="Math.round(renderedWidth)"
            aria-valuemin="10"
            aria-valuemax="85"
            class="w-1 shrink-0 cursor-col-resize bg-gray-200 hover:bg-gray-400 active:bg-gray-500 focus-visible:outline-none focus-visible:bg-gray-500"
            @mousedown="startResize($event)"
            @keydown="onResizerKeydown"
            data-testid="sidebar-resizer"
        ></div>
    </template>
</template>

<script setup>
import { computed, ref, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { useUiStore } from '@/store/uiStore'
import { useLayoutStore } from '@/store/layoutStore'
import { useDocStore } from '@/store/docStore'
import { RESIZER_WIDTH_PX } from '@/utils/workspaceLayouts'
import Documents from '@/components/Documents.vue'
import { PanelLeftClose } from 'lucide-vue-next'
import { isSearchShortcut, useDesktopSearchState } from '@/composables/useDocumentSearch'

// Desktop only: phones show PhoneHome instead of the sidebar.
const ui = useUiStore()
const layoutStore = useLayoutStore()
const docStore = useDocStore()
const route = useRoute()

const sidebarRef = ref(null)
const isResizing = ref(false)
let startX = 0
let startWidthPx = 0
let didCollapseDuringDrag = false

const isDocumentOpen = computed(() => Boolean(route.params.fileId || docStore.selectedFileId))
const renderedWidth = computed(() => layoutStore.renderedDocumentsWidth(isDocumentOpen.value))
const showResizer = computed(() => ui.showEditor || ui.showPreview)

function measureWorkspaceWidthPx() {
    const main = document.querySelector('[data-testid="homepage-main-content"]')
    if (!main) return 1280
    const visibleResizers = 1 + (isDocumentOpen.value && ui.showEditor && ui.showPreview ? 1 : 0)
    return Math.max(1, main.clientWidth - visibleResizers * RESIZER_WIDTH_PX)
}

function startResize(event) {
    isResizing.value = true
    didCollapseDuringDrag = false
    startX = event.pageX
    startWidthPx = sidebarRef.value?.getBoundingClientRect?.().width ?? 300

    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', stopResize)
    document.body.style.userSelect = 'none'
}

function handleMouseMove(event) {
    if (!isResizing.value) return
    const diff = event.pageX - startX
    const pointerWidthPx = startWidthPx + diff
    const workspaceWidthPx = measureWorkspaceWidthPx()

    const res = layoutStore.dragSidebar(workspaceWidthPx, pointerWidthPx, { commit: false })
    if (res.collapsed) {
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
    layoutStore.nudgeSidebar(delta, measureWorkspaceWidthPx())
}

// Ctrl+Shift+F / Cmd+Shift+F opens the search panel, showing the sidebar first
// if it is collapsed. Listened for while capturing, so the editor's own key
// handling cannot swallow it.
const desktopSearch = useDesktopSearchState()
function onSearchShortcut(event) {
    if (!isSearchShortcut(event)) return
    event.preventDefault()
    if (!ui.showDocuments) ui.toggleDocuments()
    desktopSearch.openSearch()
}
onMounted(() => window.addEventListener('keydown', onSearchShortcut, true))

onUnmounted(() => {
    // Clean up any event listeners if user leaves the page mid-resize
    document.removeEventListener('mousemove', handleMouseMove)
    document.removeEventListener('mouseup', stopResize)
    window.removeEventListener('keydown', onSearchShortcut, true)
})
</script>
