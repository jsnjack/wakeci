<template>
    <span
        class="status-icon"
        :class="{ small, large, ring: progress !== null }"
        role="img"
        :aria-label="status"
        :data-cy-status="status"
        :data-progress="progress === null ? null : Math.round(progress * 100)"
        :data-tip="tip ? status : null"
        :style="{
            '--_c': `var(--status-${slug})`,
            '--_on': `var(--on-status-${slug})`,
            '--status-progress': progress === null ? null : progress,
        }"
    >
        <i
            class="icon"
            aria-hidden="true"
            >{{ icon }}</i
        >
        <!-- A stroke, which stays sharp at every size, unlike a gradient -->
        <svg
            v-if="progress !== null"
            class="status-progress"
            aria-hidden="true"
        >
            <circle class="status-progress-track" />
            <circle
                class="status-progress-bar"
                pathLength="100"
            />
        </svg>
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
        // How far a ring around the icon goes, from 0 to 1, for a running
        // build (ringOf in estimate.js); null for no ring. Its colour never
        // changes: how late a build is, the text beside it says
        progress: {
            type: Number,
            default: null,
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
