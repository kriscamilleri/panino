<template>
    <div class="min-h-screen bg-gray-50 flex flex-col">
        <nav class="bg-gray-100 border-b border-gray-200">
            <div class="px-4 py-2.5 flex items-center justify-between max-w-3xl mx-auto">
                <h1 class="pn-title-page">Terms of Service</h1>
                <div class="flex items-center gap-2">
                    <a
                        href="https://panino.sh/privacy"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="inline-flex items-center justify-center rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
                    >
                        Privacy Policy
                    </a>
                    <router-link
                        to="/login"
                        class="inline-flex items-center justify-center gap-2 rounded-md border border-gray-300 bg-white px-4 py-1.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
                    >
                        Back
                    </router-link>
                </div>
            </div>
        </nav>

        <main class="flex-1 overflow-y-auto px-6 py-8 max-w-3xl mx-auto w-full">
            <article class="legal-doc pn-panel p-6 sm:p-8 leading-relaxed" v-html="renderedHtml"></article>
        </main>
    </div>
</template>

<script setup>
import { computed } from 'vue';
import MarkdownIt from 'markdown-it';
import DOMPurify from 'dompurify';
import termsRaw from '@panino/content-merge/legal/terms.md?raw';

const md = new MarkdownIt({ html: false, linkify: true, typographer: true });
const defaultLinkOpen = md.renderer.rules.link_open || ((tokens, idx, opts, _env, self) => self.renderToken(tokens, idx, opts));
md.renderer.rules.link_open = (tokens, idx, opts, env, self) => {
    tokens[idx].attrSet('target', '_blank');
    tokens[idx].attrSet('rel', 'noopener noreferrer');
    return defaultLinkOpen(tokens, idx, opts, env, self);
};

function stripFrontMatter(raw) {
    return raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '');
}

const renderedHtml = computed(() =>
    DOMPurify.sanitize(md.render(stripFrontMatter(termsRaw)), {
        ADD_ATTR: ['target', 'rel'],
    })
);
</script>

<style scoped>
.legal-doc :deep(h1) {
    font-size: 1.5rem;
    font-weight: 700;
    color: #111827;
    margin-bottom: 0.75rem;
}
.legal-doc :deep(h2) {
    font-size: 1.125rem;
    font-weight: 600;
    color: #111827;
    margin-top: 1.5rem;
    margin-bottom: 0.5rem;
}
.legal-doc :deep(p) {
    font-size: 0.9375rem;
    color: #374151;
    margin-bottom: 0.75rem;
}
.legal-doc :deep(ul) {
    list-style-type: disc;
    padding-left: 1.5rem;
    margin-bottom: 0.75rem;
    font-size: 0.9375rem;
    color: #374151;
}
.legal-doc :deep(li) {
    margin-bottom: 0.35rem;
}
.legal-doc :deep(a) {
    color: #2563eb;
    text-decoration: underline;
}
</style>
