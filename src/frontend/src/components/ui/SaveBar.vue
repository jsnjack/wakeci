<template>
    <div
        class="save-bar cluster end gap-2"
        data-cy="save-bar"
    >
        <span
            class="muted text-sm"
            role="status"
            >{{ dirty ? "Unsaved changes" : "No changes" }}</span
        >
        <button
            v-if="dirty"
            type="button"
            class="btn btn-ghost"
            data-cy="undo-changes"
            @click="$emit('undo')"
        >
            Undo changes
        </button>
        <button
            type="submit"
            class="btn btn-primary"
            :data-cy="cy"
            :disabled="!dirty || saving"
        >
            Save
        </button>
    </div>
</template>

<script>
// SaveBar ends a form that changes something (form.js). It stays at the
// bottom of the window, so a long form can be saved from anywhere, and saving
// stays on the page
export default {
    props: {
        dirty: {
            type: Boolean,
            required: true,
        },
        saving: {
            type: Boolean,
            default: false,
        },
        cy: {
            type: String,
            default: "save-button",
        },
    },
    emits: ["undo"],
};
</script>

<style scoped>
.save-bar {
    position: sticky;
    inset-block-end: 0;
    z-index: 5;
    min-block-size: 54px;
    padding-block: var(--space-2);
    border-block-start: 1px solid var(--outline-variant);
    background-color: var(--surface);
}
</style>

<style>
/* So a field reached with Tab shows above the bar, not under it */
html:has(.save-bar) {
    scroll-padding-block-end: 60px;
}
</style>
