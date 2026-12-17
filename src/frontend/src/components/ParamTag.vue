<template>
    <span
        class="tag"
        :class="{ label: item.label, unchanged: item.unchanged, whole: isShort }"
    >
        <component
            :is="searchable ? 'button' : 'span'"
            :type="searchable ? 'button' : null"
            class="tag-text"
            data-cy="params-value"
            :data-tip="`${item.name}: ${item.value || 'empty'}`"
            :aria-label="searchable ? `Search for ${item.title} ${item.value}` : null"
            @click="onClick"
        >
            <span
                class="tag-name"
                :class="{ long: item.title.length > 10 }"
                data-cy="tag-name"
                >{{ item.title }}</span
            >
            <span
                class="tag-value"
                :class="{ empty: !item.value }"
                data-cy="tag-value"
                >{{ shown }}</span
            >
        </component>
        <button
            v-if="canCopy && item.value"
            type="button"
            class="tag-copy"
            data-cy="copy-value"
            :tabindex="searchable ? -1 : null"
            :aria-label="`Copy ${item.title}`"
            @click.stop="copy"
        >
            <i class="icon">{{ copied ? "check" : "content_copy" }}</i>
        </button>
    </span>
</template>

<script>
// A build's parameter as a tag: its name and value, in full in the tip, and
// a button that copies the value. In the feed a click searches for it. There
// the copy button is left out of the tab order, or a page of builds would
// have twice the stops: the build's page has the same tags and one for each.
export default {
    props: {
        // One of rowValues (feed.js)
        item: {
            type: Object,
            required: true,
        },
        searchable: {
            type: Boolean,
            default: false,
        },
        // The whole value, where there is room for it, not a shortened one
        full: {
            type: Boolean,
            default: false,
        },
    },
    emits: ["search"],
    data() {
        return { copied: false };
    },
    computed: {
        // Short enough to show whole wherever a row has room for its tags, so
        // a long tag beside it is the one that is cut
        isShort() {
            return this.item.title.length + this.shown.length <= 13;
        },
        shown() {
            return (this.full ? this.item.value : this.item.short) || "empty";
        },
        // Browsers let a page write to the clipboard only over HTTPS and on
        // localhost
        canCopy() {
            return window.isSecureContext && Boolean(navigator.clipboard);
        },
    },
    unmounted() {
        clearTimeout(this.timer);
    },
    methods: {
        onClick(event) {
            if (this.searchable) {
                event.stopPropagation();
                this.$emit("search", this.item, event);
            }
        },
        copy() {
            navigator.clipboard.writeText(this.item.value).then(
                () => {
                    this.copied = true;
                    clearTimeout(this.timer);
                    this.timer = setTimeout(() => (this.copied = false), 1500);
                },
                () => this.$notify({ text: "Couldn't copy: the browser blocked it", type: "error" }),
            );
        },
    },
};
</script>
