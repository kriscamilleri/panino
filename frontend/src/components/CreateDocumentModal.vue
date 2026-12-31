<template>
    <BaseModal
        :show="show"
        title="New Document"
        subtitle="Choose a name and optional template"
        size="sm"
        data-testid="documents-create-modal"
        close-testid="documents-create-modal-close"
        @close="emit('cancel')"
    >
        <div class="space-y-4">
            <div>
                <label
                    class="pn-label"
                    for="create-document-name-input"
                >Document name</label>
                <input
                    id="create-document-name-input"
                    ref="inputRef"
                    v-model="documentName"
                    type="text"
                    class="pn-input"
                    :placeholder="selectedTemplate ? 'Optional — uses template title' : 'Untitled (optional)'"
                    data-testid="documents-create-modal-input"
                    @keyup.enter="handleSubmit"
                />
            </div>

            <div>
                <label
                    class="pn-label"
                    for="create-document-template-select"
                >Template</label>
                <select
                    id="create-document-template-select"
                    v-model="selectedTemplateId"
                    class="pn-input"
                    data-testid="documents-create-modal-template-select"
                >
                    <option value="__blank__">Blank document</option>
                    <option
                        v-for="tpl in templates"
                        :key="tpl.id"
                        :value="tpl.id"
                    >{{ tpl.name }}</option>
                </select>
            </div>

            <div
                v-if="variableLabels.length > 0"
                class="space-y-3 rounded-md border border-gray-200 bg-gray-50 p-3"
                data-testid="documents-create-modal-variables"
            >
                <p class="pn-meta">Template placeholders</p>
                <div
                    v-for="label in variableLabels"
                    :key="label"
                >
                    <label
                        class="pn-label"
                        :for="`create-document-var-${label}`"
                    >{{ label }}</label>
                    <input
                        :id="`create-document-var-${label}`"
                        v-model="variableValues[label]"
                        type="text"
                        class="pn-input"
                        :placeholder="label"
                        :data-testid="`create-document-var-${label}`"
                        @keyup.enter="handleSubmit"
                    />
                </div>
            </div>

            <p
                v-if="errorMessage"
                class="text-sm text-red-600"
                role="alert"
            >{{ errorMessage }}</p>
        </div>

        <template #footer>
            <BaseButton
                variant="secondary"
                size="md"
                data-testid="documents-create-modal-cancel"
                @click="emit('cancel')"
            >
                Cancel
            </BaseButton>
            <BaseButton
                variant="primary"
                size="md"
                :disabled="creating"
                data-testid="documents-create-modal-confirm"
                @click="handleSubmit"
            >
                Create Document
            </BaseButton>
        </template>
    </BaseModal>
</template>

<script setup>
import { computed, nextTick, reactive, ref, watch } from 'vue';
import BaseModal from '@/components/BaseModal.vue';
import BaseButton from '@/components/BaseButton.vue';
import { useTemplateStore } from '@/store/templateStore';
import { useStructureStore } from '@/store/structureStore';
import { useSyncStore } from '@/store/syncStore';
import { useStylePresetStore } from '@/store/stylePresetStore';
import { setFrontMatterValues } from '@/utils/frontMatter';
import {
    extractInputLabels,
    resolveTemplateTitle,
    resolveTemplateVariables,
} from '@/utils/templateVariables';

const props = defineProps({
    show: { type: Boolean, default: true },
    currentFolderId: { type: String, default: null },
    databaseKey: { type: String, required: true },
});

const emit = defineEmits(['cancel', 'created']);

const templateStore = useTemplateStore();
const structureStore = useStructureStore();
const syncStore = useSyncStore();
const stylePresetStore = useStylePresetStore();

const inputRef = ref(null);
const documentName = ref('');
const selectedTemplateId = ref('__blank__');
const variableValues = reactive({});
const creating = ref(false);
const errorMessage = ref('');

const templates = computed(() => templateStore.templates || []);
const selectedTemplate = computed(() => (
    selectedTemplateId.value === '__blank__'
        ? null
        : templates.value.find((tpl) => tpl.id === selectedTemplateId.value) || null
));
const variableLabels = computed(() => (
    selectedTemplate.value
        ? extractInputLabels(selectedTemplate.value.content, selectedTemplate.value.titlePattern || '')
        : []
));

watch(
    () => [props.show, props.databaseKey],
    async ([visible, dbKey]) => {
        if (!visible) return;
        documentName.value = '';
        selectedTemplateId.value = '__blank__';
        errorMessage.value = '';
        creating.value = false;
        clearVariables();
        if (dbKey && typeof templateStore.loadTemplates === 'function') {
            void templateStore.loadTemplates(dbKey);
        }
        await nextTick();
        inputRef.value?.focus();
    },
    { immediate: true },
);

watch(variableLabels, (labels) => {
    for (const key of Object.keys(variableValues)) {
        if (!labels.includes(key)) delete variableValues[key];
    }
    for (const label of labels) {
        if (!(label in variableValues)) variableValues[label] = '';
    }
});

function clearVariables() {
    for (const key of Object.keys(variableValues)) {
        delete variableValues[key];
    }
}

async function folderExists(targetId) {
    const rows = await syncStore.repository(props.databaseKey).execute(
        'SELECT COUNT(*) AS count FROM folders WHERE id = ?',
        [targetId],
    );
    return (rows?.[0]?.count ?? 0) > 0;
}

async function resolveTargetFolder(tpl) {
    if (tpl?.defaultFolderId) {
        const exists = await folderExists(tpl.defaultFolderId);
        if (exists) return tpl.defaultFolderId;
    }
    return props.currentFolderId === props.databaseKey ? null : props.currentFolderId;
}

async function templateStyleFrontMatter(templateId) {
    try {
        await stylePresetStore.loadLibrary(props.databaseKey);
        return stylePresetStore.templateFrontMatter(props.databaseKey, templateId);
    } catch (err) {
        console.warn('[CreateDocumentModal] Failed to read template styles', err);
        return {};
    }
}

async function handleSubmit() {
    if (creating.value) return;
    creating.value = true;
    errorMessage.value = '';
    try {
        const typedTitle = documentName.value.trim();
        const tpl = selectedTemplate.value;

        if (!tpl) {
            const title = typedTitle || 'Untitled';
            const folderId = props.currentFolderId === props.databaseKey ? null : props.currentFolderId;
            const result = await structureStore.createFile(props.databaseKey, title, folderId);
            await structureStore.loadRootItems();
            emit('created', result);
            return;
        }

        const inputValues = { ...variableValues };
        const noteTitle = typedTitle || resolveTemplateTitle(tpl, inputValues);
        const resolvedContent = setFrontMatterValues(
            resolveTemplateVariables(tpl.content, inputValues),
            await templateStyleFrontMatter(tpl.id),
        );
        const folderId = await resolveTargetFolder(tpl);
        const result = await structureStore.createFile(props.databaseKey, noteTitle, folderId);
        await syncStore.repository(props.databaseKey).transaction(async (repo) => {
            const now = new Date().toISOString();
            await repo.exec(
                'UPDATE notes SET content = ?, updated_at = ? WHERE id = ?',
                [resolvedContent, now, result.id],
            );
        });
        await structureStore.loadRootItems();
        emit('created', result);
    } catch (err) {
        console.error('[CreateDocumentModal] Failed to create Document:', err);
        errorMessage.value = err?.message || 'Failed to create Document.';
        creating.value = false;
    }
}
</script>
