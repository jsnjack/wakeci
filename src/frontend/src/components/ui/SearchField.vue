<template>
    <div
        class="search-field"
        :class="$attrs.class"
    >
        <i class="icon">search</i>
        <input
            ref="input"
            type="search"
            class="input"
            :value="modelValue"
            :aria-label="label"
            :placeholder="placeholder || label"
            :data-cy="cy"
            :data-main-search="main || null"
            :aria-keyshortcuts="main ? '/' : null"
            v-bind="inputAttrs"
            @input="$emit('update:modelValue', $event.target.value)"
        />
        <slot />
        <button
            v-if="modelValue"
            type="button"
            class="btn btn-ghost btn-icon btn-sm"
            aria-label="Clear the search"
            data-tip="Clear the search"
            :data-cy="cy ? `${cy}-clear` : null"
            @mousedown.prevent
            @click="clear"
        >
            <i class="icon small">close</i>
        </button>
        <kbd
            v-else-if="main"
            aria-hidden="true"
            >/</kbd
        >
    </div>
</template>

<script>
// SearchField is the one search box of the app: an icon, the text and a
// button that clears it. A page's main one is reached with / (App.vue)
export default {
    inheritAttrs: false,
    props: {
        modelValue: {
            type: String,
            required: true,
        },
        label: {
            type: String,
            required: true,
        },
        // The label, unless an example says more
        placeholder: {
            type: String,
            default: "",
        },
        main: {
            type: Boolean,
            default: false,
        },
        cy: {
            type: String,
            default: null,
        },
    },
    emits: ["update:modelValue", "clear"],
    computed: {
        // All but the class, which places the whole field
        inputAttrs() {
            return Object.fromEntries(Object.entries(this.$attrs).filter(([name]) => name !== "class"));
        },
    },
    methods: {
        clear() {
            this.$emit("update:modelValue", "");
            this.$emit("clear");
            this.$refs.input.focus();
        },
    },
};
</script>
