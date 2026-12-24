<template>
    <section
        class="panel stack gap-2"
        data-cy="build-summary"
    >
        <div class="cluster between gap-3">
            <h2 class="section-title">Summary</h2>
            <button
                v-if="html !== null"
                type="button"
                class="btn btn-ghost btn-sm"
                data-cy="summary-source"
                @click="source = !source"
            >
                {{ source ? "Show formatted" : "Show source" }}
            </button>
        </div>
        <pre
            v-if="source || html === null"
            class="source"
            data-cy="summary-text"
            >{{ text }}</pre>
        <!-- A summary can hold text from logs or pull requests: only what
             renderMarkdown returns may go in here -->
        <!-- eslint-disable vue/no-v-html -->
        <div
            v-else
            class="markdown"
            data-cy="summary-text"
            v-html="html"
        ></div>
        <!-- eslint-enable vue/no-v-html -->
    </section>
</template>

<script>
import { renderMarkdown } from "@/markdown.js";

// What a build's job wrote to $WAKE_SUMMARY, as Markdown
export default {
    props: {
        text: {
            type: String,
            required: true,
        },
    },
    data: function () {
        return {
            source: false,
        };
    },
    computed: {
        // null if it can't be rendered, such as thousands of nested quotes,
        // which are too deep for the parser
        html() {
            try {
                return renderMarkdown(this.text);
            } catch (err) {
                console.warn("The summary can't be shown as Markdown", err);
                return null;
            }
        },
    },
};
</script>

<style scoped>
.source {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-family: var(--font-mono);
    font-size: var(--text-sm);
}

.markdown {
    min-inline-size: 0;
    overflow-wrap: anywhere;
}

.markdown :deep(:is(p, ul, ol, dl, pre, table, blockquote, details, h1, h2, h3, h4, h5, h6, hr)) {
    margin-block: 0 var(--space-3);
}

.markdown :deep(:last-child) {
    margin-block-end: 0;
}

/* The summary is a part of the page, so its titles are no larger than the
   page's own */
.markdown :deep(:is(h1, h2, h3, h4, h5, h6)) {
    font-size: var(--text-md);
    font-weight: 600;
}

.markdown :deep(:is(h1, h2)) {
    font-size: var(--text-lg);
}

.markdown :deep(:is(ul, ol)) {
    padding-inline-start: var(--space-6);
}

.markdown :deep(a[href]) {
    color: var(--primary);
}

.markdown :deep(:is(code, pre, kbd)) {
    border-radius: var(--radius-inner);
    background-color: var(--surface-container-highest);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
}

.markdown :deep(:is(code, kbd)) {
    padding: 1px 4px;
}

.markdown :deep(pre) {
    padding: var(--space-2) var(--space-3);
    white-space: pre-wrap;
}

.markdown :deep(pre code) {
    padding: 0;
}

.markdown :deep(blockquote) {
    margin-inline: 0;
    padding-inline-start: var(--space-3);
    border-inline-start: 3px solid var(--outline-variant);
    color: var(--on-surface-variant);
}

.markdown :deep(hr) {
    border: none;
    border-block-start: 1px solid var(--outline-variant);
}

.markdown :deep(summary) {
    cursor: pointer;
}

.markdown :deep(details[open] > summary) {
    margin-block-end: var(--space-2);
}

/* A table wider than the page scrolls sideways by itself. Its words stay
   whole, or its columns would shrink to a letter instead */
.markdown :deep(table) {
    display: block;
    inline-size: max-content;
    max-inline-size: 100%;
    overflow-x: auto;
    border-collapse: collapse;
    font-size: var(--text-sm);
    overflow-wrap: normal;
}

.markdown :deep(:is(th, td)) {
    padding: var(--space-1) var(--space-3);
    border-block-end: 1px solid var(--outline-variant);
}

.markdown :deep(th) {
    font-weight: 600;
}

.markdown :deep(:is(th, td):not([align])) {
    text-align: start;
}

.markdown :deep(:is(th, td):first-child) {
    padding-inline-start: 0;
}
</style>
