<template>
    <span
        class="status-icon"
        :class="{ small, large, turning: status === 'running' }"
        role="img"
        :aria-label="status"
        :data-cy-status="status"
        :data-tip="tip ? status : null"
        :style="{ '--_c': `var(--status-${slug})`, '--_on': `var(--on-status-${slug})` }"
    >
        <i
            class="icon"
            aria-hidden="true"
            >{{ icon }}</i
        >
    </span>
</template>

<script>
// Each status has its own colour and shape, so colour never carries the
// meaning alone
const ICONS = {
    finished: "check",
    failed: "close",
    "timed out": "schedule",
    aborted: "stop",
    skipped: "remove",
    running: "sync",
    pending: "more_horiz",
};

export default {
    props: {
        status: {
            type: String,
            required: true,
        },
        small: {
            type: Boolean,
            default: false,
        },
        large: {
            type: Boolean,
            default: false,
        },
        // Shows the status as a tooltip, for places that don't say it
        tip: {
            type: Boolean,
            default: false,
        },
    },
    computed: {
        icon() {
            return ICONS[this.status] || ICONS.pending;
        },
        slug() {
            return Object.hasOwn(ICONS, this.status) ? this.status.replace(" ", "-") : "pending";
        },
    },
};
</script>
