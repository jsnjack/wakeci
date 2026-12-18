<template>
    <span
        v-if="text"
        class="delta"
        :class="tone"
        :data-tip="tip || null"
        data-cy="delta"
    >
        <span aria-hidden="true">{{ arrow }}</span>
        {{ text }}
    </span>
</template>

<script>
// DeltaChip shows a change against an earlier period: an arrow, the change,
// and a colour for better or worse. The arrow and the sign say which way it
// went, so colour never carries it alone. Nothing shows without a change to
// compare
export default {
    props: {
        // A relative change (0.12 is 12% more), or with points a difference
        // of two rates (0.021 is 2.1 percentage points); null for none
        change: {
            type: Number,
            default: null,
        },
        points: {
            type: Boolean,
            default: false,
        },
        // Whether a rise is good, as for a success rate; durations and waits
        // are better when they fall
        higherIsBetter: {
            type: Boolean,
            default: false,
        },
        tip: {
            type: String,
            default: "",
        },
    },
    computed: {
        // The change as shown, rounded: whole percents, or points to a tenth
        rounded() {
            if (this.change === null || !Number.isFinite(this.change)) {
                return null;
            }
            return this.points ? Math.round(this.change * 1000) / 10 : Math.round(this.change * 100);
        },
        text() {
            if (this.rounded === null) {
                return "";
            }
            if (this.rounded === 0) {
                return "no change";
            }
            const size = Math.abs(this.rounded);
            return this.points ? `${size.toFixed(1)} pts` : `${size}%`;
        },
        arrow() {
            if (!this.rounded) {
                return "";
            }
            return this.rounded > 0 ? "▲" : "▼";
        },
        tone() {
            if (!this.rounded) {
                return "flat";
            }
            return this.rounded > 0 === this.higherIsBetter ? "good" : "bad";
        },
    },
};
</script>

<style scoped>
.delta {
    display: inline-flex;
    align-items: center;
    gap: 0.2em;
    padding: 0 0.45em;
    border-radius: var(--radius-control);
    font-size: var(--text-sm);
    font-weight: 500;
    line-height: 1.6;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
}
.delta span {
    font-size: 0.7em;
}
.good {
    color: color-mix(in srgb, var(--status-finished) 80%, var(--on-surface));
    background: color-mix(in srgb, var(--status-finished) 12%, transparent);
}
.bad {
    color: var(--error);
    background: color-mix(in srgb, var(--error) 12%, transparent);
}
.flat {
    color: var(--on-surface-variant);
    background: var(--surface-container-high);
}
</style>
